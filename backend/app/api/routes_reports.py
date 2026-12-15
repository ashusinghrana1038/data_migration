"""Steps 10–11: Validation and final migration report endpoints."""

from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from backend.app.api.schemas import ActionAcceptedResponse
from backend.app.core.exceptions import NotFoundError
from backend.app.db.models import Migration, ValidationResult
from backend.app.db.session import get_db
from backend.app.engine.execution.orchestrator import MigrationOrchestrator
from backend.app.engine.validation.validator import ValidationEngine

router = APIRouter(prefix="/migrations/{migration_id}", tags=["Validation & Reports"])


@router.post("/validation", response_model=ActionAcceptedResponse)
def trigger_validation(migration_id: str, db: Session = Depends(get_db)) -> ActionAcceptedResponse:
    migration = db.get(Migration, migration_id)
    if migration is None:
        raise NotFoundError(f"Migration '{migration_id}' not found.")
    results = ValidationEngine().validate_migration(migration, db)
    return ActionAcceptedResponse(
        migration_id=migration_id,
        status=migration.status,
        message="Validation completed.",
        details={"checks_run": len(results)},
    )


@router.get("/validation")
def get_validation_results(migration_id: str, db: Session = Depends(get_db)) -> list[dict]:
    migration = db.get(Migration, migration_id)
    if migration is None:
        raise NotFoundError(f"Migration '{migration_id}' not found.")
    results = (
        db.query(ValidationResult).filter(ValidationResult.migration_id == migration_id).all()
    )
    return [
        {
            "id": r.id,
            "table_fqn": r.table_fqn,
            "check_type": r.check_type,
            "source_value": r.source_value,
            "target_value": r.target_value,
            "status": r.status,
            "details": r.details,
            "checked_at": r.checked_at,
        }
        for r in results
    ]


@router.get("/report")
def get_migration_report(migration_id: str, db: Session = Depends(get_db)) -> dict:
    migration = db.get(Migration, migration_id)
    if migration is None:
        raise NotFoundError(f"Migration '{migration_id}' not found.")
    return MigrationOrchestrator().build_report(migration, db)
