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

Wait until PostgreSQL is healthy.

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

### 6. Stop the infrastructure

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