from collections.abc import Callable

import psycopg
import pytest
from fastapi.testclient import TestClient

from app.extraction.extractors import Carrier, build_request, instructions
from app.extraction.normalize import normalize
from app.extraction.schema import ExtractedRateConfirmation
from app.main import app
from tests.conftest import error_code, register_dispatcher
from tests.test_documents import PDF, approved_driver, create_load, start, upload, uploaded

CARRIER = Carrier("Dana Freight", "777777", "1000001")


def result(**overrides) -> ExtractedRateConfirmation:
    base = {
        "is_rate_confirmation": True,
        "load_number": "48213",
        "rate": "2450.00",
        "broker_name": "TQL",
        "broker_mc": "411443",
        "broker_dot": None,
        "broker_contact_name": None,
        "broker_contact_phone": None,
        "broker_contact_email": None,
        "commodity": None,
        "weight_lbs": None,
        "equipment_type": None,
        "stops": [
            {
                "stop_type": "pickup",
                "facility_name": None,
                "address": "1 A St",
                "city": "Fresno",
                "state": "CA",
                "zip": None,
                "window_start": "2026-12-01T08:00",
                "window_end": None,
                "reference": None,
            },
            {
                "stop_type": "delivery",
                "facility_name": None,
                "address": "2 B St",
                "city": "Dallas",
                "state": "TX",
                "zip": None,
                "window_start": "2026-12-03T14:30",
                "window_end": None,
                "reference": None,
            },
        ],
        "uncertain_fields": [],
    }
    return ExtractedRateConfirmation.model_validate({**base, **overrides})


def flags(data: dict) -> dict[str, str]:
    return {flag["field"]: flag["reason"] for flag in data["flags"]}


# --- Normalization and flags (FR-3) ------------------------------------------------------


def test_clean_result_has_no_flags() -> None:
    data = normalize(result())
    assert data["flags"] == []
    assert data["fields"]["rate"] == "2450.00"
    assert data["fields"]["stops"][0]["window_start"] == "2026-12-01T08:00"


def test_values_are_cleaned_up() -> None:
    stops = result().model_dump()["stops"]
    stops[0]["state"] = " ca "
    data = normalize(
        result(
            rate="$2,450",
            broker_mc="MC# 411-443",
            broker_contact_email=" Ops@Broker.com ",
            stops=stops,
        )
    )
    fields = data["fields"]
    assert fields["rate"] == "2450.00"
    assert fields["broker_mc"] == "411443"
    assert fields["broker_contact_email"] == "Ops@Broker.com"
    assert fields["stops"][0]["state"] == "CA"
    assert data["flags"] == []


def test_missing_required_fields_are_flagged() -> None:
    stops = result().model_dump()["stops"][:1]  # Pickup only.
    stops[0]["address"] = None
    stops[0]["window_start"] = None
    data = normalize(result(load_number=None, rate=None, stops=stops))
    assert flags(data) == {
        "load_number": "missing",
        "rate": "missing",
        "stops": "missing",
        "stops.0.address": "missing",
        "stops.0.window_start": "missing",
    }


def test_broker_is_optional() -> None:
    data = normalize(result(broker_name=None, broker_mc=None))
    assert data["flags"] == []


def test_broker_without_mc_or_dot_is_left_empty() -> None:
    # E.g. the shipper's name on its own paperwork: not reliably the broker.
    data = normalize(
        result(broker_name="Hart Lumber", broker_mc=None, uncertain_fields=["broker_name"])
    )
    fields = data["fields"]
    assert (fields["broker_name"], fields["broker_mc"], fields["broker_dot"]) == (None, None, None)
    assert data["flags"] == []


def test_broker_number_without_a_name_flags_the_name() -> None:
    data = normalize(result(broker_name=None, broker_dot="2233445", broker_mc=None))
    assert data["fields"]["broker_dot"] == "2233445"
    assert flags(data) == {"broker_name": "missing"}


