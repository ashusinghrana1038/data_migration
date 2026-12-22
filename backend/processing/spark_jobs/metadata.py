"""Deferred metadata DDL execution helper for PySpark migration jobs."""

from __future__ import annotations

import logging
from typing import Any

log = logging.getLogger("dep_migrator_spark")


def apply_deferred_metadata(
    spark: Any,
    deferred_metadata: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """Execute deferred DDL statements (views, functions, procedures, constraints) on Spark."""
    metadata_results: list[dict[str, Any]] = []
    for meta in deferred_metadata:
        stmts = meta.get("statements") or []
        target_fqn = meta.get("target_fqn") or meta.get("source_fqn")
        obj_type = meta.get("object_type", "object")
        try:
            for stmt in stmts:
                if stmt and stmt.strip():
                    spark.sql(stmt)
            log.info("Applied %s metadata: %s", obj_type, target_fqn)
            metadata_results.append(
                {
                    "object_type": obj_type,
                    "source_fqn": meta.get("source_fqn"),
                    "target_fqn": target_fqn,
                    "status": "SUCCEEDED",
                }
            )
        except Exception as exc:
            log.error("Failed metadata %s (%s): %s", target_fqn, obj_type, exc)
            metadata_results.append(
                {
                    "object_type": obj_type,
                    "source_fqn": meta.get("source_fqn"),
                    "target_fqn": target_fqn,
                    "status": "FAILED",
                    "error": str(exc),
                }
            )
    return metadata_results
