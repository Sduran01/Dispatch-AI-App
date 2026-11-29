"""Shared test fixtures.

Tests run against the local Docker services (PostgreSQL and RustFS). Start them with
``docker compose up -d`` and apply migrations with ``dbmate migrate`` first.
"""

from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient

from app.main import app


@pytest.fixture
def client() -> Iterator[TestClient]:
    # The context manager runs the application lifespan (pool + S3 client).
    with TestClient(app) as test_client:
        yield test_client
