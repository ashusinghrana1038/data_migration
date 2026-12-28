"""Data Quality Rules & Quarantine Zone API endpoints."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from backend.app.db.session import get_db
from backend.app.engine.quality.quality_service import QualityService

router = APIRouter(prefix="/migrations/{migration_id}", tags=["Quality & Quarantine"])
_quality_service = QualityService()


class DataQualityRuleCreateRequest(BaseModel):
    table_fqn: str = Field(..., min_length=1)
    column_name: str = Field(..., min_length=1)
    rule_type: str = Field(..., min_length=1)  # NOT_NULL, UNIQUE, REGEX, RANGE, ALLOWED_VALUES, MAX_LENGTH
    params: dict[str, Any] = Field(default_factory=dict)
    action: str = "QUARANTINE"
    enabled: bool = True


class DataQualityRuleParseRequest(BaseModel):
    table_fqn: str = Field(..., min_length=1)
    column_name: str = Field(..., min_length=1)
    rule_text: str = Field(..., min_length=1)
    action: str = "QUARANTINE"
    enabled: bool = True


class QuarantinePromoteRequest(BaseModel):
    status: str = "PROMOTED"  # PROMOTED, ACCEPT, REPROCESS, DISCARD, DISCARDED


class QuarantineBulkDecisionRequest(BaseModel):
    status: str = "PROMOTED"
    record_ids: list[str] | None = None


@router.get("/quality/rules")
def list_quality_rules(migration_id: str, db: Session = Depends(get_db)) -> list[dict]:
    return _quality_service.list_rules(migration_id, db)


@router.post("/quality/rules", status_code=status.HTTP_201_CREATED)
def create_quality_rule(
    migration_id: str,
    payload: DataQualityRuleCreateRequest,
    db: Session = Depends(get_db),
) -> dict:
    return _quality_service.create_rule(
        migration_id,
        table_fqn=payload.table_fqn,
        column_name=payload.column_name,
        rule_type=payload.rule_type,
        params=payload.params,
        action=payload.action,
        enabled=payload.enabled,
        db=db,
    )


@router.post("/quality/rules/suggest")
def suggest_quality_rules(migration_id: str, db: Session = Depends(get_db)) -> dict:
    """Generate Data Quality rules via the AI DQ Agent (POST)."""
    return _quality_service.suggest_rules(migration_id, db)


@router.post("/quality/rules/parse", status_code=status.HTTP_201_CREATED)
def parse_quality_rule(
    migration_id: str,
    payload: DataQualityRuleParseRequest,
    db: Session = Depends(get_db),
) -> dict:
    """Parse a plain-English rule sentence via LLM and persist the structured rule."""
    return _quality_service.parse_and_create_rule(
        migration_id,
        table_fqn=payload.table_fqn,
        column_name=payload.column_name,
        rule_text=payload.rule_text,
        action=payload.action,
        enabled=payload.enabled,
        db=db,
    )


@router.delete("/quality/rules/{rule_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_quality_rule(migration_id: str, rule_id: str, db: Session = Depends(get_db)) -> None:
    _quality_service.delete_rule(migration_id, rule_id, db)


@router.get("/quarantine")
def list_quarantine_records(migration_id: str, db: Session = Depends(get_db)) -> list[dict]:
    return _quality_service.list_quarantine(migration_id, db)


@router.post("/quarantine/bulk-decision")
def bulk_decide_quarantine_records(
    migration_id: str,
    payload: QuarantineBulkDecisionRequest,
    db: Session = Depends(get_db),
) -> dict:
    return _quality_service.decide_all_quarantine(
        migration_id, payload.status, db, record_ids=payload.record_ids
    )


@router.post("/quarantine/{record_id}/promote")
def promote_quarantine_record(
    migration_id: str,
    record_id: str,
    payload: QuarantinePromoteRequest,
    db: Session = Depends(get_db),
) -> dict:
    return _quality_service.decide_quarantine(migration_id, record_id, payload.status, db)


@router.post("/quarantine/{record_id}/decision")
def decide_quarantine_record(
    migration_id: str,
    record_id: str,
    payload: QuarantinePromoteRequest,
    db: Session = Depends(get_db),
) -> dict:
    return _quality_service.decide_quarantine(migration_id, record_id, payload.status, db)
