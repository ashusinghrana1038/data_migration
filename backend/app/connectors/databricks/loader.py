"""Databricks Delta Lake COPY INTO and MERGE SQL builders."""

from __future__ import annotations


def build_copy_into_delta_sql(target_fqn: str, staging_uri: str) -> str:
    """Build idempotent Databricks SQL COPY INTO statement for staged Parquet."""
    return (
        f"COPY INTO {target_fqn}\n"
        f"FROM '{staging_uri}'\n"
        f"FILEFORMAT = PARQUET\n"
        f"COPY_OPTIONS ('mergeSchema' = 'true')"
    )
