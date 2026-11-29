from collections.abc import Callable

import psycopg
import pytest
from fastapi.testclient import TestClient

from tests.conftest import error_code, insert_load, register_dispatcher

VIN = "1FUJGLDR5CSBM1234"


@pytest.fixture
def dispatcher(client: TestClient) -> TestClient:
    register_dispatcher(client)
    return client


def create_truck(client: TestClient, unit_number: str = "101", **fields) -> dict:
    response = client.post("/api/trucks", json={"unit_number": unit_number, **fields})
    assert response.status_code == 201, response.text
    return response.json()


# --- Create, read, update ------------------------------------------------------------


def test_create_and_get_truck(dispatcher: TestClient) -> None:
    truck = create_truck(
        dispatcher,
        unit_number=" 101 ",
        vin=VIN.lower(),
        plate="ABC-1234",
        equipment_type="reefer",
    )
    assert truck["unit_number"] == "101"
    assert truck["vin"] == VIN  # Normalized to uppercase.
    assert truck["equipment_type"] == "reefer"
    assert truck["is_active"] is True
    assert dispatcher.get(f"/api/trucks/{truck['id']}").json() == truck


def test_create_validates_fields(dispatcher: TestClient) -> None:
    for body in (
        {"unit_number": ""},
        {"unit_number": "101", "vin": "1FUJGLDR5CSBM123O"},  # O is not allowed in VINs.
        {"unit_number": "101", "vin": "123"},
        {"unit_number": "101", "equipment_type": "van"},
        {"unit_number": "101", "color": "red"},  # Unknown field.
    ):
        response = dispatcher.post("/api/trucks", json=body)
        assert response.status_code == 422, body
        assert error_code(response) == "validation_error"


def test_unit_number_is_unique_including_inactive_trucks(dispatcher: TestClient) -> None:
    truck = create_truck(dispatcher, "101")
    dispatcher.post(f"/api/trucks/{truck['id']}/deactivate")

    response = dispatcher.post("/api/trucks", json={"unit_number": "101"})
    assert response.status_code == 409
    assert error_code(response) == "unit_number_taken"

    other = create_truck(dispatcher, "102")
    response = dispatcher.patch(f"/api/trucks/{other['id']}", json={"unit_number": "101"})
    assert response.status_code == 409
    assert error_code(response) == "unit_number_taken"


def test_patch_updates_only_given_fields_and_null_clears(dispatcher: TestClient) -> None:
    truck = create_truck(dispatcher, vin=VIN, plate="ABC-1234", equipment_type="flatbed")

    response = dispatcher.patch(
        f"/api/trucks/{truck['id']}", json={"plate": None, "equipment_type": "step_deck"}
    )
    assert response.status_code == 200
    updated = response.json()
    assert updated["plate"] is None
    assert updated["equipment_type"] == "step_deck"
    assert updated["vin"] == VIN
    assert updated["unit_number"] == "101"

    response = dispatcher.patch(f"/api/trucks/{truck['id']}", json={"unit_number": None})
    assert response.status_code == 422


def test_list_filters_by_status(dispatcher: TestClient) -> None:
    active = create_truck(dispatcher, "101")
    inactive = create_truck(dispatcher, "102")
    dispatcher.post(f"/api/trucks/{inactive['id']}/deactivate")

    def ids(query: str = "") -> list[int]:
        return [t["id"] for t in dispatcher.get(f"/api/trucks{query}").json()]

    assert ids() == [active["id"]]
    assert ids("?status=inactive") == [inactive["id"]]
    assert ids("?status=all") == [active["id"], inactive["id"]]
    assert dispatcher.get("/api/trucks?status=deleted").status_code == 422


# --- Deactivation ----------------------------------------------------------------------


def test_deactivate_and_reactivate(dispatcher: TestClient) -> None:
    truck = create_truck(dispatcher)
    response = dispatcher.post(f"/api/trucks/{truck['id']}/deactivate")
    assert response.status_code == 200
    assert response.json()["is_active"] is False
    # Idempotent.
    assert dispatcher.post(f"/api/trucks/{truck['id']}/deactivate").json()["is_active"] is False

    response = dispatcher.post(f"/api/trucks/{truck['id']}/reactivate")
    assert response.status_code == 200
    assert response.json()["is_active"] is True


def test_deactivate_blocked_by_active_load(dispatcher: TestClient, db: psycopg.Connection) -> None:
    truck = create_truck(dispatcher)
    load_id = insert_load(db, truck_id=truck["id"], status="in_transit")

    response = dispatcher.post(f"/api/trucks/{truck['id']}/deactivate")
    assert response.status_code == 409
    assert error_code(response) == "truck_has_active_loads"

    db.execute("UPDATE loads SET status = 'delivered' WHERE id = %s", (load_id,))
    response = dispatcher.post(f"/api/trucks/{truck['id']}/deactivate")
    assert response.status_code == 200
    # The historical load keeps its truck.
    row = db.execute("SELECT truck_id FROM loads WHERE id = %s", (load_id,)).fetchone()
    assert row["truck_id"] == truck["id"]


def test_deactivate_unassigns_truck_from_drivers(dispatcher: TestClient) -> None:
    truck = create_truck(dispatcher)
    driver = dispatcher.post(
        "/api/drivers", json={"full_name": "Team A", "current_truck_id": truck["id"]}
    ).json()
    assert driver["current_truck"] == {"id": truck["id"], "unit_number": "101"}

    dispatcher.post(f"/api/trucks/{truck['id']}/deactivate")
    assert dispatcher.get(f"/api/drivers/{driver['id']}").json()["current_truck"] is None


# --- Authorization and tenant isolation ------------------------------------------------


def test_other_organization_gets_404(
    make_client: Callable[[], TestClient], dispatcher: TestClient
) -> None:
    truck = create_truck(dispatcher)
    other = make_client()
    register_dispatcher(other, email="other@example.com", usdot_number="2000002")

    assert other.get("/api/trucks").json() == []
    path = f"/api/trucks/{truck['id']}"
    assert other.get(path).status_code == 404
    assert other.patch(path, json={"plate": "X"}).status_code == 404
    assert other.post(f"{path}/deactivate").status_code == 404
    assert other.post(f"{path}/reactivate").status_code == 404
    # Unit numbers are unique per organization only.
    assert other.post("/api/trucks", json={"unit_number": "101"}).status_code == 201


def test_requires_authentication(client: TestClient) -> None:
    assert client.get("/api/trucks").status_code == 401
