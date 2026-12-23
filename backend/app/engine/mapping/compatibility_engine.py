"""Step 3: Generic Metadata Analysis & Compatibility Mapping Engine."""

from __future__ import annotations

import re
import uuid
from collections.abc import Callable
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
from backend.app.pathways.base import PathwayProfile
from backend.app.pathways.registry import PathwayRegistry, get_pathway_registry


def _target_schema_name(
    source_db: str,
    source_schema: str,
    source_object_db: str,
    *,
    use_direct_schema: bool,
    is_snowflake_target: bool,
    configured_target_schema: str | None,
) -> str:
    """Resolve a destination namespace, prefixing cross-platform schemas when configured."""
    if configured_target_schema and configured_target_schema.strip():
        selected = configured_target_schema.strip()
        if use_direct_schema:
            return selected.upper() if is_snowflake_target else selected.lower()
        return f"{selected.lower()}__{source_schema.lower()}"
    if use_direct_schema:
        return source_schema.upper() if is_snowflake_target else source_schema.lower()
    return f"{source_object_db.lower() or source_db.lower()}__{source_schema.lower()}"


def _apply_code_object_target_namespace(
    converted: dict[str, Any],
    target_catalog: str,
    target_schema: str,
) -> dict[str, Any]:
    """Move a converted code object and its generated artifacts into the chosen namespace."""
    old_fqn = converted.get("target_fqn")
    if not old_fqn or converted.get("object_type") in {
        "primary_key",
        "foreign_key",
        "stream",
    }:
        return converted

    name = str(old_fqn).rsplit(".", 1)[-1]
    new_fqn = f"{target_catalog}.{target_schema}.{name}"
    converted["target_fqn"] = new_fqn

    def replace_fqn(value: Any) -> Any:
        if isinstance(value, str):
            return value.replace(str(old_fqn), new_fqn)
        if isinstance(value, list):
            return [replace_fqn(item) for item in value]
        if isinstance(value, dict):
            return {key: replace_fqn(item) for key, item in value.items()}
        return value

    converted["statements"] = replace_fqn(converted.get("statements", []))
    old_artifact_prefix = str(old_fqn).replace(".", "_")
    new_artifact_prefix = new_fqn.replace(".", "_")
    converted["artifacts"] = {
        key.replace(old_artifact_prefix, new_artifact_prefix): replace_fqn(value)
        for key, value in (converted.get("artifacts", {}) or {}).items()
    }
    return converted


