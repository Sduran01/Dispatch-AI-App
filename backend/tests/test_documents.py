import hashlib
from collections.abc import Callable

import httpx
import psycopg
import pytest
from fastapi.testclient import TestClient

from tests.conftest import error_code, login, register_dispatcher, register_driver

PDF = b"%PDF-1.4\n" + b"rate confirmation " * 20
PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 64

STOPS = [
    {"stop_type": "pickup", "address": "1 A St", "city": "Fresno", "state": "CA"},
    {"stop_type": "delivery", "address": "2 B St", "city": "Dallas", "state": "TX"},
]


@pytest.fixture
def dispatcher(client: TestClient) -> TestClient:
    register_dispatcher(client)
    return client


def start(client: TestClient, content: bytes = PDF, mime: str = "application/pdf", **fields):
    return client.post(
        "/api/documents/uploads",
        json={
            "filename": "ratecon.pdf",
            "mime_type": mime,
            "size_bytes": len(content),
            "sha256": hashlib.sha256(content).hexdigest(),
            **fields,
        },
    )


def put_file(upload: dict, content: bytes, mime: str = "application/pdf") -> httpx.Response:
    """Upload to storage with the presigned POST, as the browser does."""
    return httpx.post(upload["url"], data=upload["fields"], files={"file": ("f", content, mime)})


def upload(
    client: TestClient,
    content: bytes = PDF,
    mime: str = "application/pdf",
    doc_type: str = "rate_confirmation",
    links: list[dict] | None = None,
    filename: str = "ratecon.pdf",
    **fields,
):
    """Full upload; returns the finalize response."""
    started = start(client, content, mime, filename=filename)
    assert started.status_code == 200, started.text
    assert put_file(started.json(), content, mime).status_code == 204
    return client.post(
        "/api/documents",
        json={
            "upload_token": started.json()["upload_token"],
            "doc_type": doc_type,
            "links": links or [],
            **fields,
        },
    )


def uploaded(client: TestClient, **kwargs) -> dict:
    response = upload(client, **kwargs)
    assert response.status_code == 201, response.text
    return response.json()


def create_load(client: TestClient, **fields) -> dict:
    response = client.post("/api/loads", json={"load_number": "48213", "stops": STOPS, **fields})
    assert response.status_code == 201, response.text
    return response.json()


def approved_driver(
    make_client: Callable[[], TestClient], dispatcher: TestClient
) -> tuple[TestClient, int]:
    code = dispatcher.get("/api/organization/join-code").json()["join_code"]
    register_driver(make_client(), code)
    (request,) = dispatcher.get("/api/organization/join-requests").json()
    approval = dispatcher.post(f"/api/organization/join-requests/{request['user_id']}/approve")
    driver = make_client()
    assert login(driver, "driver@example.com").status_code == 200
    return driver, approval.json()["driver_id"]


# --- Upload ----------------------------------------------------------------------------


def test_upload_flow(dispatcher: TestClient, db: psycopg.Connection) -> None:
    document = uploaded(dispatcher, title=" Rate con 48213 ")

    assert document["title"] == "Rate con 48213"
    assert document["original_filename"] == "ratecon.pdf"
    assert document["doc_type"] == "rate_confirmation"
    assert document["mime_type"] == "application/pdf"
    assert document["size_bytes"] == len(PDF)
    assert document["sha256"] == hashlib.sha256(PDF).hexdigest()  # Computed by the server.
    assert document["links"] == []
    assert document["can_delete"] is True
    fetched = dispatcher.get(f"/api/documents/{document['id']}").json()
    # Indexing for search (in the background, after the response) touches updated_at.
    assert {**fetched, "updated_at": None} == {**document, "updated_at": None}
    key = db.execute("SELECT storage_key FROM documents").fetchone()["storage_key"]
    assert key.startswith("orgs/1/documents/")


def test_title_defaults_to_filename(dispatcher: TestClient) -> None:
    assert uploaded(dispatcher)["title"] == "ratecon.pdf"


