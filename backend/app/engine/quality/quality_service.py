"""Data Quality & Quarantine business logic."""

from __future__ import annotations

from typing import Any

from sqlalchemy.orm import Session

from backend.app.core.exceptions import NotFoundError
from backend.app.db.models import CanonicalObject, DataQualityRule, Migration, QuarantineRecord


def serialize_rule(r: DataQualityRule) -> dict[str, Any]:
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


class QualityService:
    """Service layer for Data Quality rules and Quarantine Zone operations."""

    @staticmethod
    def _require_migration(migration_id: str, db: Session) -> Migration:
        migration = db.get(Migration, migration_id)
        if migration is None:
            raise NotFoundError(f"Migration '{migration_id}' not found.")
        return migration

    def list_rules(self, migration_id: str, db: Session) -> list[dict[str, Any]]:
        self._require_migration(migration_id, db)
        rules = (
            db.query(DataQualityRule)
            .filter(DataQualityRule.migration_id == migration_id)
            .order_by(DataQualityRule.created_at.asc())
            .all()
        )
        return [serialize_rule(r) for r in rules]

    def create_rule(
        self,
        migration_id: str,
        *,
        table_fqn: str,
        column_name: str,
        rule_type: str,
        params: dict[str, Any],
        action: str,
        enabled: bool,
        db: Session,
    ) -> dict[str, Any]:
        self._require_migration(migration_id, db)
        rule = DataQualityRule(
            migration_id=migration_id,
            table_fqn=table_fqn.upper(),
            column_name=column_name,
            rule_type=rule_type.upper(),
            params=params,
            action=action.upper(),
            enabled=enabled,
        )
        db.add(rule)
        db.commit()
        db.refresh(rule)
        return serialize_rule(rule)

    def suggest_rules(self, migration_id: str, db: Session) -> dict[str, Any]:
        """Auto-suggest DQ rules (NOT_NULL, REGEX, RANGE) from mapped table & column metadata."""
        self._require_migration(migration_id, db)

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
                candidates: list[tuple[str, dict[str, Any], str]] = []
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
            "rules": [serialize_rule(r) for r in all_rules],
        }

    def delete_rule(self, migration_id: str, rule_id: str, db: Session) -> None:
        rule = (
            db.query(DataQualityRule)
            .filter(DataQualityRule.id == rule_id, DataQualityRule.migration_id == migration_id)
            .first()
        )
        if rule is None:
            raise NotFoundError(f"Quality rule '{rule_id}' not found.")
        db.delete(rule)
        db.commit()

    def list_quarantine(self, migration_id: str, db: Session) -> list[dict[str, Any]]:
        self._require_migration(migration_id, db)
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

    def promote_quarantine(
        self,
        migration_id: str,
        record_id: str,
        status_value: str,
        db: Session,
    ) -> dict[str, Any]:
        rec = (
            db.query(QuarantineRecord)
            .filter(QuarantineRecord.id == record_id, QuarantineRecord.migration_id == migration_id)
            .first()
        )
        if rec is None:
            raise NotFoundError(f"Quarantine record '{record_id}' not found.")
        rec.status = status_value.upper()
        db.commit()
        db.refresh(rec)
        return {
            "id": rec.id,
            "table_fqn": rec.table_fqn,
            "status": rec.status,
        }
