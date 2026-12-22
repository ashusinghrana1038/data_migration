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
        source_db = (raw_metadata.get("databases") or ["default"])[0]
        is_snowflake_target = (migration.destination_type or "").lower() == "snowflake"
        created: list[CanonicalObject] = []

        # 1. Schemas
        for schema_name in raw_metadata.get("schemas", []):
            target_schema_name = (
                schema_name.upper()
                if is_snowflake_target
                else f"{source_db.lower()}__{schema_name.lower()}"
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
        for tbl in raw_metadata.get("tables", []):
            src_fqn = tbl["fqn"]
            parts = src_fqn.split(".")
            db_part = parts[0] if len(parts) >= 3 else source_db
            schema_part = parts[1] if len(parts) >= 2 else "default"
            table_part = parts[-1]
            target_schema_name = (
                schema_part.upper()
                if is_snowflake_target
                else f"{db_part.lower()}__{schema_part.lower()}"
            )
            tgt_fqn = f"{target_catalog}.{target_schema_name}.{table_part.upper() if is_snowflake_target else table_part.lower()}"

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
            )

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
            target_schema_name = (
                schema_part.upper()
                if is_snowflake_target
                else f"{db_part.lower()}__{schema_part.lower()}"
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
