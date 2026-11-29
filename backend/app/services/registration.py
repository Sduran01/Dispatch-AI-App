"""Account registration (requirements §6, Registration).

- dispatcher / both: create an organization; the user becomes its dispatcher.
  "both" also creates the user's own driver record.
- driver: join an existing organization with its join code as a pending user
  who cannot log in until a dispatcher approves the request.
"""

from dataclasses import dataclass

from fastapi.concurrency import run_in_threadpool
from psycopg import AsyncConnection
from psycopg.errors import UniqueViolation

from app.core import security
from app.core.config import Settings
from app.core.errors import BadRequestError, ConflictError
from app.repositories import drivers, organizations, users
from app.schemas.auth import RegisterRequest
from app.services import auth
from app.services.auth import TokenPair

_JOIN_CODE_ATTEMPTS = 5


@dataclass(frozen=True)
class RegistrationResult:
    user_id: int
    status: str  # "active" or "pending"
    tokens: TokenPair | None  # issued only for active accounts


async def register(
    conn: AsyncConnection, data: RegisterRequest, settings: Settings
) -> RegistrationResult:
    if await users.email_exists(conn, data.email):
        raise ConflictError("An account with this email already exists.", code="email_taken")

    password_hash = await run_in_threadpool(security.hash_password, data.password)

    if data.account_type == "driver":
        return await _register_driver(conn, data, password_hash)
    return await _register_dispatcher(conn, data, password_hash, settings)


async def _register_dispatcher(
    conn: AsyncConnection, data: RegisterRequest, password_hash: str, settings: Settings
) -> RegistrationResult:
    org = data.organization
    if org is None:  # Also enforced by RegisterRequest validation.
        raise BadRequestError("Organization details are required.", code="organization_required")
    if await organizations.usdot_exists(conn, org.usdot_number):
        raise ConflictError(
            "An organization with this USDOT number is already registered.", code="usdot_taken"
        )

    organization_id = await create_with_unique_join_code(
        conn,
        lambda code: organizations.create(
            conn,
            name=org.name,
            usdot_number=org.usdot_number,
            mc_number=org.mc_number,
            join_code=code,
        ),
    )
    user_id = await _create_user(conn, organization_id, data, password_hash, status="active")

    roles = ["dispatcher", "driver"] if data.account_type == "both" else ["dispatcher"]
    await users.add_roles(conn, user_id, roles)
    if data.account_type == "both":
        await drivers.create(
            conn,
            organization_id=organization_id,
            full_name=data.full_name,
            phone=data.phone,
            user_id=user_id,
        )

    tokens = await auth.issue_tokens(conn, user_id, settings)
    return RegistrationResult(user_id=user_id, status="active", tokens=tokens)


async def _register_driver(
    conn: AsyncConnection, data: RegisterRequest, password_hash: str
) -> RegistrationResult:
    if data.join_code is None:  # Also enforced by RegisterRequest validation.
        raise BadRequestError("A join code is required.", code="join_code_required")
    organization_id = await organizations.get_id_by_join_code(
        conn, security.normalize_join_code(data.join_code)
    )
    if organization_id is None:
        raise BadRequestError("The join code is not valid.", code="invalid_join_code")

    user_id = await _create_user(conn, organization_id, data, password_hash, status="pending")
    await users.add_roles(conn, user_id, ["driver"])
    return RegistrationResult(user_id=user_id, status="pending", tokens=None)


async def _create_user(
    conn: AsyncConnection,
    organization_id: int,
    data: RegisterRequest,
    password_hash: str,
    *,
    status: str,
) -> int:
    try:
        # Savepoint, so a concurrent duplicate email maps to 409 instead of 500.
        async with conn.transaction():
            return await users.create(
                conn,
                organization_id=organization_id,
                email=data.email,
                password_hash=password_hash,
                full_name=data.full_name,
                phone=data.phone,
                status=status,
            )
    except UniqueViolation as exc:
        raise ConflictError(
            "An account with this email already exists.", code="email_taken"
        ) from exc


async def create_with_unique_join_code(conn: AsyncConnection, create):
    """Run ``create(join_code)`` with a fresh code, retrying on the (very unlikely)
    event that the generated code is already in use."""
    for _ in range(_JOIN_CODE_ATTEMPTS):
        try:
            async with conn.transaction():
                return await create(security.new_join_code())
        except UniqueViolation as exc:
            if exc.diag.constraint_name != "organizations_join_code_key":
                if exc.diag.constraint_name == "organizations_usdot_number_key":
                    raise ConflictError(
                        "An organization with this USDOT number is already registered.",
                        code="usdot_taken",
                    ) from exc
                raise
    raise RuntimeError("Could not generate a unique join code.")
