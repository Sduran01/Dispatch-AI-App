"""Drivers in the caller's organization. Drivers are deactivated, never deleted."""

from typing import Annotated, Any

from fastapi import APIRouter, Depends, status

from app.api.deps import CurrentUserDep, DbConn, require_permission
from app.core.permissions import Permission
from app.schemas.common import ActiveStatus
from app.schemas.drivers import DriverCreate, DriverResponse, DriverUpdate, TruckSummary
from app.services import drivers
from app.services.auth import CurrentUser

router = APIRouter(tags=["drivers"])

DriverManager = Annotated[CurrentUser, Depends(require_permission(Permission.DRIVERS_MANAGE))]


def to_response(row: dict[str, Any]) -> DriverResponse:
    truck = None
    if row["truck_id"] is not None:
        truck = TruckSummary(id=row["truck_id"], unit_number=row["truck_unit_number"])
    return DriverResponse(
        id=row["id"],
        full_name=row["full_name"],
        phone=row["phone"],
        cdl_number=row["cdl_number"],
        user_id=row["user_id"],
        is_active=row["is_active"],
        current_truck=truck,
        created_at=row["created_at"],
        updated_at=row["updated_at"],
    )


# Declared before /{driver_id}.
@router.get("/me", response_model=DriverResponse)
async def get_own_driver(user: CurrentUserDep, conn: DbConn) -> DriverResponse:
    """The caller's own driver record. 404 if no driver record is linked to the account."""
    return to_response(await drivers.get_own_driver(conn, user))


@router.get("", response_model=list[DriverResponse])
async def list_drivers(
    user: DriverManager, conn: DbConn, status: ActiveStatus = "active"
) -> list[DriverResponse]:
    return [to_response(row) for row in await drivers.list_drivers(conn, user, status)]


@router.post("", status_code=status.HTTP_201_CREATED, response_model=DriverResponse)
async def create_driver(body: DriverCreate, user: DriverManager, conn: DbConn) -> DriverResponse:
    """Create a driver record without a user account. A driver's account is linked when
    their join request is approved."""
    return to_response(await drivers.create_driver(conn, user, body))


@router.get("/{driver_id}", response_model=DriverResponse)
async def get_driver(driver_id: int, user: DriverManager, conn: DbConn) -> DriverResponse:
    return to_response(await drivers.get_driver(conn, user, driver_id))


@router.patch("/{driver_id}", response_model=DriverResponse)
async def update_driver(
    driver_id: int, body: DriverUpdate, user: DriverManager, conn: DbConn
) -> DriverResponse:
    """Omitted fields are unchanged; ``null`` clears phone, cdl_number, or
    current_truck_id. The truck must be active."""
    return to_response(await drivers.update_driver(conn, user, driver_id, body))


@router.post("/{driver_id}/deactivate", response_model=DriverResponse)
async def deactivate_driver(driver_id: int, user: DriverManager, conn: DbConn) -> DriverResponse:
    """Hide the driver from assignment and clear their current truck. A linked account
    that holds only the driver role is deactivated and signed out. Refused (409) while
    the driver is on an active load."""
    return to_response(await drivers.deactivate_driver(conn, user, driver_id))


@router.post("/{driver_id}/reactivate", response_model=DriverResponse)
async def reactivate_driver(driver_id: int, user: DriverManager, conn: DbConn) -> DriverResponse:
    return to_response(await drivers.reactivate_driver(conn, user, driver_id))
