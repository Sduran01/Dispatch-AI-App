"""Loads and their stops, scoped to the caller's organization.

Data scope: users with loads.view_all see every load in the organization. Everyone
else sees only loads assigned to their own driver record, without the rate.

Status flow (one step forward, or one step back to fix a mistake):

    booked -> dispatched -> in_transit -> delivered -> invoiced -> paid

Cancel from booked, dispatched, or in_transit; a cancelled load is restored to
booked. dispatched, in_transit, and delivered require a driver and a truck.
"""

from typing import Any

from psycopg import AsyncConnection

from app.core.errors import BadRequestError, ConflictError, ForbiddenError, NotFoundError
from app.core.permissions import Permission
from app.repositories import documents as documents_repo
from app.repositories import drivers, loads, trucks
from app.schemas.loads import LoadCreate, LoadUpdate
from app.services import brokers, documents
from app.services.auth import CurrentUser

Row = dict[str, Any]

TRANSITIONS: dict[str, frozenset[str]] = {
    "booked": frozenset({"dispatched", "cancelled"}),
    "dispatched": frozenset({"in_transit", "booked", "cancelled"}),
    "in_transit": frozenset({"delivered", "dispatched", "cancelled"}),
    "delivered": frozenset({"invoiced", "in_transit"}),
    "invoiced": frozenset({"paid", "delivered"}),
    "paid": frozenset({"invoiced"}),
    "cancelled": frozenset({"booked"}),
}
# Statuses in which the load must have a driver and a truck.
REQUIRES_ASSIGNMENT = frozenset({"dispatched", "in_transit", "delivered"})
# Statuses in which the assigned driver and truck must be active (an active load).
ACTIVE_STATUSES = frozenset({"booked", "dispatched", "in_transit"})
NOT_DELETABLE = frozenset({"invoiced", "paid"})


def sees_all(actor: CurrentUser) -> bool:
    return Permission.LOADS_VIEW_ALL in actor.permissions


def driver_scope(actor: CurrentUser) -> int | None:
    """None for full organization access; otherwise the user whose driver record limits rows."""
    return None if sees_all(actor) else actor.id


def _require(actor: CurrentUser, permission: Permission) -> None:
    if permission not in actor.permissions:
        raise ForbiddenError("You do not have permission to perform this action.")


async def _require_assignable(
    conn: AsyncConnection, actor: CurrentUser, driver_id: int | None, truck_id: int | None
) -> None:
    """Lock the driver and truck FOR SHARE (blocks concurrent deactivation) and require
    that they are active and in the organization."""
    org = actor.organization_id
    if driver_id is not None and not await drivers.lock_if_assignable(conn, org, driver_id):
        raise BadRequestError(
            "The driver does not exist or is inactive.", code="driver_not_assignable"
        )
    if truck_id is not None and not await trucks.lock_if_assignable(conn, org, truck_id):
        raise BadRequestError(
            "The truck does not exist or is inactive.", code="truck_not_assignable"
        )


async def list_loads(
    conn: AsyncConnection,
    actor: CurrentUser,
    *,
    statuses: list[str] | None,
    driver_id: int | None,
    truck_id: int | None,
    load_number: str | None,
    limit: int,
    offset: int,
) -> tuple[list[Row], int]:
    return await loads.list_for_org(
        conn,
        actor.organization_id,
        driver_user=driver_scope(actor),
        statuses=statuses or None,
        driver_id=driver_id,
        truck_id=truck_id,
        load_number=load_number,
        limit=limit,
        offset=offset,
    )


async def get_load(conn: AsyncConnection, actor: CurrentUser, load_id: int) -> Row:
    """The load with its stops (as ``row["stops"]``), or 404 outside the caller's scope."""
    load = await loads.get(conn, actor.organization_id, load_id, driver_scope(actor))
    if load is None:
        raise NotFoundError("Load not found.")
    return {**load, "stops": await loads.list_stops(conn, load_id)}


async def create_load(conn: AsyncConnection, actor: CurrentUser, data: LoadCreate) -> Row:
    _require(actor, Permission.LOADS_CREATE)
    if data.driver_id is not None or data.truck_id is not None:
        _require(actor, Permission.LOADS_ASSIGN)
        await _require_assignable(conn, actor, data.driver_id, data.truck_id)

    fields = data.model_dump(exclude={"broker", "stops", "document_ids"})
    fields["broker_id"] = await brokers.find_or_create(conn, data.broker) if data.broker else None
    load_id = await loads.create(
        conn, organization_id=actor.organization_id, created_by=actor.id, **fields
    )
    await loads.replace_stops(conn, load_id, [stop.model_dump() for stop in data.stops])
    if data.document_ids:
        await documents.attach_to_load(conn, actor, data.document_ids, load_id)
    return await get_load(conn, actor, load_id)


