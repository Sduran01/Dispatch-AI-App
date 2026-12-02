# Dispatch AI

## Project Status

The feature roadmap (MVP and later) is in [`docs/roadmap.md`](docs/roadmap.md).

**Done**

- Database schema for the MVP: dbmate migrations, with constraints and tenant-consistent foreign keys. See `docs/database-design.md`.
- Backend scaffold: FastAPI, Psycopg connection pool, settings, health checks, and pytest against a dedicated test database.
- Local document storage: RustFS (S3-compatible) in Docker Compose. It replaced MinIO, whose Docker images are no longer published. Amazon S3 is used when deployed.
- Auth and registration: dispatcher/driver/both registration, join codes, dispatcher approval, and JWT with rotating refresh tokens in httpOnly cookies. See `docs/api-design.md`.
- Trucks and drivers: list, create, update, deactivate, and reactivate, scoped to the organization. Deactivation is blocked by active loads and disables a driver-only login. Drivers can read their own record.
- Loads and stops: create, edit, assign, status flow, and delete, with facility-local appointment times, broker matching by MC/DOT, duplicate and double-booking warnings, and drivers' read-only view of their own loads (no rate, no internal notes). Notes are split by audience: internal notes, driver instructions, and driver notes the assigned driver writes.
- Documents: uploads straight to S3/RustFS with presigned POSTs (PDF, JPEG, PNG up to 25 MB), verification of the stored file, duplicate warnings, linking to loads, drivers, and trucks, driver uploads (BOL, POD, CDL), and soft delete. New load starts from an uploaded rate confirmation (reviewed beside the form) or manual entry, with unfinished uploads to resume. Stops are color-coded by type.
- Rate confirmation extraction: uploaded rate confirmations are read in the background with the OpenAI API (PDF text and page images, so scans work), and the review form opens filled in with missing or uncertain fields highlighted. The broker is optional and linked only by MC/DOT. Accuracy is measured with a local evaluation script.
- Frontend foundation: Next.js app for login, registration, joining with a code or invite link, join requests, the organization's join code, trucks, drivers, and the driver's profile. Playwright end-to-end tests run against the real backend.
- Settings and dark mode: users change their name and password and sign out everywhere; the theme (light, dark, or system) is saved per browser and applied before the page paints.
- Driver document access: drivers see only documents they uploaded and documents a dispatcher shared with them (Share with driver on a load); rate confirmations are always dispatcher-only. The same rule covers lists, downloads, and search.
- Phone, tablet, and desktop layouts: below desktop width the header tabs become a menu, lists (loads, drivers, trucks, join requests) become cards, and the rate confirmation preview collapses to a bar. An end-to-end test checks that no page scrolls sideways on a phone.
- Hybrid search: one search box in the header (Ctrl+K / ⌘K) finds loads, drivers, trucks, and documents as you type, with a full results page at `/search`. Documents are found by title, by the words in them (PostgreSQL full-text search), and by meaning (OpenAI embeddings in pgvector), merged into one ranking. Uploaded documents are indexed in the background: text PDFs are read with pypdf, and scans and photos are transcribed with the OpenAI API. Without an API key, search is keyword-only.

**Next slices, in order** (each slice now ships its backend and its screens together)

1. Read-only application agent (LangGraph), including sending search results to it (FR-6).

Each slice is planned and approved before implementation. API conventions and permissions are recorded in `docs/api-design.md`.

## Local Development Setup

### Prerequisites

- Git
- Docker and Docker Compose
- uv
- [nvm](https://github.com/nvm-sh/nvm) and Node.js 26 LTS (pinned in `.nvmrc`; on WSL, install Node inside WSL, not the Windows installer)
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
- `storage-init`: a one-shot AWS CLI job (`storage/init-buckets.sh`) that creates the `S3_BUCKET` bucket and a `<S3_BUCKET>-test` bucket for the automated tests if they do not exist, and applies `storage/cors.json` so the frontend (ports 3000 and 3001) can upload from the browser. Re-run it after changing that file: `docker compose up storage-init`. When deployed, the S3 bucket needs the same CORS rule for the app's domain.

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

Automatic reading of rate confirmations needs `OPENAI_API_KEY` (and optionally `EXTRACTION_MODEL`, default `gpt-6.1-sol`). Without a key, uploads work and loads are entered manually. Automated tests never call OpenAI; they use a fake reader.

To measure extraction accuracy on real rate confirmations, put them in `backend/evals/data/` (git-ignored) and follow `backend/evals/data/README.md`:

```bash
cd backend
uv run python -m evals.extraction --draft   # writes expected.draft.json to review
uv run python -m evals.extraction           # compares against expected.json
```

Search by meaning and transcription of scanned documents use the same key (`EMBEDDING_MODEL`, default `text-embedding-3-small`; transcription uses `EXTRACTION_MODEL`). Without a key, search is keyword-only. New uploads are indexed in the background; to index documents uploaded before search existed, or left unindexed by a restart, and to add embeddings after setting a key, run (safe to repeat):

```bash
cd backend
uv run python -m scripts.index_documents                 # add --retry-failed to retry failures
```

`CORS_ORIGINS` is required. It lists the browser origins that may call the API with cookies, and the CSRF check rejects `POST`, `PUT`, `PATCH`, and `DELETE` requests from any other origin. The development value in `.env.example` allows the frontend (`http://localhost:3000`) and Swagger UI, which the API serves itself (`http://localhost:8000` and `http://127.0.0.1:8000`). In production, list only the deployed frontend origin. `*` is rejected.

When testing in Swagger UI, use the same host throughout (`localhost` or `127.0.0.1`), because cookies are stored per host. Access tokens last 15 minutes; call `POST /api/auth/refresh` to get a new one.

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

### 7. Run the frontend

In a second terminal, with the backend running on port 8000:

```bash
nvm install        # first time: installs the Node version in .nvmrc
nvm use
cd frontend
npm install
npm run dev
```

- App: <http://localhost:3000>
- Next.js forwards `/api/*` to the backend (`API_ORIGIN`, default `http://127.0.0.1:8000`), so the browser talks to one origin and the auth cookies work without CORS. Deployments route `/api/*` the same way (see `docs/api-design.md`).

Checks and tools:

```bash
npm run lint
npm run typecheck
npm run build
npm run gen:api    # regenerate src/lib/api/schema.d.ts after changing backend models
```

#### End-to-end tests

Playwright runs the real stack on separate ports (API on 8001 against the test database, a production build of the app on 3001), so your dev servers can keep running. The test database must be created and migrated (see step 6). Its data is emptied at the start of each run.

```bash
cd frontend
npx playwright install --with-deps chromium   # first time; installing system libraries asks for sudo
npm run test:e2e
```

### 8. Stop the infrastructure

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