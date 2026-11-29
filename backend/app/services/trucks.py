"""Truck management, scoped to the caller's organization (requirements §9.1)."""

from typing import Any

from psycopg import AsyncConnection
from psycopg.errors import UniqueViolation

from app.core.errors import ConflictError, NotFoundError
from app.repositories import trucks
from app.schemas.trucks import TruckCreate, TruckUpdate
from app.services.auth import CurrentUser

Row = dict[str, Any]

_UNIT_NUMBER_KEY = "trucks_organization_id_unit_number_key"


def _unit_number_taken() -> ConflictError:
    return ConflictError(
        "A truck with this unit number already exists, possibly deactivated.",
        code="unit_number_taken",
    )


async def list_trucks(conn: AsyncConnection, actor: CurrentUser, status: str) -> list[Row]:
    return await trucks.list_for_org(conn, actor.organization_id, status)


async def get_truck(conn: AsyncConnection, actor: CurrentUser, truck_id: int) -> Row:
    truck = await trucks.get(conn, actor.organization_id, truck_id)
    if truck is None:
        raise NotFoundError("Truck not found.")
    return truck


async def create_truck(conn: AsyncConnection, actor: CurrentUser, data: TruckCreate) -> Row:
    try:
        # Savepoint, so a duplicate unit number maps to 409 instead of aborting the transaction.
        async with conn.transaction():
            return await trucks.create(
                conn, organization_id=actor.organization_id, **data.model_dump()
            )
    except UniqueViolation as exc:
        if exc.diag.constraint_name != _UNIT_NUMBER_KEY:
            raise
        raise _unit_number_taken() from exc


async def update_truck(
    conn: AsyncConnection, actor: CurrentUser, truck_id: int, data: TruckUpdate
) -> Row:
    fields = data.model_dump(exclude_unset=True)
    if not fields:
        return await get_truck(conn, actor, truck_id)
    try:
        async with conn.transaction():
            truck = await trucks.update(conn, actor.organization_id, truck_id, fields)
    except UniqueViolation as exc:
        if exc.diag.constraint_name != _UNIT_NUMBER_KEY:
            raise
        raise _unit_number_taken() from exc
    if truck is None:
        raise NotFoundError("Truck not found.")
    return truck


async def deactivate_truck(conn: AsyncConnection, actor: CurrentUser, truck_id: int) -> Row:
    """Deactivate a truck that is not on an active load, and unassign it from drivers."""
    # FOR UPDATE blocks concurrent assignments, which lock the truck FOR SHARE (or
    # FOR KEY SHARE through the loads/drivers foreign keys) until this commits.
    truck = await trucks.get(conn, actor.organization_id, truck_id, for_update=True)
    if truck is None:
        raise NotFoundError("Truck not found.")
    if not truck["is_active"]:
        return truck
    if await trucks.has_active_loads(conn, actor.organization_id, truck_id):
        raise ConflictError(
            "The truck is assigned to an active load. Reassign or complete the load first.",
            code="truck_has_active_loads",
        )
    await trucks.unassign_from_drivers(conn, actor.organization_id, truck_id)
    return await trucks.set_active(conn, actor.organization_id, truck_id, False)


async def reactivate_truck(conn: AsyncConnection, actor: CurrentUser, truck_id: int) -> Row:
    truck = await trucks.set_active(conn, actor.organization_id, truck_id, True)
    if truck is None:
        raise NotFoundError("Truck not found.")
    return truck
