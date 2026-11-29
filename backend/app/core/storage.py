"""S3-compatible object storage client (RustFS locally, Amazon S3 when deployed)."""

import boto3
from botocore.client import BaseClient
from botocore.config import Config
from fastapi import Request

from app.core.config import Settings


def create_s3_client(settings: Settings) -> BaseClient:
    secret = settings.s3_secret_access_key
    return boto3.client(
        "s3",
        region_name=settings.s3_region,
        endpoint_url=settings.s3_endpoint_url,
        aws_access_key_id=settings.s3_access_key_id,
        aws_secret_access_key=secret.get_secret_value() if secret else None,
        config=Config(
            signature_version="s3v4",
            # Local S3-compatible servers need path-style URLs (host/bucket/key).
            # On AWS (no custom endpoint), let boto3 choose the addressing style.
            s3={"addressing_style": "path" if settings.s3_endpoint_url else "auto"},
        ),
    )


def get_s3(request: Request) -> BaseClient:
    return request.app.state.s3
