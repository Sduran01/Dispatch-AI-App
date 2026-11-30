"""Application settings, loaded from environment variables.

In local development, values come from the repository-root ``.env`` file shared with
Docker Compose and dbmate. In deployed environments they come from real environment
variables, and the file is not required.
"""

from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import Field, SecretStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

REPO_ROOT = Path(__file__).resolve().parents[3]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=REPO_ROOT / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_env: Literal["development", "test", "production"] = "development"

    # Database
    database_url: SecretStr
    db_pool_min_size: int = 1
    db_pool_max_size: int = 10

    # Object storage: RustFS locally, Amazon S3 when deployed.
    # Leave the endpoint and keys unset on AWS so boto3 uses the default
    # endpoint and the IAM role attached to the service.
    s3_bucket: str
    s3_region: str = "us-east-1"
    s3_endpoint_url: str | None = None
    s3_access_key_id: str | None = None
    s3_secret_access_key: SecretStr | None = None

    # Browser origins allowed to call the API with credentials (httpOnly cookies).
    # Also used by the CSRF check on state-changing requests. Required, with no
    # default, so a deployment that forgets it fails at startup instead of trusting
    # a development origin.
    cors_origins: list[str] = Field(min_length=1)

    # Rate confirmation extraction (OpenAI). Without an API key, extraction is off
    # and rate confirmations are typed in manually. "fake" is for automated tests.
    openai_api_key: SecretStr | None = None
    extraction_model: str = "gpt-6.1-sol"
    extraction_provider: Literal["openai", "fake"] = "openai"
    extraction_timeout_seconds: float = 90

    # Auth
    jwt_secret: SecretStr = Field(min_length=32)
    access_token_ttl_minutes: int = 15
    refresh_token_ttl_days: int = 30
    # Secure cookies require HTTPS; disable only for local HTTP development.
    cookie_secure: bool = True

    @field_validator("cors_origins")
    @classmethod
    def check_cors_origins(cls, origins: list[str]) -> list[str]:
        # A wildcard with credentials would let any site read authenticated responses.
        if "*" in origins:
            raise ValueError("CORS_ORIGINS must list explicit origins; '*' is not allowed")
        return [origin.rstrip("/") for origin in origins]


@lru_cache
def get_settings() -> Settings:
    return Settings()
