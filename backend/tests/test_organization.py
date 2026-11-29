from collections.abc import Callable

import psycopg
from fastapi.testclient import TestClient

from tests.conftest import login, register_dispatcher, register_driver


def error_code(response) -> str:
    return response.json()["error"]["code"]


def setup_pending_driver(
    make_client: Callable[[], TestClient],
) -> tuple[TestClient, int]:
    """A dispatcher and one pending driver request. Returns (dispatcher client, user id)."""
    dispatcher = make_client()
    register_dispatcher(dispatcher)
    code = dispatcher.get("/api/organization/join-code").json()["join_code"]
    register_driver(make_client(), code)
    requests = dispatcher.get("/api/organization/join-requests").json()
    assert len(requests) == 1
    return dispatcher, requests[0]["user_id"]


# --- Join code ---------------------------------------------------------------------


def test_join_code_format(client: TestClient) -> None:
    register_dispatcher(client)
    code = client.get("/api/organization/join-code").json()["join_code"]
    assert len(code) == 8
    assert not set(code) & set("O0I1")


def test_regenerate_join_code_invalidates_old_code(
    make_client: Callable[[], TestClient],
) -> None:
    dispatcher = make_client()
    register_dispatcher(dispatcher)
    old = dispatcher.get("/api/organization/join-code").json()["join_code"]

    new = dispatcher.post("/api/organization/join-code/regenerate").json()["join_code"]
    assert new != old
    assert dispatcher.get("/api/organization/join-code").json()["join_code"] == new

    response = register_driver(make_client(), old)
    assert response.status_code == 400
    assert error_code(response) == "invalid_join_code"
    assert register_driver(make_client(), new).status_code == 201


# --- Join requests -------------------------------------------------------------------


def test_list_join_requests(make_client: Callable[[], TestClient]) -> None:
    dispatcher, _ = setup_pending_driver(make_client)
    (request,) = dispatcher.get("/api/organization/join-requests").json()
    assert request["email"] == "driver@example.com"
    assert request["full_name"] == "Drew Driver"
    assert request["phone"] == "555-0100"


def test_approve_creates_driver_record_and_allows_login(
    make_client: Callable[[], TestClient], db: psycopg.Connection
) -> None:
    dispatcher, user_id = setup_pending_driver(make_client)

    response = dispatcher.post(f"/api/organization/join-requests/{user_id}/approve")
    assert response.status_code == 200
    driver_id = response.json()["driver_id"]
    row = db.execute("SELECT user_id, full_name, phone FROM drivers WHERE id = %s", (driver_id,))
    assert row.fetchone() == {"user_id": user_id, "full_name": "Drew Driver", "phone": "555-0100"}

    driver = make_client()
    assert login(driver, "driver@example.com").status_code == 200
    me = driver.get("/api/auth/me").json()
    assert me["roles"] == ["driver"]
    assert me["permissions"] == []
    assert dispatcher.get("/api/organization/join-requests").json() == []


def test_approve_links_existing_driver_record(
    make_client: Callable[[], TestClient], db: psycopg.Connection
) -> None:
    dispatcher, user_id = setup_pending_driver(make_client)
    existing = db.execute(
        "INSERT INTO drivers (organization_id, full_name) "
        "SELECT organization_id, 'Drew D.' FROM users WHERE id = %s RETURNING id",
        (user_id,),
    ).fetchone()["id"]

    response = dispatcher.post(
        f"/api/organization/join-requests/{user_id}/approve", json={"driver_id": existing}
    )
    assert response.status_code == 200
    assert response.json()["driver_id"] == existing
    linked = db.execute("SELECT user_id FROM drivers WHERE id = %s", (existing,)).fetchone()
    assert linked["user_id"] == user_id
    assert db.execute("SELECT count(*) AS n FROM drivers").fetchone()["n"] == 1


def test_approve_rejects_driver_record_already_linked(
    make_client: Callable[[], TestClient], db: psycopg.Connection
) -> None:
    dispatcher = make_client()
    register_dispatcher(dispatcher, account_type="both")  # Own driver record is linked.
    own_driver = db.execute("SELECT id FROM drivers").fetchone()["id"]
    code = dispatcher.get("/api/organization/join-code").json()["join_code"]
    register_driver(make_client(), code)
    (request,) = dispatcher.get("/api/organization/join-requests").json()

    response = dispatcher.post(
        f"/api/organization/join-requests/{request['user_id']}/approve",
        json={"driver_id": own_driver},
    )
    assert response.status_code == 400
    assert error_code(response) == "driver_not_linkable"


def test_reject_deletes_pending_account_and_frees_email(
    make_client: Callable[[], TestClient], db: psycopg.Connection
) -> None:
    dispatcher, user_id = setup_pending_driver(make_client)

    response = dispatcher.post(f"/api/organization/join-requests/{user_id}/reject")
    assert response.status_code == 204
    assert (
        db.execute("SELECT count(*) AS n FROM users WHERE id = %s", (user_id,)).fetchone()["n"] == 0
    )

    code = dispatcher.get("/api/organization/join-code").json()["join_code"]
    assert register_driver(make_client(), code).status_code == 201


def test_cannot_approve_or_reject_active_user(make_client: Callable[[], TestClient]) -> None:
    dispatcher = make_client()
    own_id = register_dispatcher(dispatcher).json()["user"]["id"]
    assert dispatcher.post(f"/api/organization/join-requests/{own_id}/reject").status_code == 404
    assert dispatcher.post(f"/api/organization/join-requests/{own_id}/approve").status_code == 404


# --- Authorization and tenant isolation ------------------------------------------------


def test_other_organization_cannot_see_or_decide_requests(
    make_client: Callable[[], TestClient],
) -> None:
    _, user_id = setup_pending_driver(make_client)
    other = make_client()
    register_dispatcher(other, email="other@example.com", usdot_number="2000002")

    assert other.get("/api/organization/join-requests").json() == []
    for action in ("approve", "reject"):
        response = other.post(f"/api/organization/join-requests/{user_id}/{action}")
        assert response.status_code == 404


def test_driver_cannot_manage_organization(make_client: Callable[[], TestClient]) -> None:
    dispatcher, user_id = setup_pending_driver(make_client)
    dispatcher.post(f"/api/organization/join-requests/{user_id}/approve")
    driver = make_client()
    login(driver, "driver@example.com")

    for method, path in (
        ("get", "/api/organization/join-code"),
        ("post", "/api/organization/join-code/regenerate"),
        ("get", "/api/organization/join-requests"),
    ):
        response = getattr(driver, method)(path)
        assert response.status_code == 403
        assert error_code(response) == "forbidden"


def test_organization_routes_require_authentication(client: TestClient) -> None:
    assert client.get("/api/organization/join-code").status_code == 401
