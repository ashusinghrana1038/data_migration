"""Column normalization and casting transforms for PySpark migration jobs."""

from __future__ import annotations

from typing import Any


def find_matching_column(target_name: str, source_columns: list[str]) -> str | None:
    """Return the source field matching a target name without regard to casing."""
    matches = [name for name in source_columns if name.casefold() == target_name.casefold()]
    if len(matches) > 1:
        raise ValueError(
            f"Ambiguous source columns for target field {target_name!r}: {matches}"
        )
    return matches[0] if matches else None


def apply_column_transforms(df: Any, column_mappings: list[dict[str, Any]]) -> Any:
    """Normalize column casing and apply target type casts in PySpark."""
    from pyspark.sql import functions as F

    df = df.toDF(*[c.lower() for c in df.columns])

    for col_spec in column_mappings:
        col_name = find_matching_column(str(col_spec["name"]), df.columns)
        target_type = col_spec.get("spark_type") or col_spec.get("target_type")
        if col_name in df.columns and target_type:
            df = df.withColumn(col_name, F.col(col_name).cast(target_type))
    return df