@pytest.mark.parametrize(
    "fields",
    [
        {"mime_type": "text/plain"},
        {"mime_type": "image/heic"},
        {"size_bytes": 25 * 1024 * 1024 + 1},
        {"size_bytes": 0},
        {"sha256": "abc"},
    ],
)
def test_start_rejects_bad_files(dispatcher: TestClient, fields: dict) -> None:
    assert start(dispatcher, **fields).status_code == 422


def test_storage_rejects_a_different_size(dispatcher: TestClient) -> None:
    started = start(dispatcher).json()
    assert put_file(started, PDF + b"extra").status_code == 400


def test_contents_must_match_the_declared_type(dispatcher: TestClient) -> None:
    started = start(dispatcher, PNG, "application/pdf").json()
    assert put_file(started, PNG).status_code == 204  # Storage only checks the size.

    response = dispatcher.post(
        "/api/documents", json={"upload_token": started["upload_token"], "doc_type": "other"}
    )
    assert response.status_code == 400
    assert error_code(response) == "upload_invalid"
    # The rejected file was removed, so a retry finds nothing.
    retry = dispatcher.post(
        "/api/documents", json={"upload_token": started["upload_token"], "doc_type": "other"}
    )
    assert error_code(retry) == "upload_not_found"


def test_png_and_jpeg_are_accepted(dispatcher: TestClient) -> None:
    assert uploaded(dispatcher, content=PNG, mime="image/png", doc_type="pod")["mime_type"] == (
        "image/png"
    )
    jpeg = b"\xff\xd8\xff\xe0" + b"\x00" * 32
    assert uploaded(dispatcher, content=jpeg, mime="image/jpeg", doc_type="bol")["size_bytes"] == 36


def test_finalize_requires_the_uploaded_file(dispatcher: TestClient) -> None:
    started = start(dispatcher).json()
    response = dispatcher.post(
        "/api/documents", json={"upload_token": started["upload_token"], "doc_type": "other"}
    )
    assert response.status_code == 400
    assert error_code(response) == "upload_not_found"


def test_upload_token_is_single_use_and_bound_to_the_user(
    make_client: Callable[[], TestClient], dispatcher: TestClient
) -> None:
    started = start(dispatcher).json()
    put_file(started, PDF)
    body = {"upload_token": started["upload_token"], "doc_type": "other"}

    other = make_client()
    register_dispatcher(other, email="other@example.com", usdot_number="2000002")
    assert error_code(other.post("/api/documents", json=body)) == "upload_invalid"

    assert dispatcher.post("/api/documents", json=body).status_code == 201
    response = dispatcher.post("/api/documents", json=body)
    assert response.status_code == 409
    assert error_code(response) == "upload_already_saved"

    tampered = {**body, "upload_token": body["upload_token"][:-2] + "xx"}
    assert error_code(dispatcher.post("/api/documents", json=tampered)) == "upload_invalid"


def test_duplicates_are_reported_with_their_links(dispatcher: TestClient) -> None:
    load = create_load(dispatcher)
    uploaded(dispatcher, links=[{"load_id": load["id"]}])

    duplicates = start(dispatcher).json()["duplicates"]
    assert len(duplicates) == 1
    assert duplicates[0]["links"] == ["Load 48213"]
    assert start(dispatcher, PNG, "image/png").json()["duplicates"] == []
    # Uploading anyway is allowed.
    assert upload(dispatcher).status_code == 201


def test_file_redirects_to_storage(dispatcher: TestClient) -> None:
    document = uploaded(dispatcher)
    response = dispatcher.get(f"/api/documents/{document['id']}/file", follow_redirects=False)
    assert response.status_code == 307
    assert response.headers["cache-control"] == "no-store"
    stored = httpx.get(response.headers["location"])
    assert stored.content == PDF
    assert stored.headers["content-type"] == "application/pdf"
    assert stored.headers["content-disposition"].startswith("inline")


# --- Links -----------------------------------------------------------------------------


