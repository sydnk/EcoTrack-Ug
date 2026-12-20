from fastapi import APIRouter, HTTPException, status
from sqlalchemy import select, update
from sqlalchemy.orm import Session, joinedload

from .auth import CurrentUser, DbSession
from .models import Notification
from .schemas import NotificationReadResponse, NotificationResponse


router = APIRouter(prefix="/api/notifications", tags=["notifications"])


def _notification_response(notification: Notification) -> NotificationResponse:
    return NotificationResponse(
        id=notification.id,
        request_id=notification.request_id,
        kind=notification.kind,
        title=notification.title,
        body=notification.body,
        actor_name=notification.actor.full_name if notification.actor else None,
        is_read=notification.is_read,
        created_at=notification.created_at,
    )


@router.get("", response_model=list[NotificationResponse])
def list_notifications(user: CurrentUser, session: DbSession) -> list[NotificationResponse]:
    if user.role not in {"resident", "collector"}:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This account cannot view pickup notifications.",
        )
    notifications = session.scalars(
        select(Notification)
        .options(joinedload(Notification.actor))
        .where(Notification.recipient_id == user.id)
        .order_by(Notification.created_at.desc(), Notification.id.desc())
        .limit(50)
    ).all()
    return [_notification_response(notification) for notification in notifications]


@router.post("/read", response_model=NotificationReadResponse)
def mark_notifications_read(user: CurrentUser, session: DbSession) -> NotificationReadResponse:
    result = session.execute(
        update(Notification)
        .where(Notification.recipient_id == user.id, Notification.is_read.is_(False))
        .values(is_read=True)
    )
    session.commit()
    return NotificationReadResponse(updated_count=result.rowcount or 0)
