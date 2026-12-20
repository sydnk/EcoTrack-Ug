from typing import Annotated

import jwt
from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .database import get_db
from .models import User
from .schemas import (
    AuthResponse,
    LoginRequest,
    RegisterRequest,
    RegistrationResponse,
    UserResponse,
)
from .security import create_access_token, decode_access_token, hash_password, verify_password


router = APIRouter(prefix="/api/auth", tags=["authentication"])
bearer_scheme = HTTPBearer(auto_error=False)
DbSession = Annotated[Session, Depends(get_db)]


def _normalize_identity(identity: str) -> str:
    if "@" in identity:
        return identity.lower()
    return "".join(character for character in identity if character not in " -()")


@router.post("/register", response_model=RegistrationResponse, status_code=status.HTTP_201_CREATED)
def register(payload: RegisterRequest, session: DbSession) -> RegistrationResponse:
    user = User(
        full_name=payload.full_name,
        phone=payload.phone,
        email=payload.email,
        role=payload.role,
        password_hash=hash_password(payload.password),
        approval_status="approved" if payload.role == "resident" else "pending",
        is_active=payload.role == "resident",
        division=payload.division,
        zone=payload.zone,
        cooperative_name=payload.cooperative_name,
        vehicle_type=payload.vehicle_type,
        organization_name=payload.organization_name,
        job_title=payload.job_title,
        access_reason=payload.access_reason,
    )
    session.add(user)
    try:
        session.commit()
    except IntegrityError:
        session.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with that phone number or email already exists.",
        ) from None
    session.refresh(user)
    return RegistrationResponse(
        message=(
            "Your account is ready. You can sign in."
            if user.approval_status == "approved"
            else "Your access request was received and is awaiting approval."
        ),
        approval_status=user.approval_status,
        user=UserResponse.model_validate(user),
    )


@router.post("/login", response_model=AuthResponse)
def login(payload: LoginRequest, session: DbSession) -> AuthResponse:
    identity = _normalize_identity(payload.identity)
    user = session.scalar(
        select(User).where(
            or_(User.phone == identity, User.email == identity),
            User.role == payload.role,
        )
    )
    if not verify_password(payload.password, user.password_hash if user else None):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid sign-in details.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    if user.approval_status != "approved" or not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This account is awaiting approval or is inactive.",
        )

    try:
        token, expires_in = create_access_token(user.id, user.role)
    except RuntimeError as error:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Authentication is not configured on this server.",
        ) from error
    return AuthResponse(
        access_token=token,
        expires_in=expires_in,
        user=UserResponse.model_validate(user),
    )


def get_current_user(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer_scheme)],
    session: DbSession,
) -> User:
    if credentials is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication is required.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    try:
        claims = decode_access_token(credentials.credentials)
    except RuntimeError as error:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Authentication is not configured on this server.",
        ) from error
    except jwt.InvalidTokenError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired access token.",
            headers={"WWW-Authenticate": "Bearer"},
        ) from None

    user = session.get(User, claims["sub"])
    if (
        user is None
        or user.role != claims["role"]
        or user.approval_status != "approved"
        or not user.is_active
    ):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="This account is not authorized.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return user


CurrentUser = Annotated[User, Depends(get_current_user)]


@router.get("/me", response_model=UserResponse)
def read_current_user(user: CurrentUser) -> UserResponse:
    return UserResponse.model_validate(user)
