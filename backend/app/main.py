"""FastAPI application entrypoint for DEP Migrator Accelerator."""

from __future__ import annotations

from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from sqlalchemy import text

from backend.app.api import (
    routes_connectors,
    routes_discovery,
    routes_execution,
    routes_knowledge_base,
    routes_migrations,
    routes_plans,
    routes_quality,
    routes_reports,
    ws_progress,
)
from backend.app.config import get_settings
from backend.app.core.exceptions import PlatformError
from backend.app.db.session import get_session_factory, init_db


@asynccontextmanager
async def lifespan(_: FastAPI):
    init_db()
    yield


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title=settings.app_name,
        version=settings.app_version,
        lifespan=lifespan,
    )

    @app.exception_handler(PlatformError)
    async def platform_error_handler(_: Request, exc: PlatformError) -> JSONResponse:
        return JSONResponse(
            status_code=exc.status_code,
            content={
                "error": exc.error_code,
                "message": exc.message,
                "details": exc.details,
            },
        )

    prefix = settings.api_prefix

    @app.get(f"{prefix}/health", tags=["Health"])
    def healthcheck() -> dict:
        factory = get_session_factory()
        with factory() as db:
            db.execute(text("SELECT 1"))
        return {"status": "ok", "app": settings.app_name, "version": settings.app_version}

    @app.get(f"{prefix}/pathways", tags=["System"])
    def list_pathways() -> dict:
        from backend.app.connectors.registry import get_connector_registry
        from backend.app.pathways.registry import get_pathway_registry

        return {
            "connectors": get_connector_registry().list_registered(),
            "pathways": get_pathway_registry().list_pathways(),
        }

    app.include_router(routes_connectors.router, prefix=prefix)
    app.include_router(routes_migrations.router, prefix=prefix)
    app.include_router(routes_discovery.router, prefix=prefix)
    app.include_router(routes_discovery.catalog_router, prefix=prefix)
    app.include_router(routes_knowledge_base.router, prefix=prefix)
    app.include_router(routes_plans.router, prefix=prefix)
    app.include_router(routes_execution.router, prefix=prefix)
    app.include_router(routes_reports.router, prefix=prefix)
    app.include_router(routes_quality.router, prefix=prefix)
    app.include_router(ws_progress.router)

    return app


app = create_app()
