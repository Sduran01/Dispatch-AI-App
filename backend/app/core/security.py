"""Password hashing, access and upload tokens (JWT), refresh tokens, and join codes."""

import hashlib
import secrets
from datetime import UTC, datetime, timedelta
from typing import Any

import jwt
from pwdlib import PasswordHash

from app.core.config import Settings

_password_hash = PasswordHash.recommended()  # Argon2id

# Hash used when the email does not exist, so login takes the same time either way.
_DUMMY_HASH = _password_hash.hash(secrets.token_urlsafe(16))

JWT_ALGORITHM = "HS256"

# Join code alphabet: uppercase letters and digits without look-alikes (O, 0, I, 1).
JOIN_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
JOIN_CODE_LENGTH = 8


def hash_password(password: str) -> str:
    return _password_hash.hash(password)


def verify_password(password: str, password_hash: str | None) -> bool:
    """Verify a password. Pass ``None`` when the user does not exist."""
    if password_hash is None:
        _password_hash.verify(password, _DUMMY_HASH)
        return False
    return _password_hash.verify(password, password_hash)


def create_access_token(user_id: int, settings: Settings) -> str:
    now = datetime.now(UTC)
    payload = {
        "sub": str(user_id),
        "typ": "access",
        "iat": now,
        "exp": now + timedelta(minutes=settings.access_token_ttl_minutes),
    }
    return jwt.encode(payload, settings.jwt_secret.get_secret_value(), algorithm=JWT_ALGORITHM)


def decode_access_token(token: str, settings: Settings) -> int | None:
    """Return the user id from a valid access token, or ``None`` if invalid or expired."""
    try:
        payload = jwt.decode(
            token,
            settings.jwt_secret.get_secret_value(),
            algorithms=[JWT_ALGORITHM],
            options={"require": ["sub", "exp", "iat", "typ"]},
        )
    except jwt.PyJWTError:
        return None
    if payload.get("typ") != "access":
        return None
    try:
        return int(payload["sub"])
    except (TypeError, ValueError):
        return None


def create_upload_token(claims: dict[str, Any], settings: Settings, ttl: timedelta) -> str:
    """Signed, short-lived token describing a pending document upload, so the
    upload can be finalized without storing pending uploads in the database."""
    now = datetime.now(UTC)
    payload = {**claims, "typ": "upload", "iat": now, "exp": now + ttl}
    return jwt.encode(payload, settings.jwt_secret.get_secret_value(), algorithm=JWT_ALGORITHM)


def decode_upload_token(token: str, settings: Settings) -> dict[str, Any] | None:
    """The claims of a valid upload token, or ``None`` if invalid or expired."""
    try:
        payload = jwt.decode(
            token,
            settings.jwt_secret.get_secret_value(),
            algorithms=[JWT_ALGORITHM],
            options={"require": ["exp", "iat", "typ"]},
        )
    except jwt.PyJWTError:
        return None
    return payload if payload.get("typ") == "upload" else None


def new_refresh_token() -> str:
    """Opaque random token sent to the browser; only its hash is stored."""
    return secrets.token_urlsafe(32)


def hash_refresh_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def new_join_code() -> str:
    return "".join(secrets.choice(JOIN_CODE_ALPHABET) for _ in range(JOIN_CODE_LENGTH))


def normalize_join_code(code: str) -> str:
    """Accept codes typed with spaces, dashes, or lowercase letters."""
    return code.replace("-", "").replace(" ", "").upper()