def test_links_add_list_and_remove(dispatcher: TestClient) -> None:
    load = create_load(dispatcher)
    truck = dispatcher.post("/api/trucks", json={"unit_number": "7"}).json()
    driver = dispatcher.post("/api/drivers", json={"full_name": "Alex Driver"}).json()
    document = uploaded(dispatcher, links=[{"load_id": load["id"]}, {"load_id": load["id"]}])
    assert [link["label"] for link in document["links"]] == ["Load 48213"]  # De-duplicated.

    path = f"/api/documents/{document['id']}/links"
    dispatcher.post(path, json={"truck_id": truck["id"]})
    linked = dispatcher.post(path, json={"driver_id": driver["id"]}).json()
    assert [link["label"] for link in linked["links"]] == ["Load 48213", "Unit 7", "Alex Driver"]

    response = dispatcher.post(path, json={"truck_id": truck["id"]})
    assert response.status_code == 409
    assert error_code(response) == "link_exists"
    assert dispatcher.post(path, json={"truck_id": 1, "load_id": 1}).status_code == 422
    assert dispatcher.post(path, json={}).status_code == 422

    def ids(query: str) -> list[int]:
        return [d["id"] for d in dispatcher.get(f"/api/documents?{query}").json()["items"]]

    assert ids(f"truck_id={truck['id']}") == [document["id"]]
    assert ids(f"driver_id={driver['id']}") == [document["id"]]
    assert ids(f"load_id={load['id']}") == [document["id"]]

    truck_link = next(link for link in linked["links"] if link["truck_id"])
    removed = dispatcher.delete(f"{path}/{truck_link['id']}")
    assert removed.status_code == 200
    assert ids(f"truck_id={truck['id']}") == []
    assert dispatcher.delete(f"{path}/{truck_link['id']}").status_code == 404


def test_unlinked_and_type_filters(dispatcher: TestClient) -> None:
    load = create_load(dispatcher)
    loose = uploaded(dispatcher)
    uploaded(dispatcher, doc_type="bol", links=[{"load_id": load["id"]}])

    page = dispatcher.get("/api/documents?unlinked=true&doc_type=rate_confirmation").json()
    assert [d["id"] for d in page["items"]] == [loose["id"]]
    assert dispatcher.get("/api/documents").json()["total"] == 2


def test_rename_and_change_type(dispatcher: TestClient) -> None:
    document = uploaded(dispatcher)
    path = f"/api/documents/{document['id']}"
    updated = dispatcher.patch(path, json={"title": "W-9 2026", "doc_type": "w9"}).json()
    assert (updated["title"], updated["doc_type"]) == ("W-9 2026", "w9")
    assert dispatcher.patch(path, json={"title": None}).status_code == 422
    assert dispatcher.patch(path, json={"doc_type": "selfie"}).status_code == 422


def test_load_create_links_documents(dispatcher: TestClient, db: psycopg.Connection) -> None:
    document = uploaded(dispatcher)
    load = create_load(dispatcher, document_ids=[document["id"]])
    linked = dispatcher.get(f"/api/documents/{document['id']}").json()
    assert [link["load_id"] for link in linked["links"]] == [load["id"]]

    response = dispatcher.post(
        "/api/loads", json={"load_number": "X", "stops": STOPS, "document_ids": [999]}
    )
    assert response.status_code == 400
    assert error_code(response) == "document_not_found"
    # The whole request rolled back: no load was created.
    assert db.execute("SELECT count(*) AS n FROM loads").fetchone()["n"] == 1


# --- Delete ----------------------------------------------------------------------------


def test_soft_delete_hides_the_document(dispatcher: TestClient, db: psycopg.Connection) -> None:
    document = uploaded(dispatcher)
    path = f"/api/documents/{document['id']}"
    assert dispatcher.delete(path).status_code == 204

    assert dispatcher.get(path).status_code == 404
    assert dispatcher.get(f"{path}/file", follow_redirects=False).status_code == 404
    assert dispatcher.get("/api/documents").json()["total"] == 0
    assert start(dispatcher).json()["duplicates"] == []
    row = db.execute("SELECT deleted_at FROM documents WHERE id = %s", (document["id"],))
    assert row.fetchone()["deleted_at"] is not None  # Kept, not removed.
    response = dispatcher.post(
        "/api/loads", json={"load_number": "X", "stops": STOPS, "document_ids": [document["id"]]}
    )
    assert error_code(response) == "document_not_found"


