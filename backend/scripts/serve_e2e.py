"""Run the API against the test database for the frontend's Playwright tests.

Empties the test database's data tables (keeping roles and schema_migrations),
then serves the app with the "<bucket>-test" storage bucket. Used by
frontend/playwright.config.ts:

    uv run python -m scripts.serve_e2e --port 8001 --origin http://localhost:3001

Refuses to run unless TEST_DATABASE_URL names a database ending in ``_test``.
"""

import argparse
import json
import os
from pathlib import Path

import psycopg
import uvicorn
from dotenv import dotenv_values
from psycopg import sql
from psycopg.conninfo import conninfo_to_dict

REPO_ROOT = Path(__file__).resolve().parents[2]
KEEP_TABLES = ("schema_migrations", "roles")


def test_database_url() -> str:
    url = os.environ.get("TEST_DATABASE_URL") or dotenv_values(REPO_ROOT / ".env").get(
        "TEST_DATABASE_URL"
    )
    if not url:
        raise SystemExit("TEST_DATABASE_URL is not set (see .env.example).")
    if not str(conninfo_to_dict(url).get("dbname", "")).endswith("_test"):
        raise SystemExit("TEST_DATABASE_URL must point to a database whose name ends in '_test'.")
    return url


def reset(url: str) -> None:
    with psycopg.connect(url, autocommit=True) as conn:
        tables = [
            row[0]
            for row in conn.execute(
                "SELECT tablename FROM pg_tables WHERE schemaname = 'public' "
                "AND NOT (tablename = ANY(%s))",
                (list(KEEP_TABLES),),
            )
        ]
        if tables:
            conn.execute(
                sql.SQL("TRUNCATE {} RESTART IDENTITY CASCADE").format(
                    sql.SQL(", ").join(sql.Identifier(t) for t in tables)
                )
            )


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8001)
    parser.add_argument("--origin", default="http://localhost:3001", help="Frontend origin")
    args = parser.parse_args()

    url = test_database_url()
    reset(url)
    # Real environment variables take precedence over .env in the app's settings.
    bucket = os.environ.get("S3_BUCKET") or dotenv_values(REPO_ROOT / ".env").get("S3_BUCKET")
    os.environ.update(
        DATABASE_URL=url,
        S3_BUCKET=f"{bucket}-test",  # Created by storage-init; keeps test files out of dev.
        APP_ENV="test",
        EXTRACTION_PROVIDER="fake",  # Never call OpenAI from browser tests.
        SEARCH_PROVIDER="fake",
        OPENAI_API_KEY="",
        COOKIE_SECURE="false",
        CORS_ORIGINS=json.dumps([args.origin]),
    )
    uvicorn.run("app.main:app", host="127.0.0.1", port=args.port, log_level="warning")


if __name__ == "__main__":
    main()
