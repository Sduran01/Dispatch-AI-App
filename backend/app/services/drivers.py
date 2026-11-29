"""Driver management, scoped to the caller's organization (requirements §9.1).

Deactivating a driver also deactivates the linked user account when that user holds
only the driver role, and ends their sessions. This is a lifecycle rule, not an
authorization check: a user who also dispatches keeps their login.
"""

from typing import Any

from psycopg import AsyncConnection

from app.core.errors import BadRequestError, ConflictError, NotFoundError
from app.repositories import drivers, refresh_tokens, trucks, users
from app.schemas.drivers import DriverCreate, DriverUpdate
from app.services.auth import CurrentUser

Row = dict[str, Any]


async def _require_assignable_truck(conn: AsyncConnection, actor: CurrentUser, truck_id: int):
    if not await trucks.lock_if_assignable(conn, actor.organization_id, truck_id):
        raise BadRequestError(
            "The truck does not exist or is inactive.", code="truck_not_assignable"
        )


async def _driver_only_user(conn: AsyncConnection, actor: CurrentUser, driver: Row) -> int | None:
    """The linked user's id if they hold only the driver role, else None."""
    user_id = driver["user_id"]
    if user_id is None:
        return None
    roles = await users.get_role_names(conn, actor.organization_id, user_id)
    return user_id if roles == ["driver"] else None


async def list_drivers(conn: AsyncConnection, actor: CurrentUser, status: str) -> list[Row]:
    return await drivers.list_for_org(conn, actor.organization_id, status)


async def get_driver(conn: AsyncConnection, actor: CurrentUser, driver_id: int) -> Row:
    driver = await drivers.get(conn, actor.organization_id, driver_id)
    if driver is None:
        raise NotFoundError("Driver not found.")
    return driver


async def get_own_driver(conn: AsyncConnection, actor: CurrentUser) -> Row:
    """The caller's own driver record (driver data scope)."""
    driver = await drivers.get_by_user(conn, actor.organization_id, actor.id)
    if driver is None:
        raise NotFoundError("No driver record is linked to this account.")
    return driver


async def create_driver(conn: AsyncConnection, actor: CurrentUser, data: DriverCreate) -> Row:
    if data.current_truck_id is not None:
        await _require_assignable_truck(conn, actor, data.current_truck_id)
    driver_id = await drivers.create(
        conn,
        organization_id=actor.organization_id,
        full_name=data.full_name,
        phone=data.phone,
        cdl_number=data.cdl_number,
        current_truck_id=data.current_truck_id,
        user_id=None,  # Linked only through join-request approval.
    )
    return await get_driver(conn, actor, driver_id)


async def update_driver(
    conn: AsyncConnection, actor: CurrentUser, driver_id: int, data: DriverUpdate
) -> Row:
    driver = await drivers.lock(conn, actor.organization_id, driver_id)
    if driver is None:
        raise NotFoundError("Driver not found.")
    fields = data.model_dump(exclude_unset=True)
    truck_id = fields.get("current_truck_id")
    if truck_id is not None:
        if not driver["is_active"]:
            raise BadRequestError(
                "An inactive driver cannot be assigned a truck.", code="driver_inactive"
            )
        await _require_assignable_truck(conn, actor, truck_id)
    if fields:
        await drivers.update(conn, actor.organization_id, driver_id, fields)
    return await get_driver(conn, actor, driver_id)


async def deactivate_driver(conn: AsyncConnection, actor: CurrentUser, driver_id: int) -> Row:
    """Deactivate a driver who is not on an active load. Clears their current truck and
    deactivates a driver-only linked account."""
    # FOR UPDATE blocks concurrent load assignments (FOR KEY SHARE via the foreign key).
    driver = await drivers.lock(conn, actor.organization_id, driver_id)
    if driver is None:
        raise NotFoundError("Driver not found.")
    if driver["is_active"]:
        if await drivers.has_active_loads(conn, actor.organization_id, driver_id):
            raise ConflictError(
                "The driver is assigned to an active load. Reassign or complete the load first.",
                code="driver_has_active_loads",
            )
        await drivers.set_active(conn, actor.organization_id, driver_id, False)
        user_id = await _driver_only_user(conn, actor, driver)
        if user_id is not None:
            await users.set_active(conn, actor.organization_id, user_id, False)
            await refresh_tokens.revoke_all_for_user(conn, user_id)
    return await get_driver(conn, actor, driver_id)


async def reactivate_driver(conn: AsyncConnection, actor: CurrentUser, driver_id: int) -> Row:
    """Reactivate a driver and, for a driver-only linked account, their login."""
    driver = await drivers.lock(conn, actor.organization_id, driver_id)
    if driver is None:
        raise NotFoundError("Driver not found.")
    if not driver["is_active"]:
        await drivers.set_active(conn, actor.organization_id, driver_id, True)
        user_id = await _driver_only_user(conn, actor, driver)
        if user_id is not None:
            await users.set_active(conn, actor.organization_id, user_id, True)
    return await get_driver(conn, actor, driver_id)
