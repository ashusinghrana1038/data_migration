"""Step 3: Generic Metadata Analysis & Compatibility Mapping Engine."""

from __future__ import annotations

import re
from typing import Any

from sqlalchemy.orm import Session

from backend.app.db.models import (
    CanonicalObject,
    CompatibilityStatus,
    ExecutionLog,
    Migration,
    MigrationStatus,
)
from backend.app.engine.mapping.automapper import AutoMapper
from backend.app.engine.mapping.knowledge_base import KnowledgeBaseService
from backend.app.pathways.base import PathwayProfile
from backend.app.pathways.registry import PathwayRegistry, get_pathway_registry

_BASE_TYPE_RE = re.compile(r"^([A-Za-z0-9_]+)(?:\(([^)]+)\))?")


def map_column_type(
    source_type: str,
    type_mappings: dict[str, Any],
    *,
    precision: int | None = None,
    scale: int | None = None,
) -> tuple[str, str | None, str, list[str]]:
    """Map a source column type using pathway rules.

    Returns (canonical_type, target_type, compatibility_status, warnings).
    """
    match = _BASE_TYPE_RE.match(source_type.strip().upper())
    base = match.group(1) if match else source_type.strip().upper()
    params = match.group(2) if match else None

    rule = type_mappings.get(base)
    if not rule:
        return (
            base,
            None,
            CompatibilityStatus.UNSUPPORTED.value,
            [f"No type mapping rule found for '{source_type}'."],
        )

    warnings = [rule["warning"]] if rule.get("warning") else []
    target = rule.get("target")
    status = rule.get("status", CompatibilityStatus.CONVERTED.value)
    if status == CompatibilityStatus.UNSUPPORTED.value or target is None:
        return (
            rule.get("canonical", base),
            None,
            CompatibilityStatus.UNSUPPORTED.value,
            warnings or [f"Source type '{source_type}' has no supported target equivalent."],
        )

    if rule.get("preserve_precision_scale"):
        if params:
            target = f"{target}({params})"
        elif precision is not None:
            s_val = scale if scale is not None else 0
            target = f"{target}({precision},{s_val})"

    return rule["canonical"], target, status, warnings


