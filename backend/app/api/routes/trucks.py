"""Trucks in the caller's organization. Trucks are deactivated, never deleted."""

from typing import Annotated

from fastapi import APIRouter, Depends, status

from app.api.deps import DbConn, require_permission
from app.core.permissions import Permission
from app.schemas.common import ActiveStatus
from app.schemas.trucks import TruckCreate, TruckResponse, TruckUpdate
from app.services import trucks
from app.services.auth import CurrentUser

router = APIRouter(tags=["trucks"])

TruckManager = Annotated[CurrentUser, Depends(require_permission(Permission.TRUCKS_MANAGE))]


@router.get("", response_model=list[TruckResponse])
async def list_trucks(
    user: TruckManager, conn: DbConn, status: ActiveStatus = "active"
) -> list[TruckResponse]:
    return [TruckResponse(**row) for row in await trucks.list_trucks(conn, user, status)]


@router.post("", status_code=status.HTTP_201_CREATED, response_model=TruckResponse)
async def create_truck(body: TruckCreate, user: TruckManager, conn: DbConn) -> TruckResponse:
    return TruckResponse(**await trucks.create_truck(conn, user, body))


@router.get("/{truck_id}", response_model=TruckResponse)
async def get_truck(truck_id: int, user: TruckManager, conn: DbConn) -> TruckResponse:
    return TruckResponse(**await trucks.get_truck(conn, user, truck_id))


@router.patch("/{truck_id}", response_model=TruckResponse)
async def update_truck(
    truck_id: int, body: TruckUpdate, user: TruckManager, conn: DbConn
) -> TruckResponse:
    """Omitted fields are unchanged; ``null`` clears vin, plate, or equipment_type."""
    return TruckResponse(**await trucks.update_truck(conn, user, truck_id, body))


@router.post("/{truck_id}/deactivate", response_model=TruckResponse)
async def deactivate_truck(truck_id: int, user: TruckManager, conn: DbConn) -> TruckResponse:
    """Hide the truck from assignment and unassign it from drivers. Refused (409) while
    the truck is on an active load."""
    return TruckResponse(**await trucks.deactivate_truck(conn, user, truck_id))


@router.post("/{truck_id}/reactivate", response_model=TruckResponse)
async def reactivate_truck(truck_id: int, user: TruckManager, conn: DbConn) -> TruckResponse:
    return TruckResponse(**await trucks.reactivate_truck(conn, user, truck_id))
