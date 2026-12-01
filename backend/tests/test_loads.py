from collections.abc import Callable

import psycopg
import pytest
from fastapi.testclient import TestClient

from tests.conftest import error_code, login, register_dispatcher, register_driver

PICKUP = {
    "stop_type": "pickup",
    "facility_name": "Acme DC",
    "address": "100 Main St",
    "city": "Fresno",
    "state": "ca",
    "timezone": "America/Los_Angeles",
    "window_start": "2026-12-01T16:00:00Z",
    "window_end": "2026-12-01T18:00:00Z",
    "reference": "PU-1",
}
DELIVERY = {
    "stop_type": "delivery",
    "address": "5 Dock Rd",
    "city": "Dallas",
    "state": "TX",
    "timezone": "America/Chicago",
    "window_start": "2026-12-03T14:00:00Z",
}


def load_body(**fields) -> dict:
    return {"load_number": "48213", "rate": "2450.50", "stops": [PICKUP, DELIVERY], **fields}


@pytest.fixture
def dispatcher(client: TestClient) -> TestClient:
    register_dispatcher(client)
    return client


def create_load(client: TestClient, **fields) -> dict:
    response = client.post("/api/loads", json=load_body(**fields))
    assert response.status_code == 201, response.text
    return response.json()


def create_driver_and_truck(client: TestClient, unit: str = "101") -> tuple[int, int]:
    truck_id = client.post("/api/trucks", json={"unit_number": unit}).json()["id"]
    driver_id = client.post("/api/drivers", json={"full_name": f"Driver {unit}"}).json()["id"]
    return driver_id, truck_id


def approved_driver(
    make_client: Callable[[], TestClient], dispatcher: TestClient
) -> tuple[TestClient, int]:
    """A logged-in driver user and their driver record id."""
    code = dispatcher.get("/api/organization/join-code").json()["join_code"]
    register_driver(make_client(), code)
    (request,) = dispatcher.get("/api/organization/join-requests").json()
    approval = dispatcher.post(f"/api/organization/join-requests/{request['user_id']}/approve")
    driver = make_client()
    assert login(driver, "driver@example.com").status_code == 200
    return driver, approval.json()["driver_id"]


# --- Create and read ---------------------------------------------------------------


def test_create_load_with_stops(dispatcher: TestClient) -> None:
    load = create_load(dispatcher, commodity="Produce", weight_lbs=42000, equipment_type="reefer")

    assert load["status"] == "booked"
    assert load["rate"] == "2450.50"  # Decimal as a string: cents are never rounded.
    assert load["broker"] is None
    assert [s["stop_order"] for s in load["stops"]] == [1, 2]
    pickup = load["stops"][0]
    assert pickup["state"] == "CA"  # Normalized.
    assert pickup["window_start"] == "2026-12-01T16:00:00Z"
    assert pickup["timezone"] == "America/Los_Angeles"
    assert dispatcher.get(f"/api/loads/{load['id']}").json() == load


@pytest.mark.parametrize(
    "stops",
    [
        [PICKUP],  # Fewer than two stops.
        [PICKUP, {**PICKUP, "reference": "PU-2"}],  # No delivery.
        [{**PICKUP, "timezone": None}, DELIVERY],  # Window without a time zone.
        [{**PICKUP, "timezone": "Mars/Olympus"}, DELIVERY],  # Unknown zone.
        [{**PICKUP, "window_end": "2026-12-01T15:00:00Z"}, DELIVERY],  # End before start.
        [{**DELIVERY, "window_start": None, "window_end": "2026-12-03T14:00:00Z"}, PICKUP],
        [{**PICKUP, "window_start": "2026-12-01T16:00:00"}, DELIVERY],  # No UTC offset.
        [{**PICKUP, "state": "California"}, DELIVERY],
    ],
)
def test_create_validates_stops(dispatcher: TestClient, stops: list[dict]) -> None:
    response = dispatcher.post("/api/loads", json=load_body(stops=stops))
    assert response.status_code == 422, stops


def test_stops_in_any_order_and_without_windows(dispatcher: TestClient) -> None:
    bare_pickup = {k: v for k, v in PICKUP.items() if not k.startswith("window")} | {
        "timezone": None
    }
    load = create_load(dispatcher, stops=[DELIVERY, bare_pickup, {**DELIVERY, "city": "Austin"}])
    assert [s["stop_type"] for s in load["stops"]] == ["delivery", "pickup", "delivery"]


