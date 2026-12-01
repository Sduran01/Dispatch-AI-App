from datetime import datetime
from decimal import Decimal
from typing import Annotated, Literal, Self
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import (
    AfterValidator,
    AwareDatetime,
    BaseModel,
    BeforeValidator,
    ConfigDict,
    Field,
    StringConstraints,
    model_validator,
)

from app.schemas.auth import DigitsId, Email, Phone
from app.schemas.common import EquipmentType
from app.schemas.drivers import TruckSummary

LoadStatus = Literal[
    "booked", "dispatched", "in_transit", "delivered", "invoiced", "paid", "cancelled"
]
StopType = Literal["pickup", "delivery"]


def _text(max_length: int):
    return Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=max_length)
    ]


def _upper(value: object) -> object:
    return value.strip().upper() if isinstance(value, str) else value


def _check_timezone(value: str) -> str:
    try:
        ZoneInfo(value)
    except (ZoneInfoNotFoundError, ValueError) as exc:
        raise ValueError("not a known IANA time zone, e.g. America/Chicago") from exc
    return value


StateCode = Annotated[str, BeforeValidator(_upper), StringConstraints(pattern=r"^[A-Z]{2}$")]
TimeZone = Annotated[str, StringConstraints(strip_whitespace=True), AfterValidator(_check_timezone)]
Rate = Annotated[Decimal, Field(ge=0, max_digits=10, decimal_places=2)]
Weight = Annotated[int, Field(gt=0, le=1_000_000)]
Notes = Annotated[str, StringConstraints(strip_whitespace=True, max_length=5000)]

# Load notes by audience (requirements §6): internal notes are dispatcher-only;
# driver instructions are written by dispatchers for the driver; driver notes are
# written by the assigned driver.
INTERNAL_NOTES_DESCRIPTION = "Internal notes for dispatchers. Never shown to drivers."
INSTRUCTIONS_DESCRIPTION = "Instructions for the assigned driver, who can read them."


class StopIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    stop_type: StopType
    facility_name: _text(200) | None = None
    address: _text(300)
    city: _text(100)
    state: StateCode
    zip: _text(10) | None = None
    timezone: TimeZone | None = Field(
        default=None, description="IANA zone of the facility. Required when a window is set."
    )
    window_start: AwareDatetime | None = None
    window_end: AwareDatetime | None = None
    reference: _text(100) | None = None

    @model_validator(mode="after")
    def check_window(self) -> Self:
        if self.window_end is not None and self.window_start is None:
            raise ValueError("window_end requires window_start")
        if self.window_start is not None and self.timezone is None:
            raise ValueError("timezone is required when an appointment window is set")
        if self.window_end is not None and self.window_end < self.window_start:
            raise ValueError("window_end must not be before window_start")
        return self


def _check_stops(stops: list[StopIn]) -> list[StopIn]:
    types = {stop.stop_type for stop in stops}
    if types != {"pickup", "delivery"}:
        raise ValueError("a load needs at least one pickup and one delivery")
    return stops


Stops = Annotated[list[StopIn], Field(min_length=2, max_length=20), AfterValidator(_check_stops)]


class BrokerIn(BaseModel):
    """Matched by MC or DOT number; created if neither matches (which needs `name`).
    Shared broker data is never edited through a load."""

    model_config = ConfigDict(extra="forbid")

    name: _text(200) | None = None
    mc_number: DigitsId | None = None
    dot_number: DigitsId | None = None

    @model_validator(mode="after")
    def check_identifier(self) -> Self:
        if self.mc_number is None and self.dot_number is None:
            raise ValueError("a broker needs an MC or DOT number")
        return self


class LoadCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    load_number: _text(50)
    broker: BrokerIn | None = None
    broker_contact_name: _text(200) | None = None
    broker_contact_phone: Phone | None = None
    broker_contact_email: Email | None = None
    rate: Rate | None = None
    commodity: _text(200) | None = None
    weight_lbs: Weight | None = None
    equipment_type: EquipmentType | None = None
    notes: Notes | None = Field(default=None, description=INTERNAL_NOTES_DESCRIPTION)
    driver_instructions: Notes | None = Field(default=None, description=INSTRUCTIONS_DESCRIPTION)
    driver_id: int | None = None
    truck_id: int | None = None
    stops: Stops
    document_ids: list[int] = Field(
        default=[],
        max_length=10,
        description="Existing documents (e.g. the uploaded rate confirmation) to link to the load.",
    )


class LoadUpdate(BaseModel):
    """Partial update: omitted fields are unchanged; ``null`` clears an optional field.
    ``stops``, when present, replaces all stops."""

    model_config = ConfigDict(extra="forbid")

    load_number: _text(50) | None = None
    broker: BrokerIn | None = None
    broker_contact_name: _text(200) | None = None
    broker_contact_phone: Phone | None = None
    broker_contact_email: Email | None = None
    rate: Rate | None = None
    commodity: _text(200) | None = None
    weight_lbs: Weight | None = None
    equipment_type: EquipmentType | None = None
    notes: Notes | None = Field(default=None, description=INTERNAL_NOTES_DESCRIPTION)
    driver_instructions: Notes | None = Field(default=None, description=INSTRUCTIONS_DESCRIPTION)
    driver_id: int | None = None
    truck_id: int | None = None
    stops: Stops | None = None

    @model_validator(mode="after")
    def check_required_not_null(self) -> Self:
        for name in ("load_number", "stops"):
            if name in self.model_fields_set and getattr(self, name) is None:
                raise ValueError(f"{name} cannot be null")
        return self


class DriverNotesUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    driver_notes: Notes | None = Field(description="null or empty clears them.")


class StatusChange(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: LoadStatus


class BrokerOut(BaseModel):
    id: int
    name: str
    mc_number: str | None
    dot_number: str | None


class DriverRef(BaseModel):
    id: int
    full_name: str


class StopOut(BaseModel):
    id: int
    stop_order: int
    stop_type: StopType
    facility_name: str | None
    address: str
    city: str
    state: str
    zip: str | None
    timezone: str | None
    window_start: datetime | None
    window_end: datetime | None
    reference: str | None


class StopBrief(BaseModel):
    city: str
    state: str
    timezone: str | None
    window_start: datetime | None


# `rate` is omitted from responses for users without loads.view_all (drivers);
# routes serialize these models with exclude_unset.
RATE_DESCRIPTION = "Omitted for users who only see their own loads (drivers)."


class LoadResponse(BaseModel):
    id: int
    load_number: str
    status: LoadStatus
    broker: BrokerOut | None
    broker_contact_name: str | None
    broker_contact_phone: str | None
    broker_contact_email: str | None
    rate: Decimal | None = Field(default=None, description=RATE_DESCRIPTION)
    commodity: str | None
    weight_lbs: int | None
    equipment_type: EquipmentType | None
    notes: str | None = Field(
        default=None,
        description="Internal notes. Omitted for users who only see their own loads (drivers).",
    )
    driver_instructions: str | None
    driver_notes: str | None = Field(description="Written by the assigned driver.")
    driver: DriverRef | None
    truck: TruckSummary | None
    stops: list[StopOut]
    created_at: datetime
    updated_at: datetime


class LoadSummary(BaseModel):
    id: int
    load_number: str
    status: LoadStatus
    broker_name: str | None
    broker_mc_number: str | None
    broker_dot_number: str | None
    rate: Decimal | None = Field(default=None, description=RATE_DESCRIPTION)
    equipment_type: EquipmentType | None
    driver: DriverRef | None
    truck: TruckSummary | None
    first_pickup: StopBrief | None
    last_delivery: StopBrief | None
    updated_at: datetime


class LoadPage(BaseModel):
    items: list[LoadSummary]
    total: int