async def update_load(
    conn: AsyncConnection, actor: CurrentUser, load_id: int, data: LoadUpdate
) -> Row:
    _require(actor, Permission.LOADS_UPDATE)
    current = await loads.lock(conn, actor.organization_id, load_id)
    if current is None:
        raise NotFoundError("Load not found.")

    fields = data.model_dump(exclude_unset=True, exclude={"broker", "stops"})

    # Assignment: only changes are checked, so an invoiced load whose driver has
    # since been deactivated can still be edited.
    changed = {
        key: fields[key]
        for key in ("driver_id", "truck_id")
        if key in fields and fields[key] != current[key]
    }
    if changed:
        _require(actor, Permission.LOADS_ASSIGN)
        if None in changed.values() and current["status"] in REQUIRES_ASSIGNMENT:
            raise BadRequestError(
                f"A {current['status'].replace('_', ' ')} load needs a driver and a truck.",
                code="assignment_required",
            )
        await _require_assignable(conn, actor, changed.get("driver_id"), changed.get("truck_id"))

    if "broker" in data.model_fields_set:
        fields["broker_id"] = (
            await brokers.find_or_create(conn, data.broker) if data.broker else None
        )
    if fields:
        await loads.update(conn, actor.organization_id, load_id, fields)
    if data.stops is not None:
        await loads.replace_stops(conn, load_id, [stop.model_dump() for stop in data.stops])
    return await get_load(conn, actor, load_id)


async def update_driver_notes(
    conn: AsyncConnection, actor: CurrentUser, load_id: int, text: str | None
) -> Row:
    """Driver notes are written only by the driver the load is assigned to."""
    await get_load(conn, actor, load_id)  # 404 outside the caller's scope.
    current = await loads.lock(conn, actor.organization_id, load_id)
    own_driver = await documents_repo.own_driver_id(conn, actor.organization_id, actor.id)
    if current is None or own_driver is None or current["driver_id"] != own_driver:
        raise ForbiddenError("Only the driver assigned to this load can write driver notes.")
    await loads.update(conn, actor.organization_id, load_id, {"driver_notes": text or None})
    return await get_load(conn, actor, load_id)


async def change_status(
    conn: AsyncConnection, actor: CurrentUser, load_id: int, status: str
) -> Row:
    _require(actor, Permission.LOADS_UPDATE)
    current = await loads.lock(conn, actor.organization_id, load_id)
    if current is None:
        raise NotFoundError("Load not found.")
    if status == current["status"]:
        return await get_load(conn, actor, load_id)

    allowed = TRANSITIONS[current["status"]]
    if status not in allowed:
        raise ConflictError(
            f"A {current['status'].replace('_', ' ')} load can move to: "
            f"{', '.join(sorted(s.replace('_', ' ') for s in allowed))}.",
            code="invalid_status_transition",
        )
    if status in REQUIRES_ASSIGNMENT and (
        current["driver_id"] is None or current["truck_id"] is None
    ):
        raise BadRequestError(
            f"Assign a driver and a truck before moving the load to {status.replace('_', ' ')}.",
            code="assignment_required",
        )
    if status in ACTIVE_STATUSES:
        # Entering an active status (e.g. restoring a cancelled load): the assigned
        # driver and truck must still be active.
        await _require_assignable(conn, actor, current["driver_id"], current["truck_id"])

    await loads.set_status(conn, actor.organization_id, load_id, status)
    return await get_load(conn, actor, load_id)


async def delete_load(conn: AsyncConnection, actor: CurrentUser, load_id: int) -> None:
    _require(actor, Permission.LOADS_DELETE)
    current = await loads.lock(conn, actor.organization_id, load_id)
    if current is None:
        raise NotFoundError("Load not found.")
    if current["status"] in NOT_DELETABLE:
        raise ConflictError("Invoiced and paid loads can't be deleted.", code="load_not_deletable")
    await loads.delete(conn, actor.organization_id, load_id)