def test_create_validates_load_fields(dispatcher: TestClient) -> None:
    for fields in (
        {"rate": "-1"},
        {"rate": "12.345"},
        {"weight_lbs": 0},
        {"equipment_type": "van"},
        {"load_number": " "},
        {"status": "paid"},  # Status is not set on create.
    ):
        response = dispatcher.post("/api/loads", json=load_body(**fields))
        assert response.status_code == 422, fields


# --- Brokers ---------------------------------------------------------------------------


def test_broker_is_created_then_reused_without_editing(
    dispatcher: TestClient, db: psycopg.Connection
) -> None:
    first = create_load(dispatcher, broker={"name": "TQL", "mc_number": "411443"})
    second = create_load(
        dispatcher, broker={"name": "Total Quality", "mc_number": "411443", "dot_number": "999"}
    )
    assert second["broker"] == first["broker"]
    assert second["broker"]["name"] == "TQL"  # Shared broker data is never edited.
    assert second["broker"]["dot_number"] is None
    assert db.execute("SELECT count(*) AS n FROM brokers").fetchone()["n"] == 1

    by_dot = create_load(dispatcher, broker={"name": "Coyote", "dot_number": "2242"})
    assert by_dot["broker"]["dot_number"] == "2242"


def test_broker_needs_an_identifier(dispatcher: TestClient) -> None:
    response = dispatcher.post("/api/loads", json=load_body(broker={"name": "No Numbers"}))
    assert response.status_code == 422


def test_broker_can_be_matched_by_number_alone(dispatcher: TestClient) -> None:
    known = create_load(dispatcher, broker={"name": "TQL", "mc_number": "411443"})
    matched = create_load(dispatcher, broker={"mc_number": "411443"})
    assert matched["broker"] == known["broker"]

    response = dispatcher.post("/api/loads", json=load_body(broker={"dot_number": "999"}))
    assert response.status_code == 400
    assert error_code(response) == "broker_name_required"


def test_broker_is_optional_and_can_be_added_later(dispatcher: TestClient) -> None:
    load = create_load(dispatcher)
    assert load["broker"] is None
    updated = dispatcher.patch(
        f"/api/loads/{load['id']}", json={"broker": {"name": "TQL", "mc_number": "411443"}}
    )
    assert updated.json()["broker"]["name"] == "TQL"


def test_broker_identifiers_of_two_brokers_conflict(dispatcher: TestClient) -> None:
    create_load(dispatcher, broker={"name": "A", "mc_number": "1"})
    create_load(dispatcher, broker={"name": "B", "dot_number": "2"})
    response = dispatcher.post(
        "/api/loads", json=load_body(broker={"name": "A", "mc_number": "1", "dot_number": "2"})
    )
    assert response.status_code == 409
    assert error_code(response) == "broker_identifier_conflict"


def test_brokers_are_shared_across_organizations(
    make_client: Callable[[], TestClient], dispatcher: TestClient
) -> None:
    mine = create_load(dispatcher, broker={"name": "TQL", "mc_number": "411443"})
    other = make_client()
    register_dispatcher(other, email="other@example.com", usdot_number="2000002")
    theirs = create_load(other, broker={"name": "TQL", "mc_number": "411443"})
    assert theirs["broker"]["id"] == mine["broker"]["id"]


# --- Update ----------------------------------------------------------------------------


def test_patch_fields_broker_and_replace_stops(dispatcher: TestClient) -> None:
    load = create_load(dispatcher, broker={"name": "TQL", "mc_number": "411443"}, notes="Call")

    response = dispatcher.patch(
        f"/api/loads/{load['id']}",
        json={
            "rate": "2600",
            "notes": None,
            "broker": None,
            "stops": [PICKUP, {**DELIVERY, "city": "Austin"}, DELIVERY],
        },
    )
    assert response.status_code == 200, response.text
    updated = response.json()
    assert updated["rate"] == "2600.00"
    assert updated["notes"] is None
    assert updated["broker"] is None
    assert [s["city"] for s in updated["stops"]] == ["Fresno", "Austin", "Dallas"]
    assert [s["stop_order"] for s in updated["stops"]] == [1, 2, 3]
    assert updated["load_number"] == "48213"

    for body in ({"stops": None}, {"load_number": None}, {"stops": [PICKUP]}):
        assert dispatcher.patch(f"/api/loads/{load['id']}", json=body).status_code == 422


