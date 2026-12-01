"""Registration, login, token refresh, logout, and the current user."""

from typing import Annotated

from fastapi import APIRouter, Body, Cookie, Response, status

from app.api.cookies import REFRESH_COOKIE, clear_auth_cookies, set_auth_cookies
from app.api.deps import CurrentUserDep, DbConn, SettingsDep
from app.schemas.auth import (
    LoginRequest,
    MeResponse,
    OrganizationSummary,
    PasswordChange,
    ProfileUpdate,
    RegisterRequest,
    RegisterResponse,
)
from app.services import auth, registration
from app.services.auth import CurrentUser

router = APIRouter(tags=["auth"])

RefreshCookie = Annotated[str | None, Cookie(alias=REFRESH_COOKIE)]

# Valid example bodies for Swagger UI, which otherwise pre-fills every optional
# field (including join_code) with "string".
REGISTER_EXAMPLES = {
    "dispatcher": {
        "summary": "Dispatcher (creates an organization)",
        "value": {
            "email": "dispatcher@example.com",
            "password": "correct-horse-battery",
            "full_name": "Dana Dispatcher",
            "phone": "555-0100",
            "account_type": "dispatcher",
            "organization": {"name": "Dana Freight", "usdot_number": "1000001"},
        },
    },
    "both": {
        "summary": "Owner-operator (dispatcher and driver)",
        "value": {
            "email": "owner@example.com",
            "password": "correct-horse-battery",
            "full_name": "Olive Owner",
            "account_type": "both",
            "organization": {"name": "Olive Trucking", "usdot_number": "1000002"},
        },
    },
    "driver": {
        "summary": "Driver (joins with a join code; pending until approved)",
        "value": {
            "email": "driver@example.com",
            "password": "correct-horse-battery",
            "full_name": "Drew Driver",
            "phone": "555-0101",
            "account_type": "driver",
            "join_code": "K7P4QX9M",
        },
    },
}


def to_me(user: CurrentUser) -> MeResponse:
    return MeResponse(
        id=user.id,
        email=user.email,
        full_name=user.full_name,
        phone=user.phone,
        preferred_language=user.preferred_language,
        organization=OrganizationSummary(id=user.organization_id, name=user.organization_name),
        roles=user.roles,
        permissions=sorted(user.permissions),
    )


@router.post("/register", status_code=status.HTTP_201_CREATED, response_model=RegisterResponse)
async def register(
    body: Annotated[RegisterRequest, Body(openapi_examples=REGISTER_EXAMPLES)],
    response: Response,
    conn: DbConn,
    settings: SettingsDep,
) -> RegisterResponse:
    """Dispatcher/both: create an organization and log in. Driver: create a pending
    join request (no login until a dispatcher approves)."""
    result = await registration.register(conn, body, settings)
    if result.tokens is None:
        return RegisterResponse(status="pending")
    set_auth_cookies(response, result.tokens, settings)
    user = await auth.load_current_user(conn, result.user_id)
    return RegisterResponse(status="active", user=to_me(user))


@router.post("/login", response_model=MeResponse)
async def login(
    body: LoginRequest, response: Response, conn: DbConn, settings: SettingsDep
) -> MeResponse:
    user_id, tokens = await auth.login(conn, body.email, body.password, settings)
    set_auth_cookies(response, tokens, settings)
    return to_me(await auth.load_current_user(conn, user_id))


@router.post("/refresh", status_code=status.HTTP_204_NO_CONTENT)
async def refresh(
    response: Response, conn: DbConn, settings: SettingsDep, refresh_token: RefreshCookie = None
) -> None:
    tokens = await auth.refresh(conn, refresh_token, settings)
    set_auth_cookies(response, tokens, settings)


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
async def logout(
    response: Response, conn: DbConn, settings: SettingsDep, refresh_token: RefreshCookie = None
) -> None:
    await auth.logout(conn, refresh_token)
    clear_auth_cookies(response, settings)


@router.post("/logout-all", status_code=status.HTTP_204_NO_CONTENT)
async def logout_all(
    response: Response, user: CurrentUserDep, conn: DbConn, settings: SettingsDep
) -> None:
    """Sign out of every device."""
    await auth.logout_all(conn, user.id)
    clear_auth_cookies(response, settings)


@router.get("/me", response_model=MeResponse)
async def me(user: CurrentUserDep) -> MeResponse:
    return to_me(user)


@router.patch("/me", response_model=MeResponse)
async def update_me(body: ProfileUpdate, user: CurrentUserDep, conn: DbConn) -> MeResponse:
    """Update your own account (name)."""
    await auth.update_profile(conn, user, body.full_name)
    return to_me(await auth.load_current_user(conn, user.id))


@router.post("/password", status_code=status.HTTP_204_NO_CONTENT)
async def change_password(
    body: PasswordChange,
    response: Response,
    user: CurrentUserDep,
    conn: DbConn,
    settings: SettingsDep,
) -> None:
    """Change your password. Other devices are signed out; this one stays signed in."""
    tokens = await auth.change_password(
        conn, user, body.current_password, body.new_password, settings
    )
    set_auth_cookies(response, tokens, settings)
