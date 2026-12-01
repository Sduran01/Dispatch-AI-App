"""Login, token issuance and rotation, logout, and current-user loading."""

from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from fastapi.concurrency import run_in_threadpool
from psycopg import AsyncConnection

from app.core import security
from app.core.config import Settings
from app.core.errors import AuthenticationError, BadRequestError, ForbiddenError
from app.core.permissions import Permission, permissions_for
from app.repositories import refresh_tokens, users


@dataclass(frozen=True)
class CurrentUser:
    id: int
    organization_id: int
    organization_name: str
    email: str
    full_name: str
    phone: str | None
    preferred_language: str
    roles: list[str]
    permissions: frozenset[Permission]


@dataclass(frozen=True)
class TokenPair:
    access_token: str
    refresh_token: str


def _check_can_sign_in(status: str, is_active: bool) -> None:
    if not is_active:
        raise ForbiddenError("This account has been deactivated.", code="account_inactive")
    if status == "pending":
        raise ForbiddenError(
            "This account is waiting for dispatcher approval.", code="account_pending"
        )


async def issue_tokens(conn: AsyncConnection, user_id: int, settings: Settings) -> TokenPair:
    refresh = security.new_refresh_token()
    await refresh_tokens.create(
        conn,
        user_id=user_id,
        token_hash=security.hash_refresh_token(refresh),
        expires_at=datetime.now(UTC) + timedelta(days=settings.refresh_token_ttl_days),
    )
    return TokenPair(security.create_access_token(user_id, settings), refresh)


async def login(
    conn: AsyncConnection, email: str, password: str, settings: Settings
) -> tuple[int, TokenPair]:
    user = await users.get_by_email(conn, email)
    password_hash = user["password_hash"] if user else None
    # Argon2 is CPU-bound; keep it off the event loop. Runs even for unknown
    # emails so response timing does not reveal which emails are registered.
    valid = await run_in_threadpool(security.verify_password, password, password_hash)
    if user is None or not valid:
        raise AuthenticationError("Invalid email or password.", code="invalid_credentials")
    _check_can_sign_in(user["status"], user["is_active"])
    return user["id"], await issue_tokens(conn, user["id"], settings)


async def refresh(conn: AsyncConnection, raw_token: str | None, settings: Settings) -> TokenPair:
    """Rotate a refresh token: revoke the presented one and issue a new pair."""
    if not raw_token:
        raise AuthenticationError("Not authenticated.")
    token = await refresh_tokens.get_by_hash_for_update(
        conn, security.hash_refresh_token(raw_token)
    )
    if token is None:
        raise AuthenticationError("Not authenticated.")

    if token["revoked_at"] is not None:
        # A rotated token was used again: it may have been stolen. Revoke every
        # session for this user, and commit before raising so the revocation
        # is not rolled back with the failed request.
        await refresh_tokens.revoke_all_for_user(conn, token["user_id"])
        await conn.commit()
        raise AuthenticationError("Session is no longer valid.", code="session_revoked")

    if token["is_expired"]:
        raise AuthenticationError("Session expired.", code="session_expired")

    user = await users.get_with_roles(conn, token["user_id"])
    if user is None:
        raise AuthenticationError("Not authenticated.")
    _check_can_sign_in(user["status"], user["is_active"])

    await refresh_tokens.revoke(conn, token["id"])
    return await issue_tokens(conn, token["user_id"], settings)


async def logout(conn: AsyncConnection, raw_token: str | None) -> None:
    """Revoke the presented refresh token. Idempotent."""
    if not raw_token:
        return
    token = await refresh_tokens.get_by_hash_for_update(
        conn, security.hash_refresh_token(raw_token)
    )
    if token is not None:
        await refresh_tokens.revoke(conn, token["id"])


async def logout_all(conn: AsyncConnection, user_id: int) -> None:
    await refresh_tokens.revoke_all_for_user(conn, user_id)


async def update_profile(conn: AsyncConnection, user: CurrentUser, full_name: str) -> None:
    """The user's own account name. A linked driver record keeps its own name, which the
    dispatcher manages."""
    await users.set_full_name(conn, user.id, full_name)


async def change_password(
    conn: AsyncConnection,
    user: CurrentUser,
    current_password: str,
    new_password: str,
    settings: Settings,
) -> TokenPair:
    """Check the current password, set the new one, and sign out every session. Returns
    a fresh session for this device, so only other devices are signed out. (Their
    access tokens stay valid until they expire, at most `access_token_ttl_minutes`.)"""
    password_hash = await users.get_password_hash(conn, user.id)
    # 400, not 401: a 401 makes the frontend refresh and retry the request.
    if not await run_in_threadpool(security.verify_password, current_password, password_hash):
        raise BadRequestError("The current password is incorrect.", code="invalid_current_password")
    new_hash = await run_in_threadpool(security.hash_password, new_password)
    await users.set_password_hash(conn, user.id, new_hash)
    await refresh_tokens.revoke_all_for_user(conn, user.id)
    return await issue_tokens(conn, user.id, settings)


async def load_current_user(conn: AsyncConnection, user_id: int) -> CurrentUser:
    """Load the user on every request so deactivation and role changes apply immediately."""
    user = await users.get_with_roles(conn, user_id)
    if user is None:
        raise AuthenticationError("Not authenticated.")
    _check_can_sign_in(user["status"], user["is_active"])
    return CurrentUser(
        id=user["id"],
        organization_id=user["organization_id"],
        organization_name=user["organization_name"],
        email=user["email"],
        full_name=user["full_name"],
        phone=user["phone"],
        preferred_language=user["preferred_language"],
        roles=list(user["roles"]),
        permissions=permissions_for(list(user["roles"])),
    )