def test_assignment_requires_active_driver_and_truck(dispatcher: TestClient) -> None:
    driver_id, truck_id = create_driver_and_truck(dispatcher)
    load = create_load(dispatcher, driver_id=driver_id, truck_id=truck_id)
    assert load["driver"] == {"id": driver_id, "full_name": "Driver 101"}
    assert load["truck"] == {"id": truck_id, "unit_number": "101"}

    other_driver, other_truck = create_driver_and_truck(dispatcher, "102")
    dispatcher.post(f"/api/drivers/{other_driver}/deactivate")
    dispatcher.post(f"/api/trucks/{other_truck}/deactivate")
    response = dispatcher.patch(f"/api/loads/{load['id']}", json={"driver_id": other_driver})
    assert response.status_code == 400
    assert error_code(response) == "driver_not_assignable"
    response = dispatcher.post("/api/loads", json=load_body(truck_id=other_truck))
    assert response.status_code == 400
    assert error_code(response) == "truck_not_assignable"

    # Unassigning a booked load is fine.
    response = dispatcher.patch(
        f"/api/loads/{load['id']}", json={"driver_id": None, "truck_id": None}
    )
    assert response.json()["driver"] is None


def test_edits_allowed_at_any_status_even_with_inactive_assignment(
    dispatcher: TestClient, db: psycopg.Connection
) -> None:
    driver_id, truck_id = create_driver_and_truck(dispatcher)
    load = create_load(dispatcher, driver_id=driver_id, truck_id=truck_id)
    db.execute("UPDATE loads SET status = 'paid' WHERE id = %s", (load["id"],))
    dispatcher.post(f"/api/drivers/{driver_id}/deactivate")

    response = dispatcher.patch(
        f"/api/loads/{load['id']}", json={"rate": "1", "driver_id": driver_id}
    )
    assert response.status_code == 200
    assert response.json()["rate"] == "1.00"


# --- Status ----------------------------------------------------------------------------


def set_status(client: TestClient, load_id: int, status: str):
    return client.post(f"/api/loads/{load_id}/status", json={"status": status})


def test_status_flow_forward_back_cancel_and_restore(dispatcher: TestClient) -> None:
    driver_id, truck_id = create_driver_and_truck(dispatcher)
    load_id = create_load(dispatcher, driver_id=driver_id, truck_id=truck_id)["id"]

    for status in ("dispatched", "in_transit", "delivered", "invoiced", "paid"):
        response = set_status(dispatcher, load_id, status)
        assert response.status_code == 200, (status, response.text)
        assert response.json()["status"] == status
    for status in ("invoiced", "delivered", "in_transit"):  # One step back at a time.
        assert set_status(dispatcher, load_id, status).status_code == 200
    assert set_status(dispatcher, load_id, "cancelled").status_code == 200
    assert set_status(dispatcher, load_id, "booked").status_code == 200
    assert set_status(dispatcher, load_id, "booked").status_code == 200  # Same status: no-op.


@pytest.mark.parametrize(
    ("start", "target"),
    [
        ("booked", "in_transit"),  # Skips a step.
        ("booked", "paid"),
        ("delivered", "cancelled"),
        ("invoiced", "cancelled"),
        ("paid", "booked"),
        ("cancelled", "dispatched"),
    ],
)
def test_invalid_transitions(
    dispatcher: TestClient, db: psycopg.Connection, start: str, target: str
) -> None:
    driver_id, truck_id = create_driver_and_truck(dispatcher)
    load_id = create_load(dispatcher, driver_id=driver_id, truck_id=truck_id)["id"]
    db.execute("UPDATE loads SET status = %s WHERE id = %s", (start, load_id))

    response = set_status(dispatcher, load_id, target)
    assert response.status_code == 409
    assert error_code(response) == "invalid_status_transition"


def test_dispatch_requires_driver_and_truck(dispatcher: TestClient) -> None:
    driver_id, truck_id = create_driver_and_truck(dispatcher)
    load_id = create_load(dispatcher, driver_id=driver_id)["id"]

    response = set_status(dispatcher, load_id, "dispatched")
    assert response.status_code == 400
    assert error_code(response) == "assignment_required"

    dispatcher.patch(f"/api/loads/{load_id}", json={"truck_id": truck_id})
    assert set_status(dispatcher, load_id, "dispatched").status_code == 200

    response = dispatcher.patch(f"/api/loads/{load_id}", json={"truck_id": None})
    assert response.status_code == 400
    assert error_code(response) == "assignment_required"


def test_restoring_a_load_requires_its_driver_to_be_active(dispatcher: TestClient) -> None:
    driver_id, truck_id = create_driver_and_truck(dispatcher)
    load_id = create_load(dispatcher, driver_id=driver_id, truck_id=truck_id)["id"]
    set_status(dispatcher, load_id, "cancelled")
    # A cancelled load is not active, so the driver can be deactivated.
    assert dispatcher.post(f"/api/drivers/{driver_id}/deactivate").status_code == 200

    response = set_status(dispatcher, load_id, "booked")
    assert response.status_code == 400
    assert error_code(response) == "driver_not_assignable"


