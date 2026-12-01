"""Shared FastAPI dependencies, exposed as annotated types for route signatures."""

from collections.abc import Awaitable, Callable
from typing import Annotated

from botocore.client import BaseClient
from fastapi import Cookie, Depends, Request
from psycopg import AsyncConnection
from psycopg.rows import DictRow

from app.api.cookies import ACCESS_COOKIE
from app.core import security
from app.core.config import Settings, get_settings
from app.core.db import get_conn
from app.core.errors import AuthenticationError, ForbiddenError
from app.core.permissions import Permission
from app.core.storage import get_s3
from app.extraction.extractors import Extractor
from app.search.providers import SearchAI
from app.services import auth
from app.services.auth import CurrentUser

SettingsDep = Annotated[Settings, Depends(get_settings)]
# scope="function": commit (or roll back) before the response is sent, so a failed
# commit becomes an error response instead of a success the client already received.
DbConn = Annotated[AsyncConnection[DictRow], Depends(get_conn, scope="function")]
S3Dep = Annotated[BaseClient, Depends(get_s3)]


def get_extractor(request: Request) -> Extractor | None:
    return request.app.state.extractor


ExtractorDep = Annotated[Extractor | None, Depends(get_extractor)]


def get_search_ai(request: Request) -> SearchAI:
    return request.app.state.search_ai


SearchAIDep = Annotated[SearchAI, Depends(get_search_ai)]


async def get_current_user(
    conn: DbConn,
    settings: SettingsDep,
    access_token: Annotated[str | None, Cookie(alias=ACCESS_COOKIE)] = None,
) -> CurrentUser:
    user_id = security.decode_access_token(access_token, settings) if access_token else None
    if user_id is None:
        raise AuthenticationError("Not authenticated.")
    return await auth.load_current_user(conn, user_id)


CurrentUserDep = Annotated[CurrentUser, Depends(get_current_user)]


def require_permission(permission: Permission) -> Callable[..., Awaitable[CurrentUser]]:
    """Dependency that returns the current user if they hold ``permission``."""

    async def dependency(user: CurrentUserDep) -> CurrentUser:
        if permission not in user.permissions:
            raise ForbiddenError("You do not have permission to perform this action.")
        return user

    return dependency
