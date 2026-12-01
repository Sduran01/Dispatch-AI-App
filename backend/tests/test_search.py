from collections.abc import Callable

import psycopg
import pytest
from fastapi.testclient import TestClient

from app.search.providers import FakeTranscriber, SearchAI
from app.search.text import CHUNK_CHARS, chunk_pages, looks_scanned, pdf_pages
from tests.conftest import register_dispatcher
from tests.test_documents import PNG, approved_driver, create_load, uploaded


def text_pdf(*pages: str) -> bytes:
    """A minimal PDF with a real text layer, one page per argument (lines split on \\n)."""

    def escape(line: str) -> str:
        return line.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")

    objects = [
        "<< /Type /Catalog /Pages 2 0 R >>",
        "",  # Pages, filled in below.
        "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ]
    kids = []
    for text in pages:
        shown = " ".join(f"({escape(line)}) Tj T*" for line in text.split("\n"))
        stream = f"BT /F1 10 Tf 40 760 Td 12 TL {shown} ET"
        objects.append(f"<< /Length {len(stream)} >>\nstream\n{stream}\nendstream")
        objects.append(
            "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] "
            f"/Resources << /Font << /F1 3 0 R >> >> /Contents {len(objects)} 0 R >>"
        )
        kids.append(f"{len(objects)} 0 R")
    objects[1] = f"<< /Type /Pages /Kids [{' '.join(kids)}] /Count {len(pages)} >>"
    out = b"%PDF-1.4\n"
    offsets = []
    for number, body in enumerate(objects, start=1):
        offsets.append(len(out))
        out += f"{number} 0 obj\n{body}\nendobj\n".encode()
    xref = len(out)
    out += f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n".encode()
    out += "".join(f"{offset:010d} 00000 n \n" for offset in offsets).encode()
    out += (
        f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n"
    ).encode()
    return out


BOL = text_pdf(
    "Bill of Lading\nShipper: Fresno Farms, 100 Main St, Fresno CA\n"
    "Commodity: frozen strawberries, 22 pallets\nSeal number 7781",
    "Consignee: Dallas Cold Storage\nDeliver by appointment only\n"
    "Driver must call the receiver one hour before arrival",
)


@pytest.fixture
def dispatcher(client: TestClient) -> TestClient:
    register_dispatcher(client)
    return client


def search(client: TestClient, q: str, **params) -> dict:
    response = client.get("/api/search", params={"q": q, **params})
    assert response.status_code == 200, response.text
    return response.json()


def ids(group: dict) -> list[int]:
    return [item["id"] for item in group["items"]]


# --- Text and chunks ---------------------------------------------------------------------


def test_pdf_text_layer_is_read_per_page() -> None:
    pages = pdf_pages(BOL)
    assert pages is not None and len(pages) == 2
    assert "frozen strawberries" in pages[0]
    assert "Dallas Cold Storage" in pages[1]
    assert not looks_scanned(pages)


def test_scans_and_damaged_pdfs() -> None:
    assert looks_scanned(pdf_pages(text_pdf("", "")) or [])
    assert pdf_pages(b"%PDF-1.4\nnot really a pdf") is None


def test_chunks_overlap_and_never_span_pages() -> None:
    long_page = " ".join(f"word{i}" for i in range(600))  # About 4,400 characters.
    chunks = chunk_pages([long_page, "short second page"])

    first_page = [text for page, text in chunks if page == 1]
    assert len(first_page) >= 4
    assert all(len(text) <= CHUNK_CHARS for text in first_page)
    # Consecutive passages share words, and none is cut mid-word.
    assert set(first_page[0].split()[-5:]) & set(first_page[1].split())
    assert all(text.split()[0].startswith("word") for text in first_page)
    assert chunks[-1] == (2, "short second page")
    assert chunk_pages(["", "  "]) == []


# --- Indexing ----------------------------------------------------------------------------


def test_upload_is_indexed_with_embeddings(dispatcher: TestClient, db: psycopg.Connection) -> None:
    document = uploaded(dispatcher, content=BOL, doc_type="bol", filename="bol.pdf")

    row = db.execute(
        "SELECT index_status, page_count, extracted_text FROM documents WHERE id = %s",
        (document["id"],),
    ).fetchone()
    assert row["index_status"] == "indexed"
    assert row["page_count"] == 2
    assert "Seal number 7781" in row["extracted_text"]
    chunks = db.execute(
        "SELECT page_number, embedding IS NOT NULL AS embedded, embedding_model "
        "FROM document_chunks WHERE document_id = %s ORDER BY chunk_index",
        (document["id"],),
    ).fetchall()
    assert [chunk["page_number"] for chunk in chunks] == [1, 2]
    assert all(chunk["embedded"] and chunk["embedding_model"] == "fake" for chunk in chunks)


def test_scans_and_photos_are_transcribed(dispatcher: TestClient) -> None:
    photo = uploaded(dispatcher, content=PNG, mime="image/png", doc_type="pod", filename="p.png")

    (hit,) = search(dispatcher, "Jordan Receiver")["documents"]["items"]
    assert hit["id"] == photo["id"]
    assert hit["page_number"] == 1
    assert FakeTranscriber.TEXT.startswith("Proof of delivery")


def test_without_a_provider_search_is_keyword_only(
    dispatcher: TestClient, db: psycopg.Connection
) -> None:
    dispatcher.app.state.search_ai = SearchAI(None, None)
    document = uploaded(dispatcher, content=BOL, doc_type="bol", filename="bol.pdf")

    assert db.execute("SELECT bool_and(embedding IS NULL) AS none FROM document_chunks").fetchone()[
        "none"
    ]
    result = search(dispatcher, "strawberries")
    assert result["semantic"] is False
    assert ids(result["documents"]) == [document["id"]]
    # Without embeddings, a query only some of whose words appear finds nothing.
    assert search(dispatcher, "strawberries sunflower")["documents"]["items"] == []


def test_failed_indexing_is_recorded(dispatcher: TestClient, db: psycopg.Connection) -> None:
    class Broken:
        async def transcribe(self, content: bytes, mime_type: str, filename: str) -> list[str]:
            raise RuntimeError("model unavailable")

    dispatcher.app.state.search_ai = SearchAI(None, Broken())
    document = uploaded(dispatcher, content=PNG, mime="image/png", doc_type="pod")

    status = db.execute(
        "SELECT index_status FROM documents WHERE id = %s", (document["id"],)
    ).fetchone()["index_status"]
    assert status == "failed"
    # The upload itself succeeded, and the title still finds it.
    assert ids(search(dispatcher, "ratecon")["documents"]) == [document["id"]]


# --- Documents ---------------------------------------------------------------------------


def test_words_in_the_text_are_highlighted(dispatcher: TestClient) -> None:
    document = uploaded(dispatcher, content=BOL, doc_type="bol", title="BOL 7781")

    result = search(dispatcher, "cold storage appointment")
    (hit,) = result["documents"]["items"]
    assert hit["id"] == document["id"]
    assert hit["page_number"] == 2
    assert "text" in hit["matched"]
    highlighted = {part["text"].lower() for part in hit["snippet"] if part["match"]}
    assert {"cold", "storage", "appointment"} <= highlighted
    assert result["semantic"] is True


def test_found_by_meaning_when_not_every_word_appears(dispatcher: TestClient) -> None:
    document = uploaded(dispatcher, content=BOL, doc_type="bol", title="BOL 7781")

    (hit,) = search(dispatcher, "frozen strawberries pallets sunflower")["documents"]["items"]
    assert hit["id"] == document["id"]
    assert hit["matched"] == ["meaning"]
    assert hit["page_number"] == 1
    assert "strawberries" in hit["snippet"][0]["text"]


def test_unrelated_queries_find_nothing(dispatcher: TestClient) -> None:
    uploaded(dispatcher, content=BOL, doc_type="bol")
    assert search(dispatcher, "hazmat placard")["documents"]["items"] == []


def test_words_may_be_split_between_title_and_text(dispatcher: TestClient) -> None:
    document = uploaded(dispatcher, content=BOL, doc_type="bol", title="Morales_load.pdf")

    (hit,) = search(dispatcher, "morales strawberries")["documents"]["items"]
    assert hit["id"] == document["id"]
    assert hit["matched"] == ["text"]
    assert [part["text"] for part in hit["snippet"] if part["match"]] == ["strawberries"]


def test_title_file_name_and_type(dispatcher: TestClient) -> None:
    bol = uploaded(dispatcher, content=BOL, doc_type="bol", title="Fresno pickup paperwork")
    w9 = uploaded(
        dispatcher,
        content=text_pdf("Request for taxpayer identification number and certification"),
        doc_type="w9",
        filename="w9.pdf",
    )

    assert ids(search(dispatcher, "fresno paperwork")["documents"])[0] == bol["id"]
    assert ids(search(dispatcher, "bill of lading")["documents"]) == [bol["id"]]
    (hit,) = search(dispatcher, "w-9")["documents"]["items"]
    assert hit["id"] == w9["id"] and hit["matched"] == ["title"]


def test_found_several_ways_ranks_first(dispatcher: TestClient) -> None:
    by_text = uploaded(
        dispatcher,
        content=text_pdf("Lumper paid at the Dallas warehouse, cash receipt attached"),
        title="Receipt A",
    )
    by_both = uploaded(
        dispatcher,
        content=text_pdf("Lumper fee for unloading at the Dallas warehouse dock"),
        title="Dallas lumper receipt",
    )

    assert ids(search(dispatcher, "dallas lumper")["documents"]) == [by_both["id"], by_text["id"]]


def test_results_show_links(dispatcher: TestClient) -> None:
    load = create_load(dispatcher)
    uploaded(dispatcher, content=BOL, doc_type="bol", links=[{"load_id": load["id"]}])

    (hit,) = search(dispatcher, "strawberries")["documents"]["items"]
    assert [link["label"] for link in hit["links"]] == ["Load 48213"]


def test_deleted_documents_are_not_found(dispatcher: TestClient) -> None:
    document = uploaded(dispatcher, content=BOL, doc_type="bol")
    assert dispatcher.delete(f"/api/documents/{document['id']}").status_code == 204

    assert search(dispatcher, "strawberries")["documents"]["items"] == []


# --- Records -----------------------------------------------------------------------------


def test_loads_by_number_place_broker_and_driver(dispatcher: TestClient) -> None:
    driver = dispatcher.post("/api/drivers", json={"full_name": "Maria Lopez"}).json()
    exact = create_load(dispatcher, load_number="4821", driver_id=driver["id"])
    longer = create_load(dispatcher, load_number="48213")
    other = create_load(
        dispatcher,
        load_number="9001",
        stops=[
            {"stop_type": "pickup", "address": "1 A St", "city": "Reno", "state": "NV"},
            {"stop_type": "delivery", "address": "2 B St", "city": "Boise", "state": "ID"},
        ],
    )

    ends_with = create_load(dispatcher, load_number="L-4821")
    assert ids(search(dispatcher, "4821")["loads"]) == [exact["id"], ends_with["id"], longer["id"]]
    assert ids(search(dispatcher, "boise")["loads"]) == [other["id"]]
    assert ids(search(dispatcher, "maria fresno")["loads"]) == [exact["id"]]
    hit = search(dispatcher, "9001")["loads"]["items"][0]
    assert hit["origin"] == "Reno, NV" and hit["destination"] == "Boise, ID"
    assert "rate" not in hit


def test_drivers_and_trucks(dispatcher: TestClient) -> None:
    truck = dispatcher.post(
        "/api/trucks", json={"unit_number": "77", "equipment_type": "reefer"}
    ).json()
    driver = dispatcher.post(
        "/api/drivers",
        json={"full_name": "Sam Ortiz", "phone": "(559) 555-0142", "current_truck_id": truck["id"]},
    ).json()

    assert ids(search(dispatcher, "ortiz")["drivers"]) == [driver["id"]]
    assert ids(search(dispatcher, "5550142")["drivers"]) == [driver["id"]]
    assert search(dispatcher, "ortiz")["drivers"]["items"][0]["truck_unit_number"] == "77"
    assert ids(search(dispatcher, "reefer")["trucks"]) == [truck["id"]]
    assert search(dispatcher, "sam")["trucks"]["items"][0]["driver_names"] == "Sam Ortiz"


def test_limit_and_has_more(dispatcher: TestClient) -> None:
    for number in range(3):
        create_load(dispatcher, load_number=f"77{number}")

    result = search(dispatcher, "77", limit=2)
    assert len(result["loads"]["items"]) == 2
    assert result["loads"]["has_more"] is True
    assert search(dispatcher, "77", limit=3)["loads"]["has_more"] is False


def test_wildcards_are_literal(dispatcher: TestClient) -> None:
    create_load(dispatcher, load_number="12345")
    assert search(dispatcher, "%")["loads"]["items"] == []
    assert search(dispatcher, "1_3")["loads"]["items"] == []


def test_query_is_required(dispatcher: TestClient) -> None:
    assert dispatcher.get("/api/search", params={"q": ""}).status_code == 422
    assert dispatcher.get("/api/search", params={"q": "x" * 201}).status_code == 422
    assert search(dispatcher, "   ")["loads"]["items"] == []


def test_requires_authentication(client: TestClient) -> None:
    assert client.get("/api/search", params={"q": "x"}).status_code == 401


# --- Scope -------------------------------------------------------------------------------


def test_driver_finds_only_their_own_loads_and_documents(
    make_client: Callable[[], TestClient], dispatcher: TestClient
) -> None:
    driver, driver_id = approved_driver(make_client, dispatcher)
    mine = create_load(dispatcher, load_number="5001", driver_id=driver_id)
    create_load(dispatcher, load_number="5002")
    me = {"driver_id": driver_id}
    shared = uploaded(dispatcher, content=BOL, doc_type="bol", links=[{"load_id": mine["id"]}, me])
    own = uploaded(
        driver,
        content=text_pdf("Lumper receipt for frozen strawberries, paid in cash at the dock"),
        doc_type="lumper_receipt",
    )
    # Not shared with the driver, or dispatcher-only: never found, by any method.
    uploaded(
        dispatcher,
        content=text_pdf("Delivery appointment for frozen strawberries at Dallas Cold Storage"),
        doc_type="bol",
        links=[{"load_id": mine["id"]}],
        title="Strawberries appointment",
    )
    uploaded(
        dispatcher,
        content=text_pdf("Rate confirmation: frozen strawberries, carrier pay 2,450 USD"),
        links=[{"load_id": mine["id"]}, me],
        title="Strawberries rate con",
    )

    assert ids(search(driver, "500")["loads"]) == [mine["id"]]
    expected = {shared["id"], own["id"]}
    for query in ("strawberries", "strawberries frozen sunflower", "2,450 carrier pay"):
        found = set(ids(search(driver, query)["documents"]))
        assert found <= expected, query  # By title, by text, or by meaning.
    assert set(ids(search(driver, "strawberries")["documents"])) == expected
    assert search(dispatcher, "2,450 carrier pay")["documents"]["items"]  # It exists.
    # Drivers and trucks are only searched with the permission to manage them.
    assert search(driver, "drew")["drivers"]["items"] == []
    assert search(driver, "101")["trucks"]["items"] == []


def test_internal_notes_are_never_searched_for_drivers(
    make_client: Callable[[], TestClient], dispatcher: TestClient
) -> None:
    driver, driver_id = approved_driver(make_client, dispatcher)
    load = create_load(
        dispatcher,
        driver_id=driver_id,
        notes="Broker owes detention, push back",
        driver_instructions="Call receiver one hour out",
    )
    driver.patch(f"/api/loads/{load['id']}/driver-notes", json={"driver_notes": "Dock 4"})

    assert ids(search(dispatcher, "detention")["loads"]) == [load["id"]]
    assert search(driver, "detention")["loads"]["items"] == []
    for query in ("receiver hour", "dock 4"):
        assert ids(search(driver, query)["loads"]) == [load["id"]]
        assert ids(search(dispatcher, query)["loads"]) == [load["id"]]


def test_other_organizations_are_never_found(
    make_client: Callable[[], TestClient], dispatcher: TestClient
) -> None:
    create_load(dispatcher, load_number="6001")
    uploaded(dispatcher, content=BOL, doc_type="bol")
    other = make_client()
    register_dispatcher(other, email="other@example.com", usdot_number="2000002")

    result = search(other, "6001")
    assert result["loads"]["items"] == []
    assert search(other, "strawberries")["documents"]["items"] == []