def test_unreadable_values_are_flagged_and_dropped() -> None:
    stops = result().model_dump()["stops"]
    stops[0]["state"] = "California"
    stops[0]["window_end"] = "2026-12-01T07:00"  # Before the start.
    stops[1]["window_start"] = "Dec 3 afternoon"
    data = normalize(
        result(
            rate="call for rate",
            broker_mc="1234567890123",
            broker_contact_email="nope",
            stops=stops,
        )
    )
    assert flags(data) == {
        "rate": "invalid",
        "broker_mc": "invalid",
        "broker_contact_email": "invalid",
        "stops.0.state": "invalid",
        "stops.0.window_end": "invalid",
        "stops.1.window_start": "invalid",
    }
    fields = data["fields"]
    assert fields["rate"] is None
    assert fields["stops"][0]["state"] is None
    assert fields["stops"][0]["window_end"] is None


def test_date_without_time_is_uncertain() -> None:
    stops = result().model_dump()["stops"]
    stops[1]["window_start"] = "2026-12-03"
    data = normalize(result(stops=stops))
    assert data["fields"]["stops"][1]["window_start"] == "2026-12-03T00:00"
    assert flags(data) == {"stops.1.window_start": "uncertain"}


def test_uncertain_fields_keep_only_known_names() -> None:
    data = normalize(
        result(uncertain_fields=["rate", "stops.1.city", "stops.9.city", "stops.0.color", "foo"])
    )
    assert flags(data) == {"rate": "uncertain", "stops.1.city": "uncertain"}


# --- The OpenAI request (not sent) ------------------------------------------------------


def test_request_for_a_pdf() -> None:
    request = build_request("gpt-test", PDF, "application/pdf", "rc.pdf", CARRIER)
    assert request["model"] == "gpt-test"
    assert request["text_format"] is ExtractedRateConfirmation
    assert request["store"] is False
    part = request["input"][0]["content"][0]
    assert part["type"] == "input_file"
    assert part["filename"] == "rc.pdf"
    assert part["file_data"].startswith("data:application/pdf;base64,")


def test_request_for_an_image() -> None:
    part = build_request("m", b"\x89PNG", "image/png", "rc.png", CARRIER)["input"][0]["content"][0]
    assert part["type"] == "input_image"
    assert part["image_url"].startswith("data:image/png;base64,")


def test_instructions_name_the_carrier_so_it_is_not_taken_for_the_broker() -> None:
    text = instructions(CARRIER)
    assert "Dana Freight (USDOT 1000001, MC 777777)" in text
    assert "Never report the carrier as the broker" in text
    assert "Do not assume the company that\nissued or printed the document is the broker" in text


def test_output_schema_is_strict_compatible() -> None:
    schema = ExtractedRateConfirmation.model_json_schema()
    assert schema["additionalProperties"] is False
    assert set(schema["required"]) == set(schema["properties"])  # Strict mode: all required.


# --- API: reading in the background (fake extractor) --------------------------------------


@pytest.fixture
def dispatcher(client: TestClient) -> TestClient:
    register_dispatcher(client)
    return client


def extract(client: TestClient, document_id: int):
    return client.post(f"/api/documents/{document_id}/extract")


def test_extraction_flow(dispatcher: TestClient, db: psycopg.Connection) -> None:
    document = uploaded(dispatcher)
    assert document["extraction"]["status"] == "not_started"

    response = extract(dispatcher, document["id"])
    assert response.status_code == 202
    assert response.json()["extraction"]["status"] == "processing"

    # The background job ran after the response.
    read = dispatcher.get(f"/api/documents/{document['id']}").json()["extraction"]
    assert read["status"] == "processed"
    assert read["error"] is None
    assert read["fields"]["load_number"] == "FAKE-48213"
    assert read["fields"]["rate"] == "2450.00"
    assert read["fields"]["stops"][0]["window_start"] == "2026-12-01T08:00"
    assert read["fields"]["broker_mc"] == "411443"
    assert {f["field"]: f["reason"] for f in read["flags"]} == {"stops.1.address": "uncertain"}
    stored = db.execute("SELECT extracted_fields FROM documents").fetchone()["extracted_fields"]
    assert stored["model"] == "fake"
    # Reading never creates a load (FR-4).
    assert db.execute("SELECT count(*) AS n FROM loads").fetchone()["n"] == 0


def test_not_a_rate_confirmation(dispatcher: TestClient) -> None:
    document = uploaded(dispatcher, filename="not-ratecon.pdf")
    extract(dispatcher, document["id"])
    read = dispatcher.get(f"/api/documents/{document['id']}").json()["extraction"]
    assert read["status"] == "failed"
    assert "doesn't look like a rate confirmation" in read["error"]
    assert read["fields"] is None


