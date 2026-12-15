"""Data Quality Rules & Quarantine Zone API endpoints."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from backend.app.core.exceptions import NotFoundError
from backend.app.db.models import DataQualityRule, Migration, QuarantineRecord
from backend.app.db.session import get_db

router = APIRouter(prefix="/migrations/{migration_id}", tags=["Quality & Quarantine"])


class DataQualityRuleCreateRequest(BaseModel):
    table_fqn: str = Field(..., min_length=1)
    column_name: str = Field(..., min_length=1)
    rule_type: str = Field(..., min_length=1)  # NOT_NULL, REGEX, RANGE, ALLOWED_VALUES
    params: dict[str, Any] = Field(default_factory=dict)
    action: str = "QUARANTINE"
    enabled: bool = True


class QuarantinePromoteRequest(BaseModel):
    status: str = "PROMOTED"  # PROMOTED or DISCARDED


@router.get("/quality/rules")
def list_quality_rules(migration_id: str, db: Session = Depends(get_db)) -> list[dict]:
    migration = db.get(Migration, migration_id)
    if migration is None:
        raise NotFoundError(f"Migration '{migration_id}' not found.")
    rules = (
        db.query(DataQualityRule)
        .filter(DataQualityRule.migration_id == migration_id)
        .order_by(DataQualityRule.created_at.asc())
        .all()
    )
    return [
        {
            "id": r.id,
            "table_fqn": r.table_fqn,
            "column_name": r.column_name,
            "rule_type": r.rule_type,
            "params": r.params,
            "action": r.action,
            "enabled": r.enabled,
            "created_at": r.created_at,
        }
        for r in rules
    ]


@router.post("/quality/rules", status_code=status.HTTP_201_CREATED)
def create_quality_rule(
    migration_id: str,
    payload: DataQualityRuleCreateRequest,
    db: Session = Depends(get_db),
) -> dict:
    migration = db.get(Migration, migration_id)
    if migration is None:
        raise NotFoundError(f"Migration '{migration_id}' not found.")
    rule = DataQualityRule(
        migration_id=migration_id,
        table_fqn=payload.table_fqn.upper(),
        column_name=payload.column_name,
        rule_type=payload.rule_type.upper(),
        params=payload.params,
        action=payload.action.upper(),
        enabled=payload.enabled,
    )
    db.add(rule)
    db.commit()
    db.refresh(rule)
    return {
        "id": rule.id,
        "table_fqn": rule.table_fqn,
        "column_name": rule.column_name,
        "rule_type": rule.rule_type,
        "params": rule.params,
        "action": rule.action,
        "enabled": rule.enabled,
        "created_at": rule.created_at,
    }


@router.delete("/quality/rules/{rule_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_quality_rule(migration_id: str, rule_id: str, db: Session = Depends(get_db)) -> None:
    rule = (
        db.query(DataQualityRule)
        .filter(DataQualityRule.id == rule_id, DataQualityRule.migration_id == migration_id)
        .first()
    )
    if rule is None:
        raise NotFoundError(f"Quality rule '{rule_id}' not found.")
    db.delete(rule)
    db.commit()


@router.get("/quarantine")
def list_quarantine_records(migration_id: str, db: Session = Depends(get_db)) -> list[dict]:
    migration = db.get(Migration, migration_id)
    if migration is None:
        raise NotFoundError(f"Migration '{migration_id}' not found.")
    records = (
        db.query(QuarantineRecord)
        .filter(QuarantineRecord.migration_id == migration_id)
        .order_by(QuarantineRecord.created_at.desc())
        .all()
    )
    return [
        {
            "id": q.id,
            "table_fqn": q.table_fqn,
            "rows_read": q.rows_read,
            "good_rows": q.good_rows,
            "bad_rows": q.bad_rows,
            "quarantine_uri": q.quarantine_uri,
            "status": q.status,
            "created_at": q.created_at,
        }
        for q in records
    ]


@router.post("/quarantine/{record_id}/promote")
def promote_quarantine_record(
    migration_id: str,
    record_id: str,
    payload: QuarantinePromoteRequest,
    db: Session = Depends(get_db),
) -> dict:
    rec = (
        db.query(QuarantineRecord)
        .filter(QuarantineRecord.id == record_id, QuarantineRecord.migration_id == migration_id)
        .first()
    )
    if rec is None:
        raise NotFoundError(f"Quarantine record '{record_id}' not found.")
    rec.status = payload.status.upper()
    db.commit()
    db.refresh(rec)
    return {
        "id": rec.id,
        "table_fqn": rec.table_fqn,
        "status": rec.status,
    }