def test_active_load_blocks_driver_deactivation(dispatcher: TestClient) -> None:
    driver_id, truck_id = create_driver_and_truck(dispatcher)
    create_load(dispatcher, driver_id=driver_id, truck_id=truck_id)
    response = dispatcher.post(f"/api/drivers/{driver_id}/deactivate")
    assert response.status_code == 409


# --- Delete ----------------------------------------------------------------------------


def test_delete_rules(dispatcher: TestClient, db: psycopg.Connection) -> None:
    for status in ("booked", "dispatched", "in_transit", "delivered", "cancelled"):
        load_id = create_load(dispatcher)["id"]
        db.execute("UPDATE loads SET status = %s WHERE id = %s", (status, load_id))
        assert dispatcher.delete(f"/api/loads/{load_id}").status_code == 204, status
        assert dispatcher.get(f"/api/loads/{load_id}").status_code == 404
    assert db.execute("SELECT count(*) AS n FROM load_stops").fetchone()["n"] == 0

    for status in ("invoiced", "paid"):
        load_id = create_load(dispatcher)["id"]
        db.execute("UPDATE loads SET status = %s WHERE id = %s", (status, load_id))
        response = dispatcher.delete(f"/api/loads/{load_id}")
        assert response.status_code == 409
        assert error_code(response) == "load_not_deletable"


# --- List ------------------------------------------------------------------------------


def test_list_filters_and_paging(dispatcher: TestClient) -> None:
    driver_id, truck_id = create_driver_and_truck(dispatcher)
    early = create_load(dispatcher, load_number="A1")
    late = create_load(
        dispatcher,
        load_number="A2",
        driver_id=driver_id,
        truck_id=truck_id,
        stops=[{**PICKUP, "window_start": "2027-01-05T16:00:00Z", "window_end": None}, DELIVERY],
    )
    cancelled = create_load(dispatcher, load_number="A1")
    set_status(dispatcher, cancelled["id"], "cancelled")

    page = dispatcher.get("/api/loads").json()
    assert page["total"] == 3
    first = page["items"][0]
    assert first["id"] == late["id"]  # Newest first pickup first.
    assert first["first_pickup"]["city"] == "Fresno"
    assert first["last_delivery"]["city"] == "Dallas"
    assert first["driver"]["id"] == driver_id
    assert first["rate"] == "2450.50"

    def ids(query: str) -> list[int]:
        return [item["id"] for item in dispatcher.get(f"/api/loads?{query}").json()["items"]]

    assert set(ids("status=booked&status=dispatched")) == {early["id"], late["id"]}
    assert ids("status=cancelled") == [cancelled["id"]]
    assert ids(f"driver_id={driver_id}") == [late["id"]]
    assert ids(f"truck_id={truck_id}") == [late["id"]]
    assert set(ids("load_number=A1")) == {early["id"], cancelled["id"]}

    second_page = dispatcher.get("/api/loads?limit=2&offset=2").json()
    assert len(second_page["items"]) == 1
    assert second_page["total"] == 3
    assert dispatcher.get("/api/loads?offset=10").json() == {"items": [], "total": 3}


# --- Driver data scope, permissions, tenant isolation ------------------------------------


def test_driver_sees_only_own_loads_without_rate(
    make_client: Callable[[], TestClient], dispatcher: TestClient
) -> None:
    driver, driver_id = approved_driver(make_client, dispatcher)
    _, truck_id = create_driver_and_truck(dispatcher)
    mine = create_load(
        dispatcher, driver_id=driver_id, truck_id=truck_id, broker={"name": "TQL", "mc_number": "1"}
    )
    create_load(dispatcher, load_number="NOT-MINE")

    page = driver.get("/api/loads").json()
    assert page["total"] == 1
    assert page["items"][0]["id"] == mine["id"]
    assert "rate" not in page["items"][0]

    detail = driver.get(f"/api/loads/{mine['id']}").json()
    assert "rate" not in detail
    assert detail["broker"]["name"] == "TQL"
    assert detail["stops"][0]["city"] == "Fresno"