# --- Driver data scope and tenant isolation --------------------------------------------


def test_driver_scope(make_client: Callable[[], TestClient], dispatcher: TestClient) -> None:
    driver, driver_id = approved_driver(make_client, dispatcher)
    truck = dispatcher.post("/api/trucks", json={"unit_number": "7"}).json()
    mine = create_load(dispatcher, driver_id=driver_id, truck_id=truck["id"])
    other = create_load(dispatcher, load_number="OTHER")
    me = {"driver_id": driver_id}

    # Shared: the dispatcher linked it to the driver's record (as well as to loads).
    shared = uploaded(
        dispatcher,
        doc_type="bol",
        links=[{"load_id": mine["id"]}, {"load_id": other["id"]}, me],
    )
    # Not shared: on the driver's load, or on their truck, but not linked to them.
    on_my_load = uploaded(dispatcher, doc_type="bol", links=[{"load_id": mine["id"]}])
    on_my_truck = uploaded(dispatcher, doc_type="registration", links=[{"truck_id": truck["id"]}])
    org_level = uploaded(dispatcher, doc_type="w9")
    # Rate confirmations stay dispatcher-only even when linked to the driver.
    rate_con = uploaded(dispatcher, links=[{"load_id": mine["id"]}, me])

    # The driver's own uploads, of any type, to their load and record.
    pod = uploaded(
        driver, doc_type="pod", content=PNG, mime="image/png", links=[{"load_id": mine["id"]}]
    )
    cdl = uploaded(driver, doc_type="cdl", links=[me])
    receipt = uploaded(driver, doc_type="other")

    visible = {d["id"] for d in driver.get("/api/documents").json()["items"]}
    assert visible == {shared["id"], pod["id"], cdl["id"], receipt["id"]}
    on_load = driver.get("/api/documents", params={"load_id": mine["id"]}).json()["items"]
    assert {d["id"] for d in on_load} == {shared["id"], pod["id"]}
    for hidden in (on_my_load, on_my_truck, org_level, rate_con):
        assert driver.get(f"/api/documents/{hidden['id']}").status_code == 404
        assert (
            driver.get(f"/api/documents/{hidden['id']}/file", follow_redirects=False).status_code
            == 404
        )
    # Links to other loads are not revealed.
    labels = [
        link["label"] for link in driver.get(f"/api/documents/{shared['id']}").json()["links"]
    ]
    assert labels == ["Load 48213", "Drew Driver"]

    # Drivers can't upload rate confirmations.
    response = upload(driver, links=[{"load_id": mine["id"]}])
    assert response.status_code == 403

    # Drivers can't attach to other loads, other drivers, or trucks.
    for target in (
        {"load_id": other["id"]},
        {"truck_id": truck["id"]},
        {"driver_id": driver_id + 100},
    ):
        response = upload(driver, doc_type="bol", links=[target])
        assert response.status_code == 400, target
        assert error_code(response) == "link_not_allowed"

    # Drivers delete only their own uploads and can't manage documents.
    assert driver.get(f"/api/documents/{shared['id']}").json()["can_delete"] is False
    assert driver.delete(f"/api/documents/{shared['id']}").status_code == 403
    assert driver.patch(f"/api/documents/{pod['id']}", json={"title": "x"}).status_code == 403
    assert (
        driver.post(f"/api/documents/{pod['id']}/links", json={"load_id": mine["id"]}).status_code
        == 403
    )

    # Drivers detach their own uploads from their loads, like dispatchers; not others'.
    my_link = driver.get(f"/api/documents/{pod['id']}").json()["links"][0]
    detached = driver.delete(f"/api/documents/{pod['id']}/links/{my_link['id']}")
    assert detached.status_code == 200
    assert detached.json()["links"] == []
    their_link = driver.get(f"/api/documents/{shared['id']}").json()["links"][0]
    response = driver.delete(f"/api/documents/{shared['id']}/links/{their_link['id']}")
    assert response.status_code == 403
    # A link they can't see (the dispatcher's document on another load) is not found.
    hidden_link = next(
        link
        for link in dispatcher.get(f"/api/documents/{shared['id']}").json()["links"]
        if link["load_id"] == other["id"]
    )
    response = driver.delete(f"/api/documents/{cdl['id']}/links/{hidden_link['id']}")
    assert response.status_code == 404
    assert driver.delete(f"/api/documents/{pod['id']}").status_code == 204
    # Their own upload stays visible after it is detached from the load.
    assert driver.get(f"/api/documents/{receipt['id']}").status_code == 200

    # The dispatcher sees everything, including the driver's uploads (pod was deleted).
    assert dispatcher.get("/api/documents").json()["total"] == 7


