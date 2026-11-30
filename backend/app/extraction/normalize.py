"""Clean up a model answer and decide which fields need the dispatcher's attention (FR-3).

The result is stored in documents.extracted_fields and pre-fills the New load review
form. Field names match the form ("broker_mc", "stops.0.window_start").

The broker is optional: it is kept only when an MC or DOT number identifies it.
Otherwise the broker fields are left empty, without flags, so the dispatcher can save
the load and assign the broker later.

Flag reasons:
- "missing": a required field was not found on the document.
- "uncertain": the model reported it was unsure.
- "invalid": a value was found but could not be read (e.g. a malformed rate or date).
"""

import re
from decimal import Decimal, InvalidOperation
from typing import Any

from app.extraction.schema import STOP_FIELDS, TOP_LEVEL_FIELDS, ExtractedRateConfirmation

_DATETIME = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$")
_DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
_STATE = re.compile(r"^[A-Z]{2}$")
_EMAIL = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
_BROKER = ("broker_name", "broker_mc", "broker_dot")


def _text(value: str | None, max_length: int) -> str | None:
    if value is None:
        return None
    value = " ".join(value.split())
    return value[:max_length] or None


def _digits(value: str | None) -> tuple[str | None, bool]:
    """(digits, valid): 'MC# 123-456' -> '123456'."""
    if value is None:
        return None, True
    digits = re.sub(r"\D", "", value)
    if not digits:
        return None, True
    return (digits, True) if len(digits) <= 10 else (None, False)


def _rate(value: str | None) -> tuple[str | None, bool]:
    if value is None:
        return None, True
    cleaned = re.sub(r"[^\d.]", "", value)
    try:
        amount = Decimal(cleaned).quantize(Decimal("0.01"))
    except InvalidOperation:
        return None, False
    if amount < 0 or amount >= Decimal("100000000"):
        return None, False
    return str(amount), True


def _time(value: str | None) -> tuple[str | None, str | None]:
    """(datetime-local value, flag reason). A date without a time becomes 00:00 and is
    flagged as uncertain."""
    if value is None:
        return None, None
    value = value.strip()
    if _DATETIME.match(value):
        return value, None
    if _DATE.match(value):
        return f"{value}T00:00", "uncertain"
    return None, "invalid"


def normalize(result: ExtractedRateConfirmation) -> dict[str, Any]:
    """{"fields": {...form values...}, "flags": [{"field", "reason"}]}"""
    flags: dict[str, str] = {}

    def flag(field: str, reason: str) -> None:
        # "missing" and "invalid" are more specific than "uncertain".
        if flags.get(field) in (None, "uncertain"):
            flags[field] = reason

    mc, mc_ok = _digits(result.broker_mc)
    dot, dot_ok = _digits(result.broker_dot)
    rate, rate_ok = _rate(result.rate)
    email = _text(result.broker_contact_email, 254)
    if email and not _EMAIL.match(email):
        flag("broker_contact_email", "invalid")
        email = None
    weight = result.weight_lbs if result.weight_lbs and 0 < result.weight_lbs <= 1_000_000 else None

    fields: dict[str, Any] = {
        "load_number": _text(result.load_number, 50),
        "rate": rate,
        "broker_name": _text(result.broker_name, 200),
        "broker_mc": mc,
        "broker_dot": dot,
        "broker_contact_name": _text(result.broker_contact_name, 200),
        "broker_contact_phone": _text(result.broker_contact_phone, 40),
        "broker_contact_email": email,
        "commodity": _text(result.commodity, 200),
        "weight_lbs": weight,
        "equipment_type": result.equipment_type,
        "stops": [],
    }
    # A number that was found but can't be read is flagged (informational; never blocks).
    if not mc_ok:
        flag("broker_mc", "invalid")
    if not dot_ok:
        flag("broker_dot", "invalid")
    broker_identified = bool(mc or dot)
    if not broker_identified:
        # Not reliably identified: leave the broker empty rather than guess.
        fields["broker_name"] = fields["broker_mc"] = fields["broker_dot"] = None
    if not rate_ok:
        flag("rate", "invalid")
    if result.weight_lbs is not None and weight is None:
        flag("weight_lbs", "invalid")

    for index, stop in enumerate(result.stops[:20]):
        state = (stop.state or "").strip().upper() or None
        start, start_flag = _time(stop.window_start)
        end, end_flag = _time(stop.window_end)
        prefix = f"stops.{index}"
        if state is not None and not _STATE.match(state):
            flag(f"{prefix}.state", "invalid")
            state = None
        for name, reason in (("window_start", start_flag), ("window_end", end_flag)):
            if reason:
                flag(f"{prefix}.{name}", reason)
        if end and not start:
            start, end = end, None
        if start and end and end < start:
            flag(f"{prefix}.window_end", "invalid")
            end = None
        fields["stops"].append(
            {
                "stop_type": stop.stop_type,
                "facility_name": _text(stop.facility_name, 200),
                "address": _text(stop.address, 300),
                "city": _text(stop.city, 100),
                "state": state,
                "zip": _text(stop.zip, 10),
                "window_start": start,
                "window_end": end,
                "reference": _text(stop.reference, 100),
            }
        )
        for name in ("address", "city", "state", "window_start"):
            if fields["stops"][index][name] is None:
                flag(f"{prefix}.{name}", "missing")

    # Required to save the load: load number, rate, a pickup and a delivery. The broker
    # is optional; a new broker needs a name, so flag it when only the number was found.
    for name in ("load_number", "rate"):
        if fields[name] is None:
            flag(name, "missing")
    if broker_identified and fields["broker_name"] is None:
        flag("broker_name", "missing")
    types = {stop["stop_type"] for stop in fields["stops"]}
    for stop_type in ("pickup", "delivery"):
        if stop_type not in types:
            flag("stops", "missing")

    # Fields the model was unsure about, restricted to known field names.
    stop_count = len(fields["stops"])
    for name in result.uncertain_fields:
        parts = name.split(".")
        known = (len(parts) == 1 and name in TOP_LEVEL_FIELDS) or (
            len(parts) == 3
            and parts[0] == "stops"
            and parts[1].isdigit()
            and int(parts[1]) < stop_count
            and parts[2] in STOP_FIELDS
        )
        # Uncertainty about a broker that was dropped is moot.
        if known and not (name in _BROKER and not broker_identified):
            flag(name, "uncertain")

    return {"fields": fields, "flags": [{"field": f, "reason": r} for f, r in flags.items()]}
