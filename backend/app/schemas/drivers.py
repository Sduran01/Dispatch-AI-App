from datetime import datetime
from typing import Annotated, Self

from pydantic import BaseModel, ConfigDict, StringConstraints, model_validator

from app.schemas.auth import Name, Phone

CdlNumber = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=40)]


class DriverCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    full_name: Name
    phone: Phone | None = None
    cdl_number: CdlNumber | None = None
    current_truck_id: int | None = None


class DriverUpdate(BaseModel):
    """Partial update: omitted fields are unchanged; ``null`` clears an optional field."""

    model_config = ConfigDict(extra="forbid")

    full_name: Name | None = None
    phone: Phone | None = None
    cdl_number: CdlNumber | None = None
    current_truck_id: int | None = None

    @model_validator(mode="after")
    def check_required_not_null(self) -> Self:
        if "full_name" in self.model_fields_set and self.full_name is None:
            raise ValueError("full_name cannot be null")
        return self


class TruckSummary(BaseModel):
    id: int
    unit_number: str


class DriverResponse(BaseModel):
    id: int
    full_name: str
    phone: str | None
    cdl_number: str | None
    user_id: int | None
    """Linked user account, set when a join request is approved."""
    is_active: bool
    current_truck: TruckSummary | None
    created_at: datetime
    updated_at: datetime
