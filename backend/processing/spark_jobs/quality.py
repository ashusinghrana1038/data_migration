"""Data Quality rule evaluation and quarantine splitting for PySpark migration jobs."""

from __future__ import annotations

from typing import Any


def apply_quality_rules(df: Any, dq_rules: list[dict[str, Any]]) -> tuple[Any, Any]:
    """Split DataFrame into (good_df, bad_df) based on active DataQualityRules."""
    if not dq_rules:
        return df, None
    from pyspark.sql import functions as F

    good_cond = F.lit(True)
    helper_cols: list[str] = []
    for idx, r in enumerate(dq_rules):
        if r.get("action", "QUARANTINE").upper() not in {"QUARANTINE", "ERROR"}:
            continue
        col_name = str(r.get("column_name", "")).lower()
        if col_name not in df.columns:
            continue
        rtype = r.get("rule_type", "").upper()
        params = r.get("params") or {}
        c = F.col(col_name)
        if rtype == "NOT_NULL":
            good_cond = good_cond & c.isNotNull()
        elif rtype == "REGEX" and params.get("pattern"):
            good_cond = good_cond & (c.isNull() | c.cast("string").rlike(str(params["pattern"])))
        elif rtype == "RANGE":
            if params.get("min") is not None:
                good_cond = good_cond & (c.isNull() | (c >= params["min"]))
            if params.get("max") is not None:
                good_cond = good_cond & (c.isNull() | (c <= params["max"]))
        elif rtype in {"ALLOWED_VALUES", "ACCEPTED_VALUES"} and isinstance(params.get("values"), list):
            good_cond = good_cond & (c.isNull() | c.isin(params["values"]))
        elif rtype == "MAX_LENGTH" and params.get("max_length") is not None:
            good_cond = good_cond & (c.isNull() | (F.length(c.cast("string")) <= int(params["max_length"])))
        elif rtype == "UNIQUE":
            from pyspark.sql.window import Window

            helper_col = f"__dq_uniq_{idx}"
            df = df.withColumn(helper_col, F.count("*").over(Window.partitionBy(col_name)))
            helper_cols.append(helper_col)
            good_cond = good_cond & (c.isNull() | (F.col(helper_col) == 1))

    good_df = df.filter(good_cond)
    bad_df = df.filter(~good_cond)
    if helper_cols:
        good_df = good_df.drop(*helper_cols)
        bad_df = bad_df.drop(*helper_cols)
    return good_df, bad_df
