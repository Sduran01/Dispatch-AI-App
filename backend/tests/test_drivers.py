from collections.abc import Callable

import psycopg
import pytest
from fastapi.testclient import TestClient

from tests.conftest import (
    PASSWORD,
    error_code,
    insert_load,
    login,
    register_dispatcher,
    register_driver,
)


@pytest.fixture
def dispatcher(client: TestClient) -> TestClient:
    register_dispatcher(client)
    return client


def create_driver(client: TestClient, full_name: str = "Alex Driver", **fields) -> dict:
    response = client.post("/api/drivers", json={"full_name": full_name, **fields})
    assert response.status_code == 201, response.text
    return response.json()


def create_truck(client: TestClient, unit_number: str = "101") -> int:
    return client.post("/api/trucks", json={"unit_number": unit_number}).json()["id"]


def approved_driver(
    make_client: Callable[[], TestClient], dispatcher: TestClient
) -> tuple[TestClient, int]:
    """A driver who registered with the join code and was approved and logged in.
    Returns (driver client, driver id)."""
    code = dispatcher.get("/api/organization/join-code").json()["join_code"]
    register_driver(make_client(), code)
    (request,) = dispatcher.get("/api/organization/join-requests").json()
    approval = dispatcher.post(f"/api/organization/join-requests/{request['user_id']}/approve")
    driver = make_client()
    assert login(driver, "driver@example.com").status_code == 200
    return driver, approval.json()["driver_id"]


# --- Create, read, update ------------------------------------------------------------


def test_create_and_get_driver(dispatcher: TestClient) -> None:
    truck_id = create_truck(dispatcher)
    driver = create_driver(
        dispatcher,
        full_name=" Alex Driver ",
        phone="555-0101",
        cdl_number="D1234567",
        current_truck_id=truck_id,
    )
    assert driver["full_name"] == "Alex Driver"
    assert driver["cdl_number"] == "D1234567"
    assert driver["current_truck"] == {"id": truck_id, "unit_number": "101"}
    assert driver["user_id"] is None
    assert driver["is_active"] is True
    assert dispatcher.get(f"/api/drivers/{driver['id']}").json() == driver


def test_create_rejects_user_link_and_unknown_fields(dispatcher: TestClient) -> None:
    response = dispatcher.post("/api/drivers", json={"full_name": "A", "user_id": 1})
    assert response.status_code == 422
    assert dispatcher.post("/api/drivers", json={"full_name": " "}).status_code == 422


def test_patch_and_clear_fields(dispatcher: TestClient) -> None:
    truck_id = create_truck(dispatcher)
    driver = create_driver(dispatcher, phone="555-0101", current_truck_id=truck_id)

    response = dispatcher.patch(
        f"/api/drivers/{driver['id']}",
        json={"phone": None, "current_truck_id": None, "cdl_number": "X9"},
    )
    assert response.status_code == 200
    updated = response.json()
    assert updated["phone"] is None
    assert updated["current_truck"] is None
    assert updated["cdl_number"] == "X9"
    assert updated["full_name"] == "Alex Driver"

    assert dispatcher.patch(f"/api/drivers/{driver['id']}", json={}).json() == updated
    response = dispatcher.patch(f"/api/drivers/{driver['id']}", json={"full_name": None})
    assert response.status_code == 422


def test_team_drivers_can_share_a_truck(dispatcher: TestClient) -> None:
    truck_id = create_truck(dispatcher)
    create_driver(dispatcher, "A", current_truck_id=truck_id)
    second = create_driver(dispatcher, "B", current_truck_id=truck_id)
    assert second["current_truck"]["id"] == truck_id


def test_cannot_assign_inactive_or_missing_truck(dispatcher: TestClient) -> None:
    truck_id = create_truck(dispatcher)
    dispatcher.post(f"/api/trucks/{truck_id}/deactivate")
    driver = create_driver(dispatcher)

    for target in (truck_id, 999999):
        response = dispatcher.patch(
            f"/api/drivers/{driver['id']}", json={"current_truck_id": target}
        )
        assert response.status_code == 400
        assert error_code(response) == "truck_not_assignable"
    response = dispatcher.post(
        "/api/drivers", json={"full_name": "B", "current_truck_id": truck_id}
    )
    assert response.status_code == 400


def test_inactive_driver_cannot_get_a_truck(dispatcher: TestClient) -> None:
    truck_id = create_truck(dispatcher)
    driver = create_driver(dispatcher)
    dispatcher.post(f"/api/drivers/{driver['id']}/deactivate")

    response = dispatcher.patch(f"/api/drivers/{driver['id']}", json={"current_truck_id": truck_id})
    assert response.status_code == 400
    assert error_code(response) == "driver_inactive"
    # Other fields can still be corrected.
    response = dispatcher.patch(f"/api/drivers/{driver['id']}", json={"phone": "555-0199"})
    assert response.status_code == 200