def _tables_in_foreign_key_order(tables: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Place referenced tables before FK children while preserving discovery order otherwise."""
    by_fqn = {str(table.get("fqn", "")).upper(): table for table in tables}
    dependencies: dict[str, set[str]] = {fqn: set() for fqn in by_fqn}
    for fqn, table in by_fqn.items():
        for fk in table.get("foreign_keys", []) or []:
            parent_fqn = str(fk.get("ref_table", "")).upper()
            if parent_fqn in by_fqn and parent_fqn != fqn:
                dependencies[fqn].add(parent_fqn)

    ordered: list[dict[str, Any]] = []
    remaining = set(by_fqn)
    while remaining:
        ready = [fqn for fqn in by_fqn if fqn in remaining and not (dependencies[fqn] & remaining)]
        if not ready:
            # Cyclic FK graphs cannot be topologically ordered; retain source order for the cycle.
            ready = [fqn for fqn in by_fqn if fqn in remaining]
        for fqn in ready:
            ordered.append(by_fqn[fqn])
            remaining.remove(fqn)
    return ordered


class CompatibilityEngine:
    """Normalizes discovered metadata into CanonicalObjects using the AutoMapper AI agent."""

    def __init__(
        self,
        pathway_registry: PathwayRegistry | None = None,
        automapper: AutoMapper | None = None,
    ) -> None:
        self.pathway_registry = pathway_registry or get_pathway_registry()
        self.automapper = automapper or AutoMapper()

    def analyze(
        self,
        migration: Migration,
        raw_metadata: dict[str, Any],
        db: Session,
        on_object_mapped: Callable[[CanonicalObject], None] | None = None,
    ) -> list[CanonicalObject]:
        pathway: PathwayProfile = self.pathway_registry.get(
            migration.source_type, migration.destination_type
        )

        # Replace previous canonical objects if re-running discovery
        db.query(CanonicalObject).filter(CanonicalObject.migration_id == migration.id).delete()

        target_catalog = (
            migration.destination_config.get("database")
            or migration.destination_config.get("catalog")
            or "main"
        )
        configured_target_schema = migration.destination_config.get("schema")
        source_db = (raw_metadata.get("databases") or ["default"])[0]
        is_snowflake_target = (migration.destination_type or "").lower() == "snowflake"
        use_direct_schema = is_snowflake_target or (
            (migration.source_type or "").lower() == (migration.destination_type or "").lower()
        )
        created: list[CanonicalObject] = []
        mapped_target_types: dict[tuple[str, str], str] = {}

        # 1. Schemas
        for schema_name in raw_metadata.get("schemas", []):
            target_schema_name = _target_schema_name(
                source_db,
                schema_name,
                source_db,
                use_direct_schema=use_direct_schema,
                is_snowflake_target=is_snowflake_target,
                configured_target_schema=configured_target_schema,
            )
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

        # 2. Tables (mapped by AutoMapper AI Agent)
        for tbl in _tables_in_foreign_key_order(raw_metadata.get("tables", [])):
            src_fqn = tbl["fqn"]
            parts = src_fqn.split(".")
            db_part = parts[0] if len(parts) >= 3 else source_db
            schema_part = parts[1] if len(parts) >= 2 else "default"
            table_part = parts[-1]
            target_schema_name = _target_schema_name(
                source_db,
                schema_part,
                db_part,
                use_direct_schema=use_direct_schema,
                is_snowflake_target=is_snowflake_target,
                configured_target_schema=configured_target_schema,
            )
            tgt_fqn = f"{target_catalog}.{target_schema_name}.{table_part.upper() if is_snowflake_target else table_part.lower()}"

            related_column_mappings: list[dict[str, Any]] = []
            for fk in tbl.get("foreign_keys", []) or []:
                parent_fqn = str(fk.get("ref_table", ""))
                parent_column = str(fk.get("ref_column", ""))
                parent_type = mapped_target_types.get(
                    (parent_fqn.upper(), parent_column.upper())
                )
                if parent_type:
                    related_column_mappings.append(
                        {
                            "child_column": fk.get("column"),
                            "referenced_source_fqn": parent_fqn,
                            "referenced_column": parent_column,
                            "required_target_type": parent_type,
                        }
                    )

            (
                enriched_cols,
                avg_conf,
                overall_status,
                tbl_warnings,
                table_reasoning,
            ) = self.automapper.map_table(
                source_system=migration.source_type,
                destination_system=migration.destination_type,
                source_fqn=src_fqn,
                target_fqn=tgt_fqn,
                source_columns=tbl.get("columns", []),
                related_column_mappings=related_column_mappings,
            )

            for mapped_col in enriched_cols:
                target_type = mapped_col.get("target_type")
                if target_type:
                    mapped_target_types[(src_fqn.upper(), str(mapped_col.get("name", "")).upper())] = str(target_type)

            obj = CanonicalObject(
                id=str(uuid.uuid4()),
                migration_id=migration.id,
                object_type="table",
                source_fqn=src_fqn,
                target_fqn=tgt_fqn,
                source_schema=tbl,
                target_schema={
                    "columns": enriched_cols,
                    "row_count": tbl.get("row_count", 0),
                    "confidence": avg_conf,
                    "table_reasoning": table_reasoning,
                },
                compatibility_status=overall_status,
                warnings=sorted(set(tbl_warnings)),
                dependencies=[f"{source_db}.{schema_part}"],
            )
            created.append(obj)
            if on_object_mapped is not None:
                on_object_mapped(obj)

        # 3. Views
        table_fqn_map = {o.source_fqn: o.target_fqn for o in created if o.object_type == "table"}
        for view in raw_metadata.get("views", []):
            src_fqn = view["fqn"]
            parts = src_fqn.split(".")
            db_part = parts[0] if len(parts) >= 3 else source_db
            schema_part = parts[1] if len(parts) >= 2 else "default"
            view_part = parts[-1]
            target_schema_name = _target_schema_name(
                source_db,
                schema_part,
                db_part,
                use_direct_schema=use_direct_schema,
                is_snowflake_target=is_snowflake_target,
                configured_target_schema=configured_target_schema,
            )
            tgt_fqn = f"{target_catalog}.{target_schema_name}.{view_part.upper() if is_snowflake_target else view_part.lower()}"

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
            object_schema_name = _target_schema_name(
                source_db,
                schema_part,
                parts[0] if len(parts) >= 3 else source_db,
                use_direct_schema=use_direct_schema,
                is_snowflake_target=is_snowflake_target,
                configured_target_schema=configured_target_schema,
            )
            res = _apply_code_object_target_namespace(
                res, target_catalog, object_schema_name
            )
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
                compatibility_status=res.get("status", CompatibilityStatus.UNSUPPORTED.value),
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
