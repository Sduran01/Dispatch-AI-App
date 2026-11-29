from datetime import datetime

from pydantic import BaseModel, ConfigDict


class JoinCodeResponse(BaseModel):
    join_code: str


class JoinRequest(BaseModel):
    user_id: int
    email: str
    full_name: str
    phone: str | None
    requested_at: datetime


class ApproveJoinRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    driver_id: int | None = None
    """Existing driver record to link. When omitted, a new driver record is created."""


class ApproveJoinResponse(BaseModel):
    user_id: int
    driver_id: int
