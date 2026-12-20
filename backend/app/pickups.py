import uuid
from datetime import datetime
from pathlib import Path
from typing import Annotated

from fastapi import APIRouter, File, Form, HTTPException, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy import or_, select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session, joinedload

from .auth import CurrentUser, DbSession
from .classifier import ClassifierUnavailableError, InvalidWasteImageError, get_classifier
from .config import get_settings
from .image_uploads import IMAGE_FORMATS, read_photo
from .models import Notification, PickupMessage, PickupRequest, PickupStatusEvent, User
from .schemas import (
    ClassificationSource,
    PickupMessageCreate,
    PickupMessageResponse,
    PickupResponse,
    PickupStatusUpdate,
    WasteCategory,
)


router = APIRouter(prefix="/api/pickups", tags=["pickups"])


def _photo_path(key: str) -> Path:
    return get_settings().upload_directory / Path(key).name


def _response(request: PickupRequest) -> PickupResponse:
    return PickupResponse(
        id=request.id,
        waste_category=request.waste_category,
        classification_source=request.classification_source,
        predicted_label=request.predicted_label,
        confidence=request.confidence,
        model_version=request.model_version,
        address=request.address,
        division=request.division,
        zone=request.zone,
        scheduled_at=request.scheduled_at.isoformat(),
        status=request.status,
        resident_note=request.resident_note,
        resident_name=request.resident.full_name,
        resident_phone=request.resident.phone,
        photo_url=f"/api/pickups/{request.id}/photo" if request.photo_storage_key else None,
        created_at=request.created_at.isoformat(),
    )


@router.get("", response_model=list[PickupResponse])
def list_pickups(user: CurrentUser, session: DbSession) -> list[PickupResponse]:
    statement = select(PickupRequest).options(joinedload(PickupRequest.resident))
    if user.role == "resident":
        statement = statement.where(PickupRequest.resident_id == user.id)
    elif user.role == "collector":
        statement = statement.where(
            or_(
                PickupRequest.status == "pending",
                PickupRequest.collector_id == user.id,
            )
        )
    else:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This account cannot view pickup requests.",
        )
    requests = session.scalars(statement.order_by(PickupRequest.created_at.desc())).all()
    return [_response(request) for request in requests]


@router.post("", response_model=PickupResponse, status_code=status.HTTP_201_CREATED)
def create_pickup(
    waste_category: Annotated[WasteCategory, Form()],
    scheduled_at: Annotated[datetime, Form()],
    address: Annotated[str, Form(min_length=3, max_length=255)],
    division: Annotated[str, Form(min_length=1, max_length=32)],
    photo: Annotated[UploadFile, File()],
    user: CurrentUser,
    session: DbSession,
    classification_source: Annotated[ClassificationSource, Form()] = "manual",
    zone: Annotated[str | None, Form(max_length=120)] = None,
    resident_note: Annotated[str | None, Form(max_length=4000)] = None,
) -> PickupResponse:
    if user.role != "resident":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only residents can create pickup requests.",
        )
    contents, extension = read_photo(photo)
    try:
        prediction = get_classifier().predict(contents)
    except InvalidWasteImageError as error:
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail=str(error),
        ) from error
    except ClassifierUnavailableError as error:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(error),
        ) from error

    photo_key = f"{uuid.uuid4()}{extension}"
    photo_path = _photo_path(photo_key)
    photo_path.parent.mkdir(parents=True, exist_ok=True)
    with photo_path.open("xb") as destination:
        destination.write(contents)

    request = PickupRequest(
        resident_id=user.id,
        waste_category=prediction.waste_category if classification_source == "cnn" else waste_category,
        classification_source=classification_source,
        predicted_label=prediction.predicted_label,
        confidence=prediction.confidence,
        model_version=prediction.model_version,
        photo_storage_key=photo_key,
        address=address.strip(),
        division=division.strip(),
        zone=zone.strip() if zone and zone.strip() else user.zone,
        scheduled_at=scheduled_at,
        status="pending",
        resident_note=resident_note.strip() if resident_note and resident_note.strip() else None,
    )
    session.add(request)
    try:
        session.flush()
        collectors = session.scalars(
            select(User).where(
                User.role == "collector",
                User.approval_status == "approved",
                User.is_active.is_(True),
                User.division == request.division,
            )
        ).all()
        session.add(
            PickupStatusEvent(
                request_id=request.id,
                actor_id=user.id,
                from_status=None,
                to_status="pending",
                message="Pickup requested by resident.",
            )
        )
        for collector in collectors:
            session.add(
                Notification(
                    recipient_id=collector.id,
                    actor_id=user.id,
                    request_id=request.id,
                    kind="pickup_requested",
                    title="New pickup request",
                    body=f"{user.full_name} requested {request.waste_category} waste pickup at {request.address}.",
                )
            )
        session.commit()
    except SQLAlchemyError:
        session.rollback()
        photo_path.unlink(missing_ok=True)
        raise
    session.refresh(request)
    return _response(request)


