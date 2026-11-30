"""Model calls that turn a rate confirmation file into ExtractedRateConfirmation."""

import base64
import logging
from dataclasses import dataclass
from typing import Protocol

from openai import AsyncOpenAI

from app.core.config import Settings
from app.extraction.schema import ExtractedRateConfirmation

logger = logging.getLogger(__name__)


class ExtractionError(Exception):
    """Reading failed; `message` is safe to show to the user."""

    def __init__(self, message: str) -> None:
        super().__init__(message)
        self.message = message


@dataclass(frozen=True)
class Carrier:
    """The organization receiving the rate confirmation, so it is not mistaken for the broker."""

    name: str
    mc_number: str | None
    usdot_number: str


class Extractor(Protocol):
    model: str

    async def extract(
        self, content: bytes, mime_type: str, filename: str, carrier: Carrier
    ) -> ExtractedRateConfirmation: ...


def instructions(carrier: Carrier) -> str:
    mc = f", MC {carrier.mc_number}" if carrier.mc_number else ""
    return f"""You read freight rate confirmations (load tenders) sent by freight brokers to a
trucking carrier and extract the load details.

The carrier receiving this document is {carrier.name} (USDOT {carrier.usdot_number}{mc}).
Never report the carrier as the broker.

The broker is the freight brokerage arranging the load. Do not assume the company that
issued or printed the document is the broker: shippers, receivers, and customers also send
load paperwork. Report a broker only when the document identifies it as the broker
(for example a "Broker" section, or a brokerage with its MC number). Otherwise leave
broker_name, broker_mc, and broker_dot null.

Rules:
- Copy values as printed. Do not guess or invent values; use null when a value is not on
  the document.
- Times are the facility's local time as printed, in 24-hour 'YYYY-MM-DDTHH:MM'. If only a
  date is given, return 'YYYY-MM-DD'. If the year is missing, use the year that makes the
  date the next upcoming one.
- List every stop in route order, with its type (pickup or delivery).
- rate is the total pay to the carrier for the load, as a plain number.
- MC and DOT numbers: digits only, without prefixes such as 'MC#'.
- Put every field you are unsure about in uncertain_fields.
- If the document is not a rate confirmation, set is_rate_confirmation to false and leave
  the other fields null or empty."""


def _file_part(content: bytes, mime_type: str, filename: str) -> dict:
    data = base64.b64encode(content).decode()
    if mime_type == "application/pdf":
        # PDFs are given to the model as text plus page images, so scans work too.
        return {
            "type": "input_file",
            "filename": filename,
            "file_data": f"data:application/pdf;base64,{data}",
        }
    return {"type": "input_image", "image_url": f"data:{mime_type};base64,{data}", "detail": "high"}


def build_request(
    model: str, content: bytes, mime_type: str, filename: str, carrier: Carrier
) -> dict:
    """Arguments for client.responses.parse (separate so tests can check them)."""
    return {
        "model": model,
        "instructions": instructions(carrier),
        "input": [
            {
                "role": "user",
                "content": [
                    _file_part(content, mime_type, filename),
                    {"type": "input_text", "text": "Extract the load details from this document."},
                ],
            }
        ],
        "text_format": ExtractedRateConfirmation,
        # Rate confirmations are business data: don't keep them as stored responses.
        "store": False,
    }


class OpenAIExtractor:
    def __init__(self, settings: Settings) -> None:
        if settings.openai_api_key is None:
            raise ValueError("OPENAI_API_KEY is not set")
        self.model = settings.extraction_model
        self._client = AsyncOpenAI(
            api_key=settings.openai_api_key.get_secret_value(),
            timeout=settings.extraction_timeout_seconds,
            max_retries=2,
        )

    async def extract(
        self, content: bytes, mime_type: str, filename: str, carrier: Carrier
    ) -> ExtractedRateConfirmation:
        try:
            response = await self._client.responses.parse(
                **build_request(self.model, content, mime_type, filename, carrier)
            )
        except Exception as exc:
            logger.exception("Rate confirmation extraction request failed")
            raise ExtractionError(
                "The reading service could not be reached. Try again in a moment."
            ) from exc
        if response.output_parsed is None:
            logger.error("Extraction returned no parsed output (refusal or incomplete)")
            raise ExtractionError("The rate confirmation could not be read. Try again.")
        return response.output_parsed


class FakeExtractor:
    """Deterministic extractor for automated tests (EXTRACTION_PROVIDER=fake).

    The file name selects the outcome: names containing "not-ratecon" are not rate
    confirmations, names containing "fail" raise an error; anything else returns a
    two-stop load with one uncertain field (the delivery address).
    """

    model = "fake"

    async def extract(
        self, content: bytes, mime_type: str, filename: str, carrier: Carrier
    ) -> ExtractedRateConfirmation:
        if "fail" in filename:
            raise ExtractionError(
                "The reading service could not be reached. Try again in a moment."
            )
        if "not-ratecon" in filename:
            return ExtractedRateConfirmation.model_validate(
                {**_FAKE, "is_rate_confirmation": False}
            )
        return ExtractedRateConfirmation.model_validate(_FAKE)


_FAKE = {
    "is_rate_confirmation": True,
    "load_number": "FAKE-48213",
    "rate": "$2,450.00",
    "broker_name": "Total Quality Logistics",
    "broker_mc": "411443",
    "broker_dot": None,
    "broker_contact_name": "Jamie Agent",
    "broker_contact_phone": "(513) 555-0100",
    "broker_contact_email": "jamie@example.com",
    "commodity": "Produce",
    "weight_lbs": 42000,
    "equipment_type": "reefer",
    "stops": [
        {
            "stop_type": "pickup",
            "facility_name": "Fresno Farms",
            "address": "100 Main St",
            "city": "Fresno",
            "state": "CA",
            "zip": "93701",
            "window_start": "2026-12-01T08:00",
            "window_end": "2026-12-01T10:00",
            "reference": "PU-77",
        },
        {
            "stop_type": "delivery",
            "facility_name": "Dallas DC",
            "address": "5 Dock Rd",
            "city": "Dallas",
            "state": "TX",
            "zip": None,
            "window_start": "2026-12-03T14:30",
            "window_end": None,
            "reference": None,
        },
    ],
    "uncertain_fields": ["stops.1.address"],
}


def get_extractor(settings: Settings) -> Extractor | None:
    """The configured extractor, or None when extraction is not set up."""
    if settings.extraction_provider == "fake":
        return FakeExtractor()
    if settings.openai_api_key is None or not settings.openai_api_key.get_secret_value():
        return None
    return OpenAIExtractor(settings)
