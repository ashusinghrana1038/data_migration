"""Data Quality Rules & Quarantine Zone API endpoints."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from backend.app.core.exceptions import NotFoundError
from backend.app.db.models import CanonicalObject, DataQualityRule, Migration, QuarantineRecord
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


def _serialize_rule(r: DataQualityRule) -> dict:
    rtype = (r.rule_type or "").upper()
    dimension = (
        "completeness"
        if rtype == "NOT_NULL"
        else "uniqueness"
        if rtype == "UNIQUE"
        else "validity"
    )
    params = r.params or {}
    if rtype == "NOT_NULL":
        desc = f"{r.column_name} is not null"
        rationale = "Primary key or non-nullable column requires completeness."
    elif rtype == "REGEX":
        desc = f"{r.column_name} matches {params.get('pattern', 'pattern')}"
        rationale = "Email/string format validation prevents malformed records."
    elif rtype == "RANGE":
        desc = f"{r.column_name} >= {params.get('min', 0)}"
        rationale = "Numeric/amount column must be non-negative."
    elif rtype == "ALLOWED_VALUES":
        desc = f"{r.column_name} in {params.get('values', [])}"
        rationale = "Domain/enum values restricted to allowed set."
    else:
        desc = f"{r.column_name} ({rtype})"
        rationale = "Configured data quality check."

    return {
        "id": r.id,
        "table_fqn": r.table_fqn,
        "column_name": r.column_name,
        "rule_type": r.rule_type,
        "dimension": dimension,
        "rule_description": desc,
        "rationale": rationale,
        "params": params,
        "action": r.action,
        "severity": "Error" if (r.action or "").upper() in {"QUARANTINE", "ERROR"} else "Warning",
        "enabled": r.enabled,
        "created_at": r.created_at,
    }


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
    return [_serialize_rule(r) for r in rules]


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
    return _serialize_rule(rule)


@router.post("/quality/rules/suggest")
def suggest_quality_rules(migration_id: str, db: Session = Depends(get_db)) -> dict:
    """Auto-suggest DQ rules (NOT_NULL, REGEX, RANGE) from mapped table & column metadata."""
    migration = db.get(Migration, migration_id)
    if migration is None:
        raise NotFoundError(f"Migration '{migration_id}' not found.")

    tables = (
        db.query(CanonicalObject)
        .filter(
            CanonicalObject.migration_id == migration_id,
            CanonicalObject.object_type == "table",
            CanonicalObject.excluded.is_(False),
        )
        .all()
    )
    existing = {
        (r.table_fqn, r.column_name.upper(), r.rule_type)
        for r in db.query(DataQualityRule).filter(DataQualityRule.migration_id == migration_id).all()
    }

    created: list[DataQualityRule] = []
    for tbl in tables:
        for col in (tbl.target_schema or {}).get("columns", []):
            col_name = str(col.get("name", ""))
            col_upper = col_name.upper()
            if not col_name:
                continue
            candidates: list[tuple[str, dict, str]] = []
            if col.get("is_primary_key") or col.get("nullable") is False:
                candidates.append(("NOT_NULL", {}, "ERROR"))
            if "EMAIL" in col_upper:
                candidates.append(("REGEX", {"pattern": r"^[^@\s]+@[^@\s]+\.[^@\s]+$"}, "WARNING"))
            if any(k in col_upper for k in ("AMOUNT", "PRICE", "TOTAL", "QUANTITY", "AGE")):
                candidates.append(("RANGE", {"min": 0}, "WARNING"))

            for rtype, params, action in candidates:
                key = (tbl.source_fqn.upper(), col_upper, rtype)
                if key not in existing:
                    existing.add(key)
                    rule = DataQualityRule(
                        migration_id=migration_id,
                        table_fqn=tbl.source_fqn.upper(),
                        column_name=col_name,
                        rule_type=rtype,
                        params=params,
                        action=action,
                        enabled=True,
                    )
                    db.add(rule)
                    created.append(rule)

    db.commit()
    for r in created:
        db.refresh(r)

    all_rules = (
        db.query(DataQualityRule)
        .filter(DataQualityRule.migration_id == migration_id)
        .order_by(DataQualityRule.created_at.asc())
        .all()
    )
    return {
        "migration_id": migration_id,
        "suggested_count": len(created),
        "total_rules": len(all_rules),
        "rules": [_serialize_rule(r) for r in all_rules],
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
