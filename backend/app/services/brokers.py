"""Broker matching (requirements §6, Brokers).

Brokers are global and matched by MC or DOT number. A load (and, later, rate
confirmation extraction) finds the broker with those numbers or creates one; it
never edits a broker that already exists.
"""

from psycopg import AsyncConnection
from psycopg.errors import UniqueViolation

from app.core.errors import BadRequestError, ConflictError
from app.repositories import brokers
from app.schemas.loads import BrokerIn


async def _match(conn: AsyncConnection, data: BrokerIn) -> int | None:
    by_mc = (
        await brokers.find_by_identifier(conn, "mc_number", data.mc_number)
        if data.mc_number
        else None
    )
    by_dot = (
        await brokers.find_by_identifier(conn, "dot_number", data.dot_number)
        if data.dot_number
        else None
    )
    if by_mc is not None and by_dot is not None and by_mc != by_dot:
        raise ConflictError(
            "The MC and DOT numbers belong to two different brokers. Check both numbers.",
            code="broker_identifier_conflict",
        )
    return by_mc if by_mc is not None else by_dot


async def find_or_create(conn: AsyncConnection, data: BrokerIn) -> int:
    broker_id = await _match(conn, data)
    if broker_id is not None:
        return broker_id
    if data.name is None:
        raise BadRequestError(
            "This MC/DOT number isn't a known broker yet. Enter the broker's name to add it.",
            code="broker_name_required",
        )
    try:
        # Savepoint: a concurrent request may create the same broker first.
        async with conn.transaction():
            return await brokers.create(
                conn, name=data.name, mc_number=data.mc_number, dot_number=data.dot_number
            )
    except UniqueViolation:
        broker_id = await _match(conn, data)
        if broker_id is None:
            raise
        return broker_id