def test_failure_can_be_retried(dispatcher: TestClient) -> None:
    document = uploaded(dispatcher, filename="fail.pdf")
    extract(dispatcher, document["id"])
    read = dispatcher.get(f"/api/documents/{document['id']}").json()["extraction"]
    assert read["status"] == "failed"
    assert read["error"] == "The reading service could not be reached. Try again in a moment."

    retry = extract(dispatcher, document["id"])
    assert retry.status_code == 202
    assert retry.json()["extraction"]["status"] == "processing"


def test_unexpected_errors_are_recorded_without_details(
    dispatcher: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    async def boom(*args, **kwargs):
        raise RuntimeError("secret internal detail")

    monkeypatch.setattr(app.state.extractor, "extract", boom)
    document = uploaded(dispatcher)
    extract(dispatcher, document["id"])
    read = dispatcher.get(f"/api/documents/{document['id']}").json()["extraction"]
    assert read["status"] == "failed"
    assert "secret" not in read["error"]


def test_a_read_in_progress_is_not_started_twice(
    dispatcher: TestClient, db: psycopg.Connection
) -> None:
    document = uploaded(dispatcher)
    db.execute("UPDATE documents SET status = 'processing' WHERE id = %s", (document["id"],))
    response = extract(dispatcher, document["id"])
    assert response.status_code == 202
    # No second job ran: still processing.
    assert dispatcher.get(f"/api/documents/{document['id']}").json()["extraction"]["status"] == (
        "processing"
    )


def test_a_stuck_read_shows_as_failed_and_can_restart(
    dispatcher: TestClient, db: psycopg.Connection
) -> None:
    document = uploaded(dispatcher)
    # Backdate the read. The set_updated_at trigger would overwrite updated_at, so it is
    # switched off for this one UPDATE.
    db.execute("ALTER TABLE documents DISABLE TRIGGER documents_set_updated_at")
    try:
        db.execute(
            "UPDATE documents SET status = 'processing', updated_at = now() - interval '10 minutes'"
            " WHERE id = %s",
            (document["id"],),
        )
    finally:
        db.execute("ALTER TABLE documents ENABLE TRIGGER documents_set_updated_at")

    read = dispatcher.get(f"/api/documents/{document['id']}").json()["extraction"]
    assert read == {
        "status": "failed",
        "error": "Reading took too long. Try again.",
        "fields": None,
        "flags": None,
    }
    extract(dispatcher, document["id"])
    assert dispatcher.get(f"/api/documents/{document['id']}").json()["extraction"]["status"] == (
        "processed"
    )


def test_only_rate_confirmations_are_read(dispatcher: TestClient) -> None:
    document = uploaded(dispatcher, doc_type="bol")
    assert "extraction" not in document
    response = extract(dispatcher, document["id"])
    assert response.status_code == 400
    assert error_code(response) == "extraction_not_supported"


def test_unavailable_without_an_extractor(
    dispatcher: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(app.state, "extractor", None)
    document = uploaded(dispatcher)
    response = extract(dispatcher, document["id"])
    assert response.status_code == 503
    assert error_code(response) == "extraction_unavailable"


def test_drivers_cannot_read_or_see_results(
    make_client: Callable[[], TestClient], dispatcher: TestClient
) -> None:
    driver, driver_id = approved_driver(make_client, dispatcher)
    truck = dispatcher.post("/api/trucks", json={"unit_number": "7"}).json()
    load = create_load(dispatcher, driver_id=driver_id, truck_id=truck["id"])
    document = uploaded(dispatcher, links=[{"load_id": load["id"]}])
    extract(dispatcher, document["id"])

    seen = driver.get(f"/api/documents/{document['id']}").json()
    assert "extraction" not in seen  # It includes the rate.
    response = extract(driver, document["id"])
    assert response.status_code == 403


def test_other_organization_gets_404(
    make_client: Callable[[], TestClient], dispatcher: TestClient
) -> None:
    document = uploaded(dispatcher)
    other = make_client()
    register_dispatcher(other, email="other@example.com", usdot_number="2000002")
    assert extract(other, document["id"]).status_code == 404
    assert start(other).status_code == 200  # Sanity: the other dispatcher can upload.
    assert upload(other).status_code == 201
