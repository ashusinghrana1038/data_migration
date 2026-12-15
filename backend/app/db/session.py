"""SQLAlchemy engine and session management (PostgreSQL-first)."""

from __future__ import annotations

from collections.abc import Generator

from sqlalchemy import Engine, create_engine
from sqlalchemy.orm import Session, sessionmaker

from backend.app.config import get_settings


def build_engine(database_url: str | None = None, echo: bool | None = None) -> Engine:
    """Create a SQLAlchemy engine for PostgreSQL (or SQLite in isolated tests)."""
    settings = get_settings()
    url = database_url or settings.effective_database_url
    is_echo = settings.db_echo if echo is None else echo

    connect_args: dict = {}
    if url.startswith("sqlite"):
        connect_args["check_same_thread"] = False

    return create_engine(url, echo=is_echo, pool_pre_ping=True, connect_args=connect_args)


_engine: Engine | None = None
_SessionLocal: sessionmaker[Session] | None = None


def init_db(database_url: str | None = None) -> Engine:
    """Initialize the global engine, session factory, and create tables."""
    from sqlalchemy import inspect, text
    from backend.app.db.models import Base

    global _engine, _SessionLocal
    _engine = build_engine(database_url=database_url)
    _SessionLocal = sessionmaker(bind=_engine, autoflush=False, autocommit=False, expire_on_commit=False)
    Base.metadata.create_all(bind=_engine)

    # Lightweight additive/cleanup column checks for existing local dev databases
    insp = inspect(_engine)
    if insp.has_table("migrations"):
        cols = {c["name"] for c in insp.get_columns("migrations")}
        with _engine.begin() as conn:
            if "template_id" not in cols:
                conn.execute(text("ALTER TABLE migrations ADD COLUMN template_id VARCHAR(36)"))
            if "source_connection_id" not in cols:
                conn.execute(text("ALTER TABLE migrations ADD COLUMN source_connection_id VARCHAR(36)"))
            if "destination_connection_id" not in cols:
                conn.execute(text("ALTER TABLE migrations ADD COLUMN destination_connection_id VARCHAR(36)"))
            if "transformation_rules" in cols:
                conn.execute(text("ALTER TABLE migrations DROP COLUMN transformation_rules"))

    # Auto-seed default Snowflake / Databricks connectors from .env if connectors table is empty
    from backend.app.api.routes_connectors import seed_env_connectors_if_empty

    with _SessionLocal() as db:
        seed_env_connectors_if_empty(db)

    return _engine


def get_session_factory() -> sessionmaker[Session]:
    """Return the active sessionmaker, initializing lazily if needed."""
    global _SessionLocal
    if _SessionLocal is None:
        init_db()
    assert _SessionLocal is not None
    return _SessionLocal


def get_db() -> Generator[Session, None, None]:
    """FastAPI dependency yielding a scoped DB session."""
    factory = get_session_factory()
    db = factory()
    try:
        yield db
    finally:
        db.close()
