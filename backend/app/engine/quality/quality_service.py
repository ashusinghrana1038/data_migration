"""Data Quality & Quarantine business logic driven by the DQ AI Agent."""

from __future__ import annotations

from typing import Any

from sqlalchemy import func
from sqlalchemy.orm import Session

from backend.app.connectors.registry import get_connector_registry
from backend.app.core.exceptions import NotFoundError, ValidationError
from backend.app.db.models import CanonicalObject, DataQualityRule, Migration, QuarantineRecord
from backend.app.engine.quality.dq_agent import DQAgent


def serialize_rule(r: DataQualityRule) -> dict[str, Any]:
    rtype = (r.rule_type or "").upper()
    dimension = (
        "completeness"
        if rtype == "NOT_NULL"
        else "uniqueness"
        if rtype == "UNIQUE"
        else "validity"
    )
    params = dict(r.params or {})
    rationale = str(params.get("rationale") or "").strip()

    if rtype == "NOT_NULL":
        desc = f"{r.column_name} is not null"
    elif rtype == "UNIQUE":
        desc = f"{r.column_name} is unique"
    elif rtype == "REGEX":
        desc = f"{r.column_name} matches {params.get('pattern', 'pattern')}"
    elif rtype == "RANGE":
        parts = []
        if params.get("min") is not None:
            parts.append(f">= {params['min']}")
        if params.get("max") is not None:
            parts.append(f"<= {params['max']}")
        desc = f"{r.column_name} {' and '.join(parts) if parts else '>= 0'}"
    elif rtype in {"ALLOWED_VALUES", "ACCEPTED_VALUES"}:
        desc = f"{r.column_name} in {params.get('values', [])}"
    elif rtype == "MAX_LENGTH":
        desc = f"length({r.column_name}) <= {params.get('max_length', 255)}"
    else:
        desc = f"{r.column_name} ({rtype})"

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
    """Service layer for AI Data Quality rules and Quarantine Zone operations."""

    def __init__(self, dq_agent: DQAgent | None = None) -> None:
        self.dq_agent = dq_agent or DQAgent()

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

    def parse_and_create_rule(
        self,
        migration_id: str,
        *,
        table_fqn: str,
        column_name: str,
        rule_text: str,
        action: str,
        enabled: bool,
        db: Session,
    ) -> dict[str, Any]:
        """Parse a simple-English rule sentence via LLM into a structured DataQualityRule."""
        import json
        import re
        from backend.app.engine.mapping.automapper.llm_client import invoke_anthropic_foundry

        self._require_migration(migration_id, db)
        text = (rule_text or "").strip()
        if not text:
            raise ValidationError("Please enter a rule description in plain English.")

        system_prompt = (
            "You convert a plain-English data quality rule for a single database column into strict JSON.\n"
            "Allowed rule_type values: NOT_NULL, UNIQUE, RANGE, REGEX, ALLOWED_VALUES, MAX_LENGTH.\n"
            "Return ONLY valid JSON:\n"
            "{\n"
            '  "rule_type": "NOT_NULL|UNIQUE|RANGE|REGEX|ALLOWED_VALUES|MAX_LENGTH",\n'
            '  "params": {},\n'
            '  "description": "One crisp simple-English sentence (e.g. ID must be greater than 0).",\n'
            '  "rationale": "One short sentence explaining the check."\n'
            "}\n"
            "Param shapes:\n"
            "- NOT_NULL: {}\n"
            "- UNIQUE: {}\n"
            '- RANGE: {"min": number} and/or {"max": number}\n'
            '- REGEX: {"pattern": "regex"}\n'
            '- ALLOWED_VALUES: {"values": ["a", "b"]}\n'
            '- MAX_LENGTH: {"max_length": integer}\n'
        )
        user_prompt = (
            f"Table: {table_fqn}\n"
            f"Column: {column_name}\n"
            f"Rule in plain English: {text}\n"
            "Return ONLY the JSON object."
        )
        raw = invoke_anthropic_foundry(system_prompt, user_prompt).strip()
        fence = re.search(r"```(?:json)?\s*([\s\S]*?)\s*```", raw, re.IGNORECASE)
        if fence:
            raw = fence.group(1).strip()
        try:
            parsed = json.loads(raw)
        except json.JSONDecodeError:
            start, end = raw.find("{"), raw.rfind("}")
            if start == -1 or end <= start:
                raise ValidationError("Could not parse the rule description into a structured rule.")
            parsed = json.loads(raw[start : end + 1])

        rule_type = str(parsed.get("rule_type") or "").strip().upper()
        allowed_types = {"NOT_NULL", "UNIQUE", "RANGE", "REGEX", "ALLOWED_VALUES", "MAX_LENGTH"}
        if rule_type not in allowed_types:
            raise ValidationError(f"Unsupported parsed rule type '{rule_type}'.")

        params = parsed.get("params") if isinstance(parsed.get("params"), dict) else {}
        desc = str(parsed.get("description") or text).strip()
        rationale = str(parsed.get("rationale") or desc).strip()
        params["description"] = desc
        params["rationale"] = rationale

        return self.create_rule(
            migration_id,
            table_fqn=table_fqn,
            column_name=column_name,
            rule_type=rule_type,
            params=params,
            action=action,
            enabled=enabled,
            db=db,
        )

    def suggest_rules(self, migration_id: str, db: Session) -> dict[str, Any]:
        """Generate Data Quality rules per table using the AI DQ Agent (no deterministic fallback)."""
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
        eligible_tables = [
            t
            for t in tables
            if (t.compatibility_status or "").upper() not in {"UNSUPPORTED", "MANUAL", "SKIPPED"}
        ]
        existing = {
            (r.table_fqn.upper(), r.column_name.upper(), r.rule_type.upper())
            for r in db.query(DataQualityRule).filter(DataQualityRule.migration_id == migration_id).all()
        }

        created: list[DataQualityRule] = []
        for tbl in eligible_tables:
            cols = (tbl.target_schema or {}).get("columns", [])
            row_count = int((tbl.source_schema or {}).get("row_count", 0))
            agent_rules = self.dq_agent.generate_rules_for_table(
                source_fqn=tbl.source_fqn,
                target_fqn=tbl.target_fqn,
                columns=cols,
                row_count=row_count,
            )
            for spec in agent_rules:
                key = (tbl.source_fqn.upper(), spec["column_name"].upper(), spec["rule_type"].upper())
                if key in existing:
                    continue
                existing.add(key)
                rule = DataQualityRule(
                    migration_id=migration_id,
                    table_fqn=tbl.source_fqn.upper(),
                    column_name=spec["column_name"],
                    rule_type=spec["rule_type"],
                    params=spec["params"],
                    action=spec["action"],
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

    def ingest_quarantine_results(
        self,
        migration_id: str,
        spark_results: list[dict[str, Any]],
        source_by_target: dict[str, str],
        db: Session,
    ) -> int:
        """Persist quarantined batch summaries emitted by transform_and_stage.py."""
        ingested = 0
        for res in spark_results:
            bad_rows = int(res.get("bad_rows") or 0)
            if bad_rows <= 0:
                continue
            target_fqn = str(res.get("target_table_fqn") or "")
            source_fqn = source_by_target.get(target_fqn.lower(), target_fqn).upper()
            rec = QuarantineRecord(
                migration_id=migration_id,
                table_fqn=source_fqn,
                rows_read=int(res.get("rows_read") or 0),
                good_rows=int(res.get("good_rows") or 0),
                bad_rows=bad_rows,
                quarantine_uri=res.get("quarantine_uri"),
                status="HELD",
            )
            db.add(rec)
            ingested += 1
        if ingested > 0:
            db.commit()
        return ingested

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

    def _promote_from_quarantine_uri(
        self,
        migration: Migration,
        rec: QuarantineRecord,
        db: Session,
    ) -> bool:
        """Append ONLY quarantined Parquet rows into the target Delta table via COPY INTO."""
        if not rec.quarantine_uri:
            return False
        uri = rec.quarantine_uri.strip()
        if "://" not in uri and not uri.startswith("/"):
            raise ValidationError(
                f"Quarantine URI '{uri}' is relative (written before the abfss:// fix). "
                "Please re-run the migration so quarantined rows are saved to an absolute storage URI."
            )
        from sqlalchemy import func

        obj = (
            db.query(CanonicalObject)
            .filter(
                CanonicalObject.migration_id == migration.id,
                CanonicalObject.object_type == "table",
                func.upper(CanonicalObject.source_fqn) == rec.table_fqn.upper(),
            )
            .first()
        )
        if obj is None or not obj.target_fqn:
            return False
        dst = get_connector_registry().get_destination(migration.destination_type)
        try:
            import io
            from backend.app.engine.execution.job_dispatcher import JobDispatcher

            adapters = JobDispatcher().get_adapters(migration)
            dst.connect(migration.destination_config, adapters.secrets)

            if migration.destination_type.lower() == "snowflake":
                dst.load_data(obj.target_fqn, [uri], adapters.storage)
                return True

            source_uri = uri
            volume_path = getattr(adapters.compute, "config_volume_path", "") or ""
            if uri.startswith(("abfss://", "wasbs://", "s3://", "gs://")) and volume_path and hasattr(dst, "_client"):
                parquet_files = [
                    p for p in adapters.storage.list_objects(uri) if p.lower().endswith(".parquet")
                ]
                if not parquet_files:
                    raise ValidationError(f"No Parquet files found under quarantine URI '{uri}'.")
                volume_dir = f"{volume_path.rstrip('/')}/quarantine_promote/{rec.id}"
                for p in parquet_files:
                    data = adapters.storage.read_bytes(p)
                    filename = p.rsplit("/", 1)[-1]
                    dst._client.files.upload(
                        f"{volume_dir}/{filename}",
                        io.BytesIO(data),
                        overwrite=True,
                    )
                source_uri = volume_dir
            if hasattr(dst, "_execute_sql"):
                sql = (
                    f"COPY INTO {obj.target_fqn} "
                    f"FROM '{source_uri}' "
                    f"FILEFORMAT = PARQUET "
                    f"COPY_OPTIONS ('mergeSchema' = 'false')"
                )
                dst._execute_sql(sql)
                return True
        finally:
            try:
                dst.close()
            except Exception:
                pass
        return False

    @staticmethod
    def _normalize_decision_action(decision: str) -> str:
        action = (decision or "").strip().upper()
        if action not in {"PROMOTED", "ACCEPT", "REPROCESS", "DISCARD", "DISCARDED"}:
            raise ValidationError(f"Unsupported quarantine decision '{decision}'.")
        return action

    def _apply_quarantine_decision(
        self,
        migration: Migration,
        rec: QuarantineRecord,
        action: str,
        db: Session,
    ) -> dict[str, Any]:
        loaded_to_target = False
        if action in {"PROMOTED", "ACCEPT"}:
            loaded_to_target = self._promote_from_quarantine_uri(migration, rec, db)
            rec.status = "PROMOTED"
        elif action == "REPROCESS":
            rec.status = "REPROCESSED"
        else:
            rec.status = "DISCARDED"
        return {
            "id": rec.id,
            "table_fqn": rec.table_fqn,
            "status": rec.status,
            "loaded_to_target": loaded_to_target,
        }

    def decide_quarantine(
        self,
        migration_id: str,
        record_id: str,
        decision: str,
        db: Session,
    ) -> dict[str, Any]:
        migration = self._require_migration(migration_id, db)
        rec = (
            db.query(QuarantineRecord)
            .filter(QuarantineRecord.id == record_id, QuarantineRecord.migration_id == migration_id)
            .first()
        )
        if rec is None:
            raise NotFoundError(f"Quarantine record '{record_id}' not found.")

        action = self._normalize_decision_action(decision)
        result = self._apply_quarantine_decision(migration, rec, action, db)
        db.commit()
        db.refresh(rec)
        return result

    def decide_all_quarantine(
        self,
        migration_id: str,
        decision: str,
        db: Session,
        record_ids: list[str] | None = None,
    ) -> dict[str, Any]:
        migration = self._require_migration(migration_id, db)
        action = self._normalize_decision_action(decision)

        query = db.query(QuarantineRecord).filter(
            QuarantineRecord.migration_id == migration_id,
            func.upper(QuarantineRecord.status) == "HELD",
        )
        if record_ids:
            query = query.filter(QuarantineRecord.id.in_(record_ids))
        records = query.order_by(QuarantineRecord.created_at.desc()).all()

        updated: list[dict[str, Any]] = []
        errors: list[dict[str, str]] = []
        for rec in records:
            try:
                res = self._apply_quarantine_decision(migration, rec, action, db)
                updated.append(res)
            except Exception as exc:
                errors.append(
                    {
                        "id": rec.id,
                        "table_fqn": rec.table_fqn,
                        "error": getattr(exc, "message", None) or str(exc),
                    }
                )

        if updated:
            db.commit()

        return {
            "updated_count": len(updated),
            "loaded_count": sum(1 for item in updated if item["loaded_to_target"]),
            "failed_count": len(errors),
            "records": updated,
            "errors": errors,
        }
