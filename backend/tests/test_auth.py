from collections.abc import Callable

import psycopg
from fastapi.testclient import TestClient

from tests.conftest import PASSWORD, login, register_dispatcher, register_driver


def error_code(response) -> str:
    return response.json()["error"]["code"]


def join_code_of(client: TestClient) -> str:
    return client.get("/api/organization/join-code").json()["join_code"]


# --- Registration -----------------------------------------------------------------


def test_register_dispatcher_creates_organization_and_logs_in(client: TestClient) -> None:
    response = register_dispatcher(client)
    assert response.status_code == 201
    body = response.json()
    assert body["status"] == "active"
    assert body["user"]["roles"] == ["dispatcher"]
    assert body["user"]["organization"]["name"] == "Dana Freight"
    assert set(body["user"]["permissions"]) == {
        "documents.manage",
        "documents.upload",
        "documents.view_all",
        "drivers.manage",
        "loads.assign",
        "loads.create",
        "loads.delete",
        "loads.update",
        "loads.view_all",
        "members.manage",
        "organization.manage",
        "trucks.manage",
    }
    assert "access_token" in response.cookies
    assert "refresh_token" in response.cookies
    assert client.get("/api/auth/me").status_code == 200


def test_register_both_creates_own_driver_record(
    client: TestClient, db: psycopg.Connection
) -> None:
    response = register_dispatcher(client, account_type="both")
    assert response.status_code == 201
    user = response.json()["user"]
    assert user["roles"] == ["dispatcher", "driver"]
    driver = db.execute("SELECT user_id, full_name FROM drivers").fetchone()
    assert driver == {"user_id": user["id"], "full_name": "Dana Dispatcher"}


def test_register_driver_is_pending_and_cannot_log_in(
    make_client: Callable[[], TestClient],
) -> None:
    dispatcher = make_client()
    register_dispatcher(dispatcher)
    driver = make_client()

    response = register_driver(driver, join_code_of(dispatcher))
    assert response.status_code == 201
    assert response.json() == {"status": "pending", "user": None}
    assert "access_token" not in response.cookies

    response = login(driver, "driver@example.com")
    assert response.status_code == 403
    assert error_code(response) == "account_pending"


def test_register_driver_accepts_lowercase_code_with_dash(
    make_client: Callable[[], TestClient],
) -> None:
    dispatcher = make_client()
    register_dispatcher(dispatcher)
    code = join_code_of(dispatcher)
    typed = f"{code[:4].lower()}-{code[4:].lower()}"
    assert register_driver(make_client(), typed).status_code == 201


def test_register_driver_with_invalid_join_code(client: TestClient) -> None:
    response = register_driver(client, "ZZZZZZZZ")
    assert response.status_code == 400
    assert error_code(response) == "invalid_join_code"


def test_register_duplicate_email_and_usdot(make_client: Callable[[], TestClient]) -> None:
    register_dispatcher(make_client())

    response = register_dispatcher(make_client(), email="Dispatcher@Example.com", usdot_number="2")
    assert response.status_code == 409
    assert error_code(response) == "email_taken"

    response = register_dispatcher(make_client(), email="other@example.com")
    assert response.status_code == 409
    assert error_code(response) == "usdot_taken"


def test_register_validates_account_type_fields(client: TestClient) -> None:
    response = client.post(
        "/api/auth/register",
        json={
            "email": "driver@example.com",
            "password": PASSWORD,
            "full_name": "Drew Driver",
            "account_type": "driver",
        },
    )
    assert response.status_code == 422
    assert error_code(response) == "validation_error"


def test_register_rejects_short_password(client: TestClient) -> None:
    response = client.post(
        "/api/auth/register",
        json={
            "email": "dispatcher@example.com",
            "password": "short",
            "full_name": "Dana",
            "account_type": "dispatcher",
            "organization": {"name": "Dana Freight", "usdot_number": "1000001"},
        },
    )
    assert response.status_code == 422


# --- Login and current user ------------------------------------------------------


def test_login_wrong_password_and_unknown_email_look_the_same(
    make_client: Callable[[], TestClient],
) -> None:
    register_dispatcher(make_client())
    wrong_password = login(make_client(), "dispatcher@example.com", "not-the-password")
    unknown_email = login(make_client(), "nobody@example.com")
    assert wrong_password.status_code == unknown_email.status_code == 401
    assert wrong_password.json() == unknown_email.json()


def test_login_sets_cookies_and_me_works(make_client: Callable[[], TestClient]) -> None:
    register_dispatcher(make_client())
    client = make_client()
    response = login(client, "dispatcher@example.com")
    assert response.status_code == 200
    assert response.json()["email"] == "dispatcher@example.com"
    assert client.get("/api/auth/me").json()["roles"] == ["dispatcher"]


def test_me_requires_authentication(client: TestClient) -> None:
    response = client.get("/api/auth/me")
    assert response.status_code == 401
    assert error_code(response) == "not_authenticated"


def test_deactivated_user_is_rejected_immediately(
    client: TestClient, db: psycopg.Connection
) -> None:
    register_dispatcher(client)
    db.execute("UPDATE users SET is_active = false")
    response = client.get("/api/auth/me")  # Access token is still valid.
    assert response.status_code == 403
    assert error_code(response) == "account_inactive"


# --- Refresh and logout ----------------------------------------------------------


