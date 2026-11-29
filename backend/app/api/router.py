"""Top-level API router. Feature routers are registered here as they are built."""

from fastapi import APIRouter

from app.api.routes import auth, health, organization

api_router = APIRouter(prefix="/api")
api_router.include_router(auth.router, prefix="/auth")
api_router.include_router(organization.router, prefix="/organization")

root_router = APIRouter()
root_router.include_router(health.router)