@router.get("/{request_id}/photo")
def read_pickup_photo(
    request_id: str,
    user: CurrentUser,
    session: DbSession,
) -> FileResponse:
    request = session.get(PickupRequest, request_id)
    if request is None or request.photo_storage_key is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Photo not found.")
    if user.role == "resident":
        allowed = request.resident_id == user.id
    elif user.role == "collector":
        allowed = request.status == "pending" or request.collector_id == user.id
    else:
        allowed = False
    if not allowed:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Photo not found.")

    path = _photo_path(request.photo_storage_key)
    if not path.is_file():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Photo not found.")
    media_type = next(
        mime_type for mime_type, (extension, _) in IMAGE_FORMATS.items() if path.suffix == extension
    )
    return FileResponse(path, media_type=media_type)


@router.patch("/{request_id}/status", response_model=PickupResponse)
def update_pickup_status(
    request_id: str,
    payload: PickupStatusUpdate,
    user: CurrentUser,
    session: DbSession,
) -> PickupResponse:
    if user.role != "collector":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only collectors can update pickup status.",
        )
    request = session.scalar(
        select(PickupRequest)
        .options(joinedload(PickupRequest.resident))
        .where(PickupRequest.id == request_id)
        .with_for_update()
    )
    if request is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Pickup request not found.")

    previous_status = request.status
    if payload.status == "assigned" and previous_status == "pending" and request.collector_id is None:
        request.collector_id = user.id
    elif request.collector_id != user.id:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This pickup is not assigned to you or cannot be claimed.",
        )

    allowed_transitions = {
        "pending": {"assigned"},
        "assigned": {"collected", "issue"},
        "issue": {"assigned", "collected"},
    }
    if payload.status not in allowed_transitions.get(previous_status, set()):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Cannot change a pickup from {previous_status} to {payload.status}.",
        )

    request.status = payload.status
    status_messages = {
        "assigned": "A collector accepted your pickup request.",
        "collected": "Your pickup was marked as collected.",
        "issue": "Your collector flagged an issue with this pickup.",
    }
    session.add(
        PickupStatusEvent(
            request_id=request.id,
            actor_id=user.id,
            from_status=previous_status,
            to_status=payload.status,
            message=payload.message,
        )
    )
    session.add(
        Notification(
            recipient_id=request.resident_id,
            actor_id=user.id,
            request_id=request.id,
            kind="pickup_status",
            title=f"Pickup {payload.status}",
            body=payload.message or status_messages[payload.status],
        )
    )
    session.commit()
    session.refresh(request)
    return _response(request)


def _message_response(message: PickupMessage) -> PickupMessageResponse:
    return PickupMessageResponse(
        id=message.id,
        request_id=message.request_id,
        sender_id=message.sender_id,
        sender_name=message.sender.full_name,
        body=message.body,
        created_at=message.created_at,
    )


def _get_conversation_request(request_id: str, user: User, session: Session) -> PickupRequest:
    request = session.get(PickupRequest, request_id)
    if request is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Pickup request not found.")
    if user.id not in {request.resident_id, request.collector_id}:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Pickup request not found.")
    if request.collector_id is None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Messaging is available after a collector accepts this pickup.",
        )
    return request


@router.get("/{request_id}/messages", response_model=list[PickupMessageResponse])
def list_pickup_messages(
    request_id: str,
    user: CurrentUser,
    session: DbSession,
) -> list[PickupMessageResponse]:
    request = _get_conversation_request(request_id, user, session)
    messages = session.scalars(
        select(PickupMessage)
        .options(joinedload(PickupMessage.sender))
        .where(PickupMessage.request_id == request.id)
        .order_by(PickupMessage.created_at, PickupMessage.id)
    ).all()
    return [_message_response(message) for message in messages]


@router.post(
    "/{request_id}/messages",
    response_model=PickupMessageResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_pickup_message(
    request_id: str,
    payload: PickupMessageCreate,
    user: CurrentUser,
    session: DbSession,
) -> PickupMessageResponse:
    request = _get_conversation_request(request_id, user, session)
    if user.role == "resident":
        recipient_id = request.collector_id
    elif user.role == "collector" and request.collector_id == user.id:
        recipient_id = request.resident_id
    else:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only the resident and assigned collector can message each other.",
        )

    message = PickupMessage(
        request_id=request.id,
        sender_id=user.id,
        body=payload.body,
    )
    session.add(message)
    session.add(
        Notification(
            recipient_id=recipient_id,
            actor_id=user.id,
            request_id=request.id,
            kind="message",
            title=f"Message from {user.full_name}",
            body=payload.body,
        )
    )
    session.commit()
    session.refresh(message)
    message.sender = user
    return _message_response(message)
