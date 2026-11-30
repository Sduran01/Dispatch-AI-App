"""What the model must return for a rate confirmation (OpenAI strict structured output).

Every field is required and nullable: strict mode needs all properties listed, and
null means "not on the document". Values are returned as printed; normalize.py
cleans them up and decides what to flag for review.
"""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.common import EquipmentType

# Form field names the model may list as uncertain. Stop fields use
# "stops.<index>.<field>" with a 0-based index, e.g. "stops.1.city".
TOP_LEVEL_FIELDS = (
    "load_number",
    "rate",
    "broker_name",
    "broker_mc",
    "broker_dot",
    "broker_contact_name",
    "broker_contact_phone",
    "broker_contact_email",
    "commodity",
    "weight_lbs",
    "equipment_type",
)
STOP_FIELDS = (
    "stop_type",
    "facility_name",
    "address",
    "city",
    "state",
    "zip",
    "window_start",
    "window_end",
    "reference",
)


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class ExtractedStop(_Strict):
    stop_type: Literal["pickup", "delivery"] = Field(
        description="pickup (shipper / origin) or delivery (receiver / consignee / destination)"
    )
    facility_name: str | None = Field(description="Shipper or receiver company / facility name")
    address: str | None = Field(description="Street address only")
    city: str | None
    state: str | None = Field(description="Two-letter US state or Canadian province code")
    zip: str | None = Field(description="ZIP or postal code")
    window_start: str | None = Field(
        description=(
            "Appointment time, or when the window opens, in the facility's local time exactly "
            "as printed: 'YYYY-MM-DDTHH:MM' (24-hour), or 'YYYY-MM-DD' if no time is given"
        )
    )
    window_end: str | None = Field(
        description="When the window closes, same format; null for a single appointment time"
    )
    reference: str | None = Field(
        description="Pickup / delivery / PO / BOL number for this stop; several joined with ', '"
    )


class ExtractedRateConfirmation(_Strict):
    is_rate_confirmation: bool = Field(
        description="false if the document is not a freight rate confirmation / load tender"
    )
    load_number: str | None = Field(description="The broker's load / order / confirmation number")
    rate: str | None = Field(
        description=(
            "Total amount the broker pays the carrier, including listed accessorials, as a plain "
            "number such as '2450.00'"
        )
    )
    broker_name: str | None = Field(
        description="The freight brokerage arranging the load, only if the document identifies it"
    )
    broker_mc: str | None = Field(description="The brokerage's MC number, digits only")
    broker_dot: str | None = Field(description="The brokerage's USDOT number, digits only")
    broker_contact_name: str | None = Field(description="Broker's agent / dispatcher contact")
    broker_contact_phone: str | None
    broker_contact_email: str | None
    commodity: str | None
    weight_lbs: int | None = Field(description="Total weight in pounds")
    equipment_type: EquipmentType | None = Field(
        description="Closest match for the required trailer; 'other' if none fits"
    )
    stops: list[ExtractedStop] = Field(description="Every pickup and delivery in route order")
    uncertain_fields: list[str] = Field(
        description=(
            "Names of fields whose value you are not sure about (hard to read, ambiguous, or "
            "inferred). Use the field names above; for stops use 'stops.<0-based index>.<field>'"
        )
    )