def test_sharing_with_a_driver_can_be_undone(
    make_client: Callable[[], TestClient], dispatcher: TestClient
) -> None:
    driver, driver_id = approved_driver(make_client, dispatcher)
    load = create_load(dispatcher, driver_id=driver_id)
    document = uploaded(dispatcher, doc_type="other", links=[{"load_id": load["id"]}])
    assert driver.get(f"/api/documents/{document['id']}").status_code == 404

    shared = dispatcher.post(
        f"/api/documents/{document['id']}/links", json={"driver_id": driver_id}
    ).json()
    assert driver.get(f"/api/documents/{document['id']}").status_code == 200

    link = next(link for link in shared["links"] if link["driver_id"] == driver_id)
    dispatcher.delete(f"/api/documents/{document['id']}/links/{link['id']}")
    assert driver.get(f"/api/documents/{document['id']}").status_code == 404


def test_other_organization_cannot_see_or_use_documents(
    make_client: Callable[[], TestClient], dispatcher: TestClient
) -> None:
    document = uploaded(dispatcher)
    load = create_load(dispatcher)
    other = make_client()
    register_dispatcher(other, email="other@example.com", usdot_number="2000002")

    assert other.get("/api/documents").json() == {"items": [], "total": 0}
    path = f"/api/documents/{document['id']}"
    assert other.get(path).status_code == 404
    assert other.get(f"{path}/file", follow_redirects=False).status_code == 404
    assert other.patch(path, json={"title": "x"}).status_code == 404
    assert other.post(f"{path}/links", json={"load_id": load["id"]}).status_code == 404
    assert other.delete(path).status_code == 404
    # Same file in another organization is not reported as a duplicate.
    assert start(other).json()["duplicates"] == []
    # Another organization's load can't be a link target.
    response = upload(other, links=[{"load_id": load["id"]}])
    assert error_code(response) == "link_not_allowed"


def test_requires_authentication(client: TestClient) -> None:
    assert client.get("/api/documents").status_code == 401
    assert start(client).status_code == 401


def test_attached_to_filter(dispatcher: TestClient) -> None:
    load = create_load(dispatcher)
    truck = dispatcher.post("/api/trucks", json={"unit_number": "7"}).json()
    driver = dispatcher.post("/api/drivers", json={"full_name": "Alex Driver"}).json()
    on_load = uploaded(dispatcher, doc_type="bol", links=[{"load_id": load["id"]}])
    on_truck = uploaded(dispatcher, doc_type="registration", links=[{"truck_id": truck["id"]}])
    on_driver = uploaded(dispatcher, doc_type="cdl", links=[{"driver_id": driver["id"]}])
    loose = uploaded(dispatcher, doc_type="w9")

    def ids(kind: str) -> set[int]:
        page = dispatcher.get(f"/api/documents?attached_to={kind}").json()
        return {d["id"] for d in page["items"]}

    assert ids("load") == {on_load["id"]}
    assert ids("truck") == {on_truck["id"]}
    assert ids("driver") == {on_driver["id"]}
    assert ids("none") == {loose["id"]}
    assert dispatcher.get("/api/documents?attached_to=boat").status_code == 422
