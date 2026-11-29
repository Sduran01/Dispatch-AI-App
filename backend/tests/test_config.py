import pytest
from pydantic import ValidationError

from app.core.config import Settings

REQUIRED = {
    "DATABASE_URL": "postgres://user:pass@localhost/db_test",
    "S3_BUCKET": "bucket",
    "JWT_SECRET": "x" * 32,
}


@pytest.fixture
def env(monkeypatch: pytest.MonkeyPatch) -> pytest.MonkeyPatch:
    """Only the variables a test sets; the .env file is not read (_env_file=None)."""
    monkeypatch.delenv("CORS_ORIGINS", raising=False)
    for key, value in REQUIRED.items():
        monkeypatch.setenv(key, value)
    return monkeypatch


def cors_error(exc: pytest.ExceptionInfo[ValidationError]) -> bool:
    return any(err["loc"] == ("cors_origins",) for err in exc.value.errors())


def test_cors_origins_is_required(env: pytest.MonkeyPatch) -> None:
    with pytest.raises(ValidationError) as exc:
        Settings(_env_file=None)
    assert cors_error(exc)


@pytest.mark.parametrize("value", ["[]", '["*"]', '["https://app.example.com","*"]'])
def test_cors_origins_rejects_empty_and_wildcard(env: pytest.MonkeyPatch, value: str) -> None:
    env.setenv("CORS_ORIGINS", value)
    with pytest.raises(ValidationError) as exc:
        Settings(_env_file=None)
    assert cors_error(exc)


def test_cors_origins_strips_trailing_slash(env: pytest.MonkeyPatch) -> None:
    env.setenv("CORS_ORIGINS", '["https://app.example.com/", "http://localhost:8000"]')
    settings = Settings(_env_file=None)
    assert settings.cors_origins == ["https://app.example.com", "http://localhost:8000"]