def test_list_filters_by_status(dispatcher: TestClient) -> None:
    active = create_driver(dispatcher, "A")
    inactive = create_driver(dispatcher, "B")
    dispatcher.post(f"/api/drivers/{inactive['id']}/deactivate")

    def ids(query: str = "") -> list[int]:
        return [d["id"] for d in dispatcher.get(f"/api/drivers{query}").json()]

    assert ids() == [active["id"]]
    assert ids("?status=inactive") == [inactive["id"]]
    assert ids("?status=all") == [active["id"], inactive["id"]]


# --- Deactivation ----------------------------------------------------------------------


def test_deactivate_clears_truck_and_reactivate(dispatcher: TestClient) -> None:
    truck_id = create_truck(dispatcher)
    driver = create_driver(dispatcher, current_truck_id=truck_id)

    response = dispatcher.post(f"/api/drivers/{driver['id']}/deactivate")
    assert response.status_code == 200
    assert response.json()["is_active"] is False
    assert response.json()["current_truck"] is None

    response = dispatcher.post(f"/api/drivers/{driver['id']}/reactivate")
    assert response.json()["is_active"] is True


def test_deactivate_blocked_by_active_load(dispatcher: TestClient, db: psycopg.Connection) -> None:
    driver = create_driver(dispatcher)
    load_id = insert_load(db, driver_id=driver["id"], status="booked")

    response = dispatcher.post(f"/api/drivers/{driver['id']}/deactivate")
    assert response.status_code == 409
    assert error_code(response) == "driver_has_active_loads"

    db.execute("UPDATE loads SET status = 'cancelled' WHERE id = %s", (load_id,))
    assert dispatcher.post(f"/api/drivers/{driver['id']}/deactivate").status_code == 200


def test_deactivating_driver_disables_driver_only_login(
    make_client: Callable[[], TestClient], dispatcher: TestClient
) -> None:
    driver_client, driver_id = approved_driver(make_client, dispatcher)

    dispatcher.post(f"/api/drivers/{driver_id}/deactivate")
    response = driver_client.get("/api/auth/me")
    assert response.status_code == 403
    assert error_code(response) == "account_inactive"
    # Sessions were revoked, so refreshing does not work either.
    assert driver_client.post("/api/auth/refresh").status_code == 401
    response = login(make_client(), "driver@example.com")
    assert response.status_code == 403
    assert error_code(response) == "account_inactive"

    dispatcher.post(f"/api/drivers/{driver_id}/reactivate")
    assert login(make_client(), "driver@example.com", PASSWORD).status_code == 200


def test_deactivating_own_driver_record_keeps_dispatcher_login(client: TestClient) -> None:
    register_dispatcher(client, account_type="both")
    own = client.get("/api/drivers/me").json()

    assert client.post(f"/api/drivers/{own['id']}/deactivate").status_code == 200
    assert client.get("/api/auth/me").status_code == 200
    assert client.get("/api/drivers/me").json()["is_active"] is False


# --- Driver data scope, authorization, tenant isolation ----------------------------------


def test_driver_reads_own_record_only(
    make_client: Callable[[], TestClient], dispatcher: TestClient
) -> None:
    truck_id = create_truck(dispatcher)
    driver_client, driver_id = approved_driver(make_client, dispatcher)
    dispatcher.patch(f"/api/drivers/{driver_id}", json={"current_truck_id": truck_id})
    other_driver = create_driver(dispatcher, "Someone Else")

    me = driver_client.get("/api/drivers/me")
    assert me.status_code == 200
    assert me.json()["id"] == driver_id
    assert me.json()["current_truck"] == {"id": truck_id, "unit_number": "101"}

    for method, path in (
        ("get", "/api/drivers"),
        ("get", f"/api/drivers/{other_driver['id']}"),
        ("get", f"/api/drivers/{driver_id}"),
        ("patch", f"/api/drivers/{driver_id}"),
        ("post", f"/api/drivers/{driver_id}/deactivate"),
        ("get", "/api/trucks"),
        ("post", "/api/trucks"),
    ):
        kwargs = {"json": {}} if method != "get" else {}
        response = getattr(driver_client, method)(path, **kwargs)
        assert response.status_code == 403, path
        assert error_code(response) == "forbidden"


def test_dispatcher_without_driver_record_has_no_own_record(dispatcher: TestClient) -> None:
    response = dispatcher.get("/api/drivers/me")
    assert response.status_code == 404


def test_other_organization_gets_404(
    make_client: Callable[[], TestClient], dispatcher: TestClient
) -> None:
    driver = create_driver(dispatcher)
    truck_id = create_truck(dispatcher)
    other = make_client()
    register_dispatcher(other, email="other@example.com", usdot_number="2000002")

    assert other.get("/api/drivers").json() == []
    path = f"/api/drivers/{driver['id']}"
    assert other.get(path).status_code == 404
    assert other.patch(path, json={"phone": "1"}).status_code == 404
    assert other.post(f"{path}/deactivate").status_code == 404
    assert other.post(f"{path}/reactivate").status_code == 404

    # Another organization's truck cannot be assigned.
    own = create_driver(other, "Other Driver")
    response = other.patch(f"/api/drivers/{own['id']}", json={"current_truck_id": truck_id})
    assert response.status_code == 400
    assert error_code(response) == "truck_not_assignable"