class CompatibilityEngine:
    """Normalizes discovered metadata into CanonicalObjects using Knowledge Base + AutoMapper."""

    def __init__(
        self,
        pathway_registry: PathwayRegistry | None = None,
        kb_service: KnowledgeBaseService | None = None,
        automapper: AutoMapper | None = None,
    ) -> None:
        self.pathway_registry = pathway_registry or get_pathway_registry()
        self.kb_service = kb_service or KnowledgeBaseService(self.pathway_registry)
        self.automapper = automapper or AutoMapper()

    def analyze(
        self, migration: Migration, raw_metadata: dict[str, Any], db: Session
    ) -> list[CanonicalObject]:
        pathway: PathwayProfile = self.pathway_registry.get(
            migration.source_type, migration.destination_type
        )
        type_mappings = self.kb_service.resolve_type_mappings(migration, db)

        # Replace previous canonical objects if re-running discovery
        db.query(CanonicalObject).filter(CanonicalObject.migration_id == migration.id).delete()

        target_catalog = migration.destination_config.get("catalog", "main")
        source_db = (raw_metadata.get("databases") or ["default"])[0]
        created: list[CanonicalObject] = []

        # 1. Schemas
        for schema_name in raw_metadata.get("schemas", []):
            target_schema_name = f"{source_db.lower()}__{schema_name.lower()}"
            obj = CanonicalObject(
                migration_id=migration.id,
                object_type="schema",
                source_fqn=f"{source_db}.{schema_name}",
                target_fqn=f"{target_catalog}.{target_schema_name}",
                source_schema={"name": schema_name},
                target_schema={"catalog": target_catalog, "schema": target_schema_name},
                compatibility_status=CompatibilityStatus.EXACT.value,
                dependencies=[],
            )
            created.append(obj)

        # 2. Tables
        for tbl in raw_metadata.get("tables", []):
            src_fqn = tbl["fqn"]
            parts = src_fqn.split(".")
            db_part = parts[0] if len(parts) >= 3 else source_db
            schema_part = parts[1] if len(parts) >= 2 else "default"
            table_part = parts[-1]
            target_schema_name = f"{db_part.lower()}__{schema_part.lower()}"
            tgt_fqn = f"{target_catalog}.{target_schema_name}.{table_part.lower()}"

            mapped_cols: list[dict[str, Any]] = []
            tbl_warnings: list[str] = []
            overall_status = CompatibilityStatus.EXACT.value

            for col in tbl.get("columns", []):
                canon, tgt_type, col_status, col_warnings = map_column_type(
                    col["data_type"],
                    type_mappings,
                    precision=col.get("precision"),
                    scale=col.get("scale"),
                )
                if col_status == CompatibilityStatus.UNSUPPORTED.value:
                    overall_status = CompatibilityStatus.UNSUPPORTED.value
                elif (
                    col_status == CompatibilityStatus.CONVERTED.value
                    and overall_status != CompatibilityStatus.UNSUPPORTED.value
                ):
                    overall_status = CompatibilityStatus.CONVERTED.value
                tbl_warnings.extend(col_warnings)
                mapped_cols.append(
                    {
                        "name": col["name"].lower(),
                        "source_type": col["data_type"],
                        "canonical_type": canon,
                        "target_type": tgt_type,
                        "nullable": col.get("nullable", True),
                        "compatibility_status": col_status,
                    }
                )

            enriched_cols, avg_conf, suggested_masking = self.automapper.enrich_columns(mapped_cols)

            obj = CanonicalObject(
                migration_id=migration.id,
                object_type="table",
                source_fqn=src_fqn,
                target_fqn=tgt_fqn,
                source_schema=tbl,
                target_schema={
                    "columns": enriched_cols,
                    "row_count": tbl.get("row_count", 0),
                    "confidence": avg_conf,
                    "pii_columns": sorted(suggested_masking.keys()),
                },
                compatibility_status=overall_status,
                warnings=sorted(set(tbl_warnings)),
                dependencies=[f"{source_db}.{schema_part}"],
            )
            created.append(obj)

        # 3. Views
        table_fqn_map = {o.source_fqn: o.target_fqn for o in created if o.object_type == "table"}
        for view in raw_metadata.get("views", []):
            src_fqn = view["fqn"]
            parts = src_fqn.split(".")
            db_part = parts[0] if len(parts) >= 3 else source_db
            schema_part = parts[1] if len(parts) >= 2 else "default"
            view_part = parts[-1]
            target_schema_name = f"{db_part.lower()}__{schema_part.lower()}"
            tgt_fqn = f"{target_catalog}.{target_schema_name}.{view_part.lower()}"

            translated_sql, sql_warnings = pathway.translate_sql(view.get("definition_sql", ""))
            if translated_sql:
                for src_tbl, tgt_tbl in table_fqn_map.items():
                    translated_sql = re.sub(
                        re.escape(src_tbl), tgt_tbl, translated_sql, flags=re.IGNORECASE
                    )
            status_val = (
                CompatibilityStatus.CONVERTED.value
                if translated_sql
                else CompatibilityStatus.UNSUPPORTED.value
            )
            obj = CanonicalObject(
                migration_id=migration.id,
                object_type="view",
                source_fqn=src_fqn,
                target_fqn=tgt_fqn,
                source_schema=view,
                target_schema={},
                compatibility_status=status_val,
                warnings=sql_warnings,
                translated_sql=translated_sql,
                dependencies=[f"{source_db}.{schema_part}"],
            )
            created.append(obj)

        # 4. Code & governance objects (functions, procedures, streams, sequences, stages, etc.)
        for raw_obj in raw_metadata.get("code_objects", []):
            res = pathway.convert_code_object(raw_obj, target_catalog, table_fqn_map)
            src_fqn = res["source_fqn"]
            parts = src_fqn.split(".")
            schema_part = parts[1] if len(parts) >= 2 else "default"
            stmts = res.get("statements", [])
            obj = CanonicalObject(
                migration_id=migration.id,
                object_type=res["object_type"],
                source_fqn=src_fqn,
                target_fqn=res.get("target_fqn") or src_fqn.lower(),
                source_schema={"source_sql": res.get("source_sql")},
                target_schema={
                    "kind": res.get("kind", "SQL"),
                    "statements": stmts,
                    "artifacts": res.get("artifacts", {}),
                },
                compatibility_status=res.get("status", CompatibilityStatus.MANUAL.value),
                warnings=res.get("warnings", []),
                translated_sql=stmts[0] if stmts else None,
                dependencies=[f"{source_db}.{schema_part}"],
            )
            created.append(obj)

        db.add_all(created)
        migration.status = MigrationStatus.PLANNING.value
        migration.current_step = 3
        db.add(
            ExecutionLog(
                migration_id=migration.id,
                step=3,
                level="INFO",
                message=f"AutoMapper analyzed {len(created)} canonical objects for {pathway.pathway_id}.",
            )
        )
        db.commit()
        return created
