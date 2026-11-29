"""PostgreSQL connection pool (Psycopg 3)."""

from collections.abc import AsyncIterator

from fastapi import Request
from psycopg import AsyncConnection
from psycopg.rows import DictRow, dict_row
from psycopg_pool import AsyncConnectionPool

from app.core.config import Settings


def create_pool(settings: Settings) -> AsyncConnectionPool:
    """Create a pool that is opened and closed by the application lifespan."""
    return AsyncConnectionPool(
        conninfo=settings.database_url.get_secret_value(),
        min_size=settings.db_pool_min_size,
        max_size=settings.db_pool_max_size,
        kwargs={"row_factory": dict_row},
        open=False,
    )


async def get_conn(request: Request) -> AsyncIterator[AsyncConnection[DictRow]]:
    """Yield one connection per request.

    The pool's context manager commits when the request handler finishes without an
    exception and rolls back otherwise, so each request is one transaction.
    """
    pool: AsyncConnectionPool = request.app.state.db_pool
    async with pool.connection() as conn:
        yield conn
