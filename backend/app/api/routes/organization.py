"""The caller's organization: join code and driver join requests."""

from typing import Annotated

from fastapi import APIRouter, Depends, status

from app.api.deps import DbConn, require_permission
from app.core.permissions import Permission
from app.schemas.organization import (
    ApproveJoinRequest,
    ApproveJoinResponse,
    JoinCodeResponse,
    JoinRequest,
)
from app.services import membership
from app.services.auth import CurrentUser

router = APIRouter(tags=["organization"])

OrgManager = Annotated[CurrentUser, Depends(require_permission(Permission.ORGANIZATION_MANAGE))]
MemberManager = Annotated[CurrentUser, Depends(require_permission(Permission.MEMBERS_MANAGE))]


@router.get("/join-code", response_model=JoinCodeResponse)
async def get_join_code(user: OrgManager, conn: DbConn) -> JoinCodeResponse:
    """The frontend builds the invite link from this code (e.g. /join?code=...)."""
    return JoinCodeResponse(join_code=await membership.get_join_code(conn, user))


@router.post("/join-code/regenerate", response_model=JoinCodeResponse)
async def regenerate_join_code(user: OrgManager, conn: DbConn) -> JoinCodeResponse:
    """Issue a new code; the previous code and its invite links stop working."""
    return JoinCodeResponse(join_code=await membership.regenerate_join_code(conn, user))


@router.get("/join-requests", response_model=list[JoinRequest])
async def list_join_requests(user: MemberManager, conn: DbConn) -> list[JoinRequest]:
    rows = await membership.list_join_requests(conn, user)
    return [JoinRequest(**row) for row in rows]


@router.post("/join-requests/{user_id}/approve", response_model=ApproveJoinResponse)
async def approve_join_request(
    user_id: int, user: MemberManager, conn: DbConn, body: ApproveJoinRequest | None = None
) -> ApproveJoinResponse:
    """Approve a pending driver. Links an existing driver record (driver_id) or
    creates a new one from the user's name and phone."""
    driver_id = await membership.approve(conn, user, user_id, body.driver_id if body else None)
    return ApproveJoinResponse(user_id=user_id, driver_id=driver_id)


@router.post("/join-requests/{user_id}/reject", status_code=status.HTTP_204_NO_CONTENT)
async def reject_join_request(user_id: int, user: MemberManager, conn: DbConn) -> None:
    """Reject and delete the pending account."""
    await membership.reject(conn, user, user_id)
