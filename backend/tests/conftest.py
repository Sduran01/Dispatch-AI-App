"""Shared test fixtures.

Tests run against the local Docker services and a dedicated test database
(TEST_DATABASE_URL), which is truncated before each test. Setup:

    docker compose up -d
    dbmate --url "$TEST_DATABASE_URL" --no-dump-schema up
"""

import os
from collections.abc import Callable, Iterator
from pathlib import Path

import psycopg
import pytest
from dotenv import dotenv_values
from psycopg.conninfo import conninfo_to_dict
from psycopg.rows import dict_row

REPO_ROOT = Path(__file__).resolve().parents[2]
_env_file = dotenv_values(REPO_ROOT / ".env")

TEST_DATABASE_URL = os.environ.get("TEST_DATABASE_URL") or _env_file.get("TEST_DATABASE_URL")
_bucket = os.environ.get("S3_BUCKET") or _env_file.get("S3_BUCKET")
TEST_S3_BUCKET = f"{_bucket}-test"  # Created by the storage-init service (compose.yaml).

if not TEST_DATABASE_URL:
    raise RuntimeError("TEST_DATABASE_URL is not set (see .env.example).")
if not str(conninfo_to_dict(TEST_DATABASE_URL).get("dbname", "")).endswith("_test"):
    # Safety: tests truncate tables, so never point them at a non-test database.
    raise RuntimeError("TEST_DATABASE_URL must point to a database whose name ends in '_test'.")

# Configure the app for tests before it is imported. Real environment variables
# take precedence over the .env file in pydantic-settings.
os.environ["DATABASE_URL"] = TEST_DATABASE_URL
os.environ["APP_ENV"] = "test"
os.environ["COOKIE_SECURE"] = "false"  # TestClient talks plain HTTP.
os.environ["CORS_ORIGINS"] = '["http://localhost:3000"]'
# Tests upload real files; keep them out of the development bucket.
os.environ["S3_BUCKET"] = TEST_S3_BUCKET
# Never call OpenAI from tests: deterministic fakes read rate confirmations and
# stand in for embeddings and transcription.
os.environ["EXTRACTION_PROVIDER"] = "fake"
os.environ["SEARCH_PROVIDER"] = "fake"
os.environ["OPENAI_API_KEY"] = ""

from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402

DATA_TABLES = (
    "messages, conversations, document_chunks, document_links, documents, load_stops, loads, "
    "brokers, drivers, trucks, refresh_tokens, user_roles, users, organizations"
)

PASSWORD = "correct-horse-battery"


@pytest.fixture
def db() -> Iterator[psycopg.Connection]:
    """Direct autocommit connection to the test database for setup and assertions."""
    with psycopg.connect(TEST_DATABASE_URL, autocommit=True, row_factory=dict_row) as conn:
        yield conn


@pytest.fixture(autouse=True)
def clean_database(db: psycopg.Connection) -> None:
    # Reference data (roles) and schema_migrations are preserved.
    db.execute(f"TRUNCATE {DATA_TABLES} RESTART IDENTITY CASCADE")  # noqa: S608


@pytest.fixture
def make_client() -> Iterator[Callable[[], TestClient]]:
    """Create independent clients (separate cookie jars), one per simulated browser."""
    clients: list[TestClient] = []

    def factory() -> TestClient:
        client = TestClient(app)
        client.__enter__()  # Run the application lifespan (pool + S3 client).
        clients.append(client)
        return client

    yield factory
    for client in clients:
        client.__exit__(None, None, None)


@pytest.fixture
def client(make_client: Callable[[], TestClient]) -> TestClient:
    return make_client()


def register_dispatcher(
    client: TestClient,
    email: str = "dispatcher@example.com",
    usdot_number: str = "1000001",
    account_type: str = "dispatcher",
):
    return client.post(
        "/api/auth/register",
        json={
            "email": email,
            "password": PASSWORD,
            "full_name": "Dana Dispatcher",
            "account_type": account_type,
            "organization": {"name": "Dana Freight", "usdot_number": usdot_number},
        },
    )


def register_driver(client: TestClient, join_code: str, email: str = "driver@example.com"):
    return client.post(
        "/api/auth/register",
        json={
            "email": email,
            "password": PASSWORD,
            "full_name": "Drew Driver",
            "phone": "555-0100",
            "account_type": "driver",
            "join_code": join_code,
        },
    )


def login(client: TestClient, email: str, password: str = PASSWORD):
    return client.post("/api/auth/login", json={"email": email, "password": password})


def error_code(response) -> str:
    return response.json()["error"]["code"]


def insert_load(
    db: psycopg.Connection,
    *,
    driver_id: int | None = None,
    truck_id: int | None = None,
    status: str = "booked",
) -> int:
    """Insert a load directly (the loads API is not built yet) in the organization of the
    first dispatcher user."""
    return db.execute(
        """
        INSERT INTO loads (organization_id, load_number, status, driver_id, truck_id, created_by)
        SELECT organization_id, 'L-1', %s, %s, %s, id FROM users ORDER BY id LIMIT 1
        RETURNING id
        """,
        (status, driver_id, truck_id),
    ).fetchone()["id"]
