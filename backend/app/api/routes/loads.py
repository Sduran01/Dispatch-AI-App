"""Loads and their stops. Permissions and the driver data scope are enforced in
services/loads.py; responses omit the rate for users without loads.view_all."""

from typing import Annotated, Any

from fastapi import APIRouter, Query, status
from fastapi.responses import Response

from app.api.deps import CurrentUserDep, DbConn
from app.schemas.drivers import TruckSummary
from app.schemas.loads import (
    BrokerOut,
    DriverNotesUpdate,
    DriverRef,
    LoadCreate,
    LoadPage,
    LoadResponse,
    LoadStatus,
    LoadSummary,
    LoadUpdate,
    StatusChange,
    StopBrief,
    StopOut,
)
from app.services import loads
from app.services.auth import CurrentUser

router = APIRouter(tags=["loads"])


def _driver(row: dict[str, Any]) -> DriverRef | None:
    if row["driver_id"] is None:
        return None
    return DriverRef(id=row["driver_id"], full_name=row["driver_full_name"])


def _truck(row: dict[str, Any]) -> TruckSummary | None:
    if row["truck_id"] is None:
        return None
    return TruckSummary(id=row["truck_id"], unit_number=row["truck_unit_number"])


def _rate(row: dict[str, Any], user: CurrentUser) -> dict[str, Any]:
    # Leaving `rate` unset omits it from the JSON (exclude_unset) for drivers.
    return {"rate": row["rate"]} if loads.sees_all(user) else {}


def _internal_notes(row: dict[str, Any], user: CurrentUser) -> dict[str, Any]:
    # Internal notes are dispatcher-only, like the rate.
    return {"notes": row["notes"]} if loads.sees_all(user) else {}


def to_response(row: dict[str, Any], user: CurrentUser) -> LoadResponse:
    broker = None
    if row["broker_id"] is not None:
        broker = BrokerOut(
            id=row["broker_id"],
            name=row["broker_name"],
            mc_number=row["broker_mc_number"],
            dot_number=row["broker_dot_number"],
        )
    return LoadResponse(
        id=row["id"],
        load_number=row["load_number"],
        status=row["status"],
        broker=broker,
        broker_contact_name=row["broker_contact_name"],
        broker_contact_phone=row["broker_contact_phone"],
        broker_contact_email=row["broker_contact_email"],
        commodity=row["commodity"],
        weight_lbs=row["weight_lbs"],
        equipment_type=row["equipment_type"],
        driver_instructions=row["driver_instructions"],
        driver_notes=row["driver_notes"],
        driver=_driver(row),
        truck=_truck(row),
        stops=[StopOut(**stop) for stop in row["stops"]],
        created_at=row["created_at"],
        updated_at=row["updated_at"],
        **_rate(row, user),
        **_internal_notes(row, user),
    )


def _brief(row: dict[str, Any], prefix: str) -> StopBrief | None:
    if row[f"{prefix}_city"] is None:
        return None
    return StopBrief(
        city=row[f"{prefix}_city"],
        state=row[f"{prefix}_state"],
        timezone=row[f"{prefix}_timezone"],
        window_start=row[f"{prefix}_window_start"],
    )


def to_summary(row: dict[str, Any], user: CurrentUser) -> LoadSummary:
    return LoadSummary(
        id=row["id"],
        load_number=row["load_number"],
        status=row["status"],
        broker_name=row["broker_name"],
        broker_mc_number=row["broker_mc_number"],
        broker_dot_number=row["broker_dot_number"],
        equipment_type=row["equipment_type"],
        driver=_driver(row),
        truck=_truck(row),
        first_pickup=_brief(row, "pickup"),
        last_delivery=_brief(row, "delivery"),
        updated_at=row["updated_at"],
        **_rate(row, user),
    )


@router.get("", response_model=LoadPage, response_model_exclude_unset=True)
async def list_loads(
    user: CurrentUserDep,
    conn: DbConn,
    status: Annotated[
        list[LoadStatus] | None, Query(description="Repeat to match several.")
    ] = None,
    driver_id: int | None = None,
    truck_id: int | None = None,
    load_number: Annotated[str | None, Query(max_length=50)] = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> LoadPage:
    """Dispatchers see all loads in the organization; drivers see loads assigned to them.
    Ordered by first pickup, newest first. `load_number` matches exactly (used to warn
    about likely duplicates)."""
    rows, total = await loads.list_loads(
        conn,
        user,
        statuses=status,
        driver_id=driver_id,
        truck_id=truck_id,
        load_number=load_number.strip() if load_number else None,
        limit=limit,
        offset=offset,
    )
    return LoadPage(items=[to_summary(row, user) for row in rows], total=total)


@router.post(
    "",
    status_code=status.HTTP_201_CREATED,
    response_model=LoadResponse,
    response_model_exclude_unset=True,
)
async def create_load(body: LoadCreate, user: CurrentUserDep, conn: DbConn) -> LoadResponse:
    """Create a booked load with its stops in one transaction. Requires loads.create, and
    loads.assign when a driver or truck is set. The broker is matched by MC/DOT number or
    created."""
    row = await loads.create_load(conn, user, body)
    return to_response(row, user)


@router.get("/{load_id}", response_model=LoadResponse, response_model_exclude_unset=True)
async def get_load(load_id: int, user: CurrentUserDep, conn: DbConn) -> LoadResponse:
    return to_response(await loads.get_load(conn, user, load_id), user)


@router.patch("/{load_id}", response_model=LoadResponse, response_model_exclude_unset=True)
async def update_load(
    load_id: int, body: LoadUpdate, user: CurrentUserDep, conn: DbConn
) -> LoadResponse:
    """Partial update (loads.update; loads.assign to change the driver or truck).
    `stops`, when present, replaces all stops. `broker: null` removes the broker."""
    return to_response(await loads.update_load(conn, user, load_id, body), user)


@router.patch(
    "/{load_id}/driver-notes", response_model=LoadResponse, response_model_exclude_unset=True
)
async def update_driver_notes(
    load_id: int, body: DriverNotesUpdate, user: CurrentUserDep, conn: DbConn
) -> LoadResponse:
    """The assigned driver's own notes on the load (only that driver may write them;
    dispatchers read them). Others: 403, or 404 outside the caller's scope."""
    return to_response(
        await loads.update_driver_notes(conn, user, load_id, body.driver_notes), user
    )


@router.post("/{load_id}/status", response_model=LoadResponse, response_model_exclude_unset=True)
async def change_status(
    load_id: int, body: StatusChange, user: CurrentUserDep, conn: DbConn
) -> LoadResponse:
    """Move one step forward or back, cancel, or restore (see docs/api-design.md)."""
    return to_response(await loads.change_status(conn, user, load_id, body.status), user)


@router.delete("/{load_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_load(load_id: int, user: CurrentUserDep, conn: DbConn) -> Response:
    """Hard delete for mistaken entries (loads.delete). Not allowed for invoiced or paid loads."""
    await loads.delete_load(conn, user, load_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