def client_with_refresh_token(
    make_client: Callable[[], TestClient], refresh_token: str
) -> TestClient:
    client = make_client()
    client.cookies.set("refresh_token", refresh_token, path="/api/auth")
    return client


def test_refresh_rotates_token(make_client: Callable[[], TestClient]) -> None:
    client = make_client()
    first = register_dispatcher(client).cookies["refresh_token"]

    response = client.post("/api/auth/refresh")
    assert response.status_code == 204
    second = response.cookies["refresh_token"]
    assert second != first
    assert client.get("/api/auth/me").status_code == 200


def test_reusing_rotated_refresh_token_revokes_all_sessions(
    make_client: Callable[[], TestClient],
) -> None:
    client = make_client()
    stolen = register_dispatcher(client).cookies["refresh_token"]
    current = client.post("/api/auth/refresh").cookies["refresh_token"]

    response = client_with_refresh_token(make_client, stolen).post("/api/auth/refresh")
    assert response.status_code == 401
    assert error_code(response) == "session_revoked"

    # The legitimate (newer) token was revoked too.
    response = client_with_refresh_token(make_client, current).post("/api/auth/refresh")
    assert response.status_code == 401


def test_refresh_without_cookie(client: TestClient) -> None:
    assert client.post("/api/auth/refresh").status_code == 401


def test_logout_revokes_refresh_token(make_client: Callable[[], TestClient]) -> None:
    client = make_client()
    token = register_dispatcher(client).cookies["refresh_token"]
    assert client.post("/api/auth/logout").status_code == 204
    assert client.get("/api/auth/me").status_code == 401  # Cookies cleared.
    response = client_with_refresh_token(make_client, token).post("/api/auth/refresh")
    assert response.status_code == 401


def test_logout_all_revokes_every_session(make_client: Callable[[], TestClient]) -> None:
    laptop = make_client()
    register_dispatcher(laptop)
    phone = make_client()
    login(phone, "dispatcher@example.com")

    assert laptop.post("/api/auth/logout-all").status_code == 204
    assert phone.post("/api/auth/refresh").status_code == 401


# --- Own account -------------------------------------------------------------------


def test_update_own_name(client: TestClient) -> None:
    register_dispatcher(client)
    response = client.patch("/api/auth/me", json={"full_name": "  Dana D. Dispatcher "})
    assert response.status_code == 200
    assert response.json()["full_name"] == "Dana D. Dispatcher"
    assert client.get("/api/auth/me").json()["full_name"] == "Dana D. Dispatcher"


def test_update_own_name_validates(client: TestClient) -> None:
    register_dispatcher(client)
    assert client.patch("/api/auth/me", json={"full_name": "   "}).status_code == 422
    assert client.patch("/api/auth/me", json={"email": "x@example.com"}).status_code == 422


def test_change_password_keeps_this_session_and_signs_out_others(
    make_client: Callable[[], TestClient],
) -> None:
    laptop = make_client()
    register_dispatcher(laptop)
    phone = make_client()
    login(phone, "dispatcher@example.com")

    response = laptop.post(
        "/api/auth/password",
        json={"current_password": PASSWORD, "new_password": "a-brand-new-passphrase"},
    )
    assert response.status_code == 204
    # This device got a fresh session; the other one can no longer refresh.
    assert laptop.post("/api/auth/refresh").status_code == 204
    assert phone.post("/api/auth/refresh").status_code == 401
    assert login(make_client(), "dispatcher@example.com").status_code == 401
    assert (
        login(make_client(), "dispatcher@example.com", "a-brand-new-passphrase").status_code == 200
    )


def test_change_password_rejects_wrong_current_password(client: TestClient) -> None:
    register_dispatcher(client)
    response = client.post(
        "/api/auth/password",
        json={"current_password": "not-the-password", "new_password": "a-brand-new-passphrase"},
    )
    # 400, so the frontend doesn't treat it as an expired session.
    assert response.status_code == 400
    assert error_code(response) == "invalid_current_password"
    assert client.post("/api/auth/refresh").status_code == 204


def test_change_password_rejects_short_new_password(client: TestClient) -> None:
    register_dispatcher(client)
    response = client.post(
        "/api/auth/password", json={"current_password": PASSWORD, "new_password": "short"}
    )
    assert response.status_code == 422


def test_own_account_endpoints_require_authentication(client: TestClient) -> None:
    assert client.patch("/api/auth/me", json={"full_name": "X"}).status_code == 401
    response = client.post(
        "/api/auth/password",
        json={"current_password": PASSWORD, "new_password": "a-brand-new-passphrase"},
    )
    assert response.status_code == 401


# --- CSRF ---------------------------------------------------------------------------


def test_disallowed_origin_is_rejected(client: TestClient) -> None:
    register_dispatcher(client)
    response = client.post("/api/auth/logout-all", headers={"Origin": "https://evil.example.com"})
    assert response.status_code == 403
    assert error_code(response) == "csrf_origin_rejected"


def test_allowed_origin_is_accepted(client: TestClient) -> None:
    register_dispatcher(client)
    response = client.post("/api/auth/refresh", headers={"Origin": "http://localhost:3000"})
    assert response.status_code == 204


def test_register_swagger_examples_are_valid() -> None:
    from app.api.routes.auth import REGISTER_EXAMPLES
    from app.schemas.auth import RegisterRequest

    for example in REGISTER_EXAMPLES.values():
        RegisterRequest(**example["value"])
