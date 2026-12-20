from datetime import datetime, timedelta, timezone

import jwt
from pwdlib import PasswordHash

from .config import get_settings


password_hash = PasswordHash.recommended()
_DUMMY_PASSWORD_HASH = password_hash.hash("not-a-real-user-password")
_TOKEN_ISSUER = "ecotrack-api"


def hash_password(password: str) -> str:
    return password_hash.hash(password)


def verify_password(password: str, hashed_password: str | None) -> bool:
    return password_hash.verify(password, hashed_password or _DUMMY_PASSWORD_HASH)


def create_access_token(user_id: str, role: str) -> tuple[str, int]:
    settings = get_settings()
    secret = settings.auth_token_secret
    if not secret or len(secret) < 32:
        raise RuntimeError("AUTH_TOKEN_SECRET must be set to at least 32 characters.")

    expires_in = settings.auth_token_minutes * 60
    now = datetime.now(timezone.utc)
    token = jwt.encode(
        {
            "sub": user_id,
            "role": role,
            "iss": _TOKEN_ISSUER,
            "iat": now,
            "exp": now + timedelta(seconds=expires_in),
        },
        secret,
        algorithm="HS256",
    )
    return token, expires_in


def decode_access_token(token: str) -> dict[str, str]:
    settings = get_settings()
    secret = settings.auth_token_secret
    if not secret or len(secret) < 32:
        raise RuntimeError("AUTH_TOKEN_SECRET must be set to at least 32 characters.")
    return jwt.decode(
        token,
        secret,
        algorithms=["HS256"],
        issuer=_TOKEN_ISSUER,
        options={"require": ["sub", "role", "exp", "iat", "iss"]},
    )
