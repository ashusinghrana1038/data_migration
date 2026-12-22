"""Column normalization and casting transforms for PySpark migration jobs."""

from __future__ import annotations

from typing import Any


def apply_column_transforms(df: Any, column_mappings: list[dict[str, Any]]) -> Any:
    """Normalize column casing and apply target type casts in PySpark."""
    from pyspark.sql import functions as F

    df = df.toDF(*[c.lower() for c in df.columns])

    for col_spec in column_mappings:
        col_name = col_spec["name"].lower()
        target_type = col_spec.get("spark_type") or col_spec.get("target_type")
        if col_name in df.columns and target_type:
            df = df.withColumn(col_name, F.col(col_name).cast(target_type))
    return df