def test_driver_cannot_see_others_or_change_loads(
    make_client: Callable[[], TestClient], dispatcher: TestClient
) -> None:
    driver, driver_id = approved_driver(make_client, dispatcher)
    _, truck_id = create_driver_and_truck(dispatcher)
    mine = create_load(dispatcher, driver_id=driver_id, truck_id=truck_id)
    other = create_load(dispatcher, load_number="NOT-MINE")

    assert driver.get(f"/api/loads/{other['id']}").status_code == 404
    for method, path, body in (
        ("post", "/api/loads", load_body()),
        ("patch", f"/api/loads/{mine['id']}", {"notes": "x"}),
        ("post", f"/api/loads/{mine['id']}/status", {"status": "dispatched"}),
        ("delete", f"/api/loads/{mine['id']}", None),
    ):
        kwargs = {"json": body} if body is not None else {}
        response = getattr(driver, method)(path, **kwargs)
        assert response.status_code == 403, path
        assert error_code(response) == "forbidden"


def test_other_organization_cannot_see_or_use_loads(
    make_client: Callable[[], TestClient], dispatcher: TestClient
) -> None:
    driver_id, truck_id = create_driver_and_truck(dispatcher)
    load = create_load(dispatcher)
    other = make_client()
    register_dispatcher(other, email="other@example.com", usdot_number="2000002")

    assert other.get("/api/loads").json() == {"items": [], "total": 0}
    path = f"/api/loads/{load['id']}"
    assert other.get(path).status_code == 404
    assert other.patch(path, json={"notes": "x"}).status_code == 404
    assert other.post(f"{path}/status", json={"status": "cancelled"}).status_code == 404
    assert other.delete(path).status_code == 404

    # Another organization's driver and truck cannot be assigned.
    response = other.post("/api/loads", json=load_body(driver_id=driver_id))
    assert error_code(response) == "driver_not_assignable"
    response = other.post("/api/loads", json=load_body(truck_id=truck_id))
    assert error_code(response) == "truck_not_assignable"


def test_requires_authentication(client: TestClient) -> None:
    assert client.get("/api/loads").status_code == 401


# --- Notes by audience ------------------------------------------------------------------


def test_notes_by_audience(make_client: Callable[[], TestClient], dispatcher: TestClient) -> None:
    driver, driver_id = approved_driver(make_client, dispatcher)
    load = create_load(
        dispatcher,
        driver_id=driver_id,
        notes="Broker pays slow; push for quick pay",
        driver_instructions="Call the receiver one hour out",
    )
    assert load["notes"] == "Broker pays slow; push for quick pay"
    assert load["driver_instructions"] == "Call the receiver one hour out"
    assert load["driver_notes"] is None

    # Drivers never get internal notes; they read the instructions.
    seen = driver.get(f"/api/loads/{load['id']}").json()
    assert "notes" not in seen
    assert seen["driver_instructions"] == "Call the receiver one hour out"

    # The assigned driver writes driver notes; the dispatcher reads them.
    written = driver.patch(
        f"/api/loads/{load['id']}/driver-notes", json={"driver_notes": "  Dock 4, ask for Sam "}
    )
    assert written.status_code == 200, written.text
    assert written.json()["driver_notes"] == "Dock 4, ask for Sam"
    assert "notes" not in written.json()
    assert (
        dispatcher.get(f"/api/loads/{load['id']}").json()["driver_notes"] == "Dock 4, ask for Sam"
    )

    # Drivers can't write instructions or internal notes; dispatchers can't write driver notes.
    for field in ("notes", "driver_instructions"):
        assert driver.patch(f"/api/loads/{load['id']}", json={field: "x"}).status_code == 403
    response = dispatcher.patch(f"/api/loads/{load['id']}/driver-notes", json={"driver_notes": "x"})
    assert response.status_code == 403
    assert (
        dispatcher.patch(f"/api/loads/{load['id']}", json={"driver_notes": "x"}).status_code == 422
    )  # Not a field of the load form.

    # Clearing.
    cleared = driver.patch(f"/api/loads/{load['id']}/driver-notes", json={"driver_notes": ""})
    assert cleared.json()["driver_notes"] is None


def test_only_the_assigned_driver_writes_driver_notes(
    make_client: Callable[[], TestClient], dispatcher: TestClient
) -> None:
    driver, driver_id = approved_driver(make_client, dispatcher)
    other = create_load(dispatcher, load_number="OTHER")
    response = driver.patch(f"/api/loads/{other['id']}/driver-notes", json={"driver_notes": "x"})
    assert response.status_code == 404  # Not their load: not even visible.

    mine = create_load(dispatcher, driver_id=driver_id)
    dispatcher.patch(f"/api/loads/{mine['id']}", json={"driver_id": None})
    response = driver.patch(f"/api/loads/{mine['id']}/driver-notes", json={"driver_notes": "x"})
    assert response.status_code == 404  # Unassigned: no longer theirs.
