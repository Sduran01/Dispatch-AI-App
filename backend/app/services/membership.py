"""Organization join codes and driver join requests."""

from psycopg import AsyncConnection

from app.core.errors import BadRequestError, NotFoundError
from app.repositories import drivers, organizations, users
from app.services.auth import CurrentUser
from app.services.registration import create_with_unique_join_code


async def get_join_code(conn: AsyncConnection, actor: CurrentUser) -> str:
    code = await organizations.get_join_code(conn, actor.organization_id)
    if code is None:
        raise NotFoundError("Organization not found.")
    return code


async def regenerate_join_code(conn: AsyncConnection, actor: CurrentUser) -> str:
    """Replace the join code; the previous code and its invite links stop working."""

    async def apply(code: str) -> str:
        await organizations.set_join_code(conn, actor.organization_id, code)
        return code

    return await create_with_unique_join_code(conn, apply)


async def list_join_requests(conn: AsyncConnection, actor: CurrentUser) -> list[dict]:
    return await users.list_pending(conn, actor.organization_id)


async def approve(
    conn: AsyncConnection, actor: CurrentUser, user_id: int, driver_id: int | None
) -> int:
    """Approve a pending driver and link them to a driver record. Returns the driver id."""
    pending = await users.get_pending_for_update(conn, actor.organization_id, user_id)
    if pending is None:
        raise NotFoundError("Join request not found.")

    if driver_id is not None:
        linked = await drivers.link_user(
            conn, organization_id=actor.organization_id, driver_id=driver_id, user_id=user_id
        )
        if not linked:
            raise BadRequestError(
                "The driver record does not exist, is inactive, or is already linked to a user.",
                code="driver_not_linkable",
            )
    else:
        driver_id = await drivers.create(
            conn,
            organization_id=actor.organization_id,
            full_name=pending["full_name"],
            phone=pending["phone"],
            user_id=user_id,
        )

    await users.activate(conn, actor.organization_id, user_id)
    return driver_id


async def reject(conn: AsyncConnection, actor: CurrentUser, user_id: int) -> None:
    """Reject a join request by deleting the pending account (frees the email)."""
    if not await users.delete_pending(conn, actor.organization_id, user_id):
        raise NotFoundError("Join request not found.")
