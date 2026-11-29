from datetime import datetime
from typing import Annotated, Literal, Self

from pydantic import BaseModel, BeforeValidator, ConfigDict, StringConstraints, model_validator

UnitNumber = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=50)]


def _normalize_vin(value: object) -> object:
    # Runs before validation: StringConstraints checks the pattern before to_upper.
    return value.strip().upper() if isinstance(value, str) else value


# 17 characters; VINs never contain I, O, or Q.
Vin = Annotated[
    str, BeforeValidator(_normalize_vin), StringConstraints(pattern=r"^[A-HJ-NPR-Z0-9]{17}$")
]
Plate = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=20)]
EquipmentType = Literal[
    "dry_van", "reefer", "flatbed", "step_deck", "power_only", "box_truck", "hotshot", "other"
]


class TruckCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    unit_number: UnitNumber
    vin: Vin | None = None
    plate: Plate | None = None
    equipment_type: EquipmentType | None = None


class TruckUpdate(BaseModel):
    """Partial update: omitted fields are unchanged; ``null`` clears an optional field."""

    model_config = ConfigDict(extra="forbid")

    unit_number: UnitNumber | None = None
    vin: Vin | None = None
    plate: Plate | None = None
    equipment_type: EquipmentType | None = None

    @model_validator(mode="after")
    def check_required_not_null(self) -> Self:
        if "unit_number" in self.model_fields_set and self.unit_number is None:
            raise ValueError("unit_number cannot be null")
        return self


class TruckResponse(BaseModel):
    id: int
    unit_number: str
    vin: str | None
    plate: str | None
    equipment_type: EquipmentType | None
    is_active: bool
    created_at: datetime
    updated_at: datetime
