"""Shared FastAPI dependencies, exposed as annotated types for route signatures."""

from typing import Annotated

from botocore.client import BaseClient
from fastapi import Depends
from psycopg import AsyncConnection
from psycopg.rows import DictRow

from app.core.config import Settings, get_settings
from app.core.db import get_conn
from app.core.storage import get_s3

SettingsDep = Annotated[Settings, Depends(get_settings)]
DbConn = Annotated[AsyncConnection[DictRow], Depends(get_conn)]
S3Dep = Annotated[BaseClient, Depends(get_s3)]
