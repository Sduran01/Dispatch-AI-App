# Dispatch AI

## Local Development Setup

### Prerequisites

- Git
- Docker and Docker Compose
- uv
- dbmate
- PostgreSQL client utilities (for schema dumping)
- VS Code (optional)
- pgAdmin (optional)

### 1. Clone the repository

```bash
git clone <repository-url>
cd dispatch-ai-app
```

### 2. Configure environment variables

```bash
cp .env.example .env
```

Update `.env` with your local configuration and credentials.

### 3. Start the infrastructure

```bash
docker compose up -d
docker compose ps
```

This starts:

- `postgres`: PostgreSQL 17 with pgvector.
- `storage`: [RustFS](https://github.com/rustfs/rustfs), an S3-compatible object store used for documents during local development. Deployed environments use Amazon S3; the application code is the same. Its web console is at <http://localhost:9001>, and you sign in with `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` from `.env`.
- `storage-init`: a one-shot AWS CLI job that creates the `S3_BUCKET` bucket if it does not exist, then exits.

Wait until `postgres` and `storage` are healthy and `storage-init` has exited with code 0.

### 4. Apply database migrations

```bash
dbmate migrate
dbmate status
```

This enables pgvector and creates the full application schema (tables, constraints, indexes, and seeded roles). dbmate also regenerates `db/schema.sql`, which is committed to the repository.

### 5. Database connection

- Host: `127.0.0.1`
- Port: `5434`
- Database: Defined in `.env`
- Credentials: Defined in `.env`

### 6. Run the backend

```bash
cd backend
uv sync
uv run uvicorn app.main:app --reload
```

- API: <http://localhost:8000>
- Interactive docs: <http://localhost:8000/docs>
- Readiness check (database and storage): <http://localhost:8000/health/ready>

The backend reads its settings from the repository-root `.env`.

Run tests and lint:

```bash
cd backend
uv run pytest
uv run ruff check .
uv run ruff format .
```

Tests use the local Docker services and a separate test database (`TEST_DATABASE_URL` in `.env`), which is truncated before each test. Your development data is never touched. Create and migrate it once, and again after adding migrations:

```bash
set -a && . ./.env && set +a
docker compose exec postgres createdb -U "$POSTGRES_USER" "${POSTGRES_DB}_test"   # first time only
dbmate --url "$TEST_DATABASE_URL" --no-dump-schema up
```

The test fixtures refuse to run unless the test database name ends in `_test`.

### 7. Stop the infrastructure

```bash
docker compose down
```

Database data persists in the Docker named volume.

## Database Management

Database schema changes are managed through raw SQL migrations using dbmate.

Create a migration:

```bash
dbmate new migration_name
```

Apply pending migrations:

```bash
dbmate migrate
```

Inspect migration status:

```bash
dbmate status
```

All migration files are stored in `db/migrations/`. Avoid manually modifying the database schema outside of migrations.