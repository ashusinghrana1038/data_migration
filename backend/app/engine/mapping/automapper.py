"""AutoMapper: automated mapping recommendations, confidence scoring, and metadata-only PII detection."""

from __future__ import annotations

import re
from typing import Any

from backend.app.db.models import CompatibilityStatus

_HASH_PII_PATTERNS = re.compile(
    r"(email|e_mail|phone|mobile|cell|ssn|social_security|pan|aadhaar|aadhar|passport|tax_id|license)",
    re.IGNORECASE,
)
_REDACT_PII_PATTERNS = re.compile(
    r"(credit_card|card_number|cvv|cvc|iban|bank_account|password|secret|pin|address|street|dob|birth_date)",
    re.IGNORECASE,
)


def detect_pii(column_name: str) -> tuple[bool, str | None]:
    """Inspect column name metadata (never raw data) and return (is_pii, suggested_masking)."""
    if _REDACT_PII_PATTERNS.search(column_name):
        return True, "redact"
    if _HASH_PII_PATTERNS.search(column_name):
        return True, "hash"
    return False, None


_TYPE_CONFIDENCE: dict[str, tuple[float, str]] = {
    "BOOLEAN": (0.99, "Exact type match"),
    "BOOL": (0.99, "Exact type match"),
    "DATE": (0.99, "Exact type match"),
    "DECIMAL": (0.98, "Precision and scale preserved"),
    "NUMERIC": (0.98, "Precision and scale preserved"),
    "NUMBER": (0.98, "Precision and scale preserved"),
    "INT": (0.97, "Snowflake integer is NUMBER(38,0): DECIMAL(38,0) preserves every value"),
    "INTEGER": (0.97, "Snowflake integer is NUMBER(38,0): DECIMAL(38,0) preserves every value"),
    "BIGINT": (0.97, "Exact integer precision preserved"),
    "SMALLINT": (0.97, "Exact integer precision preserved"),
    "TINYINT": (0.97, "Exact integer precision preserved"),
    "DOUBLE": (0.97, "IEEE double on both sides"),
    "FLOAT": (0.97, "IEEE double on both sides"),
    "FLOAT4": (0.97, "IEEE float preserved"),
    "FLOAT8": (0.97, "IEEE double on both sides"),
    "REAL": (0.97, "IEEE float preserved"),
    "VARCHAR": (0.96, "Text maps to STRING (no length limit in Databricks)"),
    "CHAR": (0.96, "Text maps to STRING (no length limit in Databricks)"),
    "CHARACTER": (0.96, "Text maps to STRING (no length limit in Databricks)"),
    "TEXT": (0.96, "Text maps to STRING (no length limit in Databricks)"),
    "STRING": (0.96, "Text maps to STRING (no length limit in Databricks)"),
    "BINARY": (0.95, "Exact type match"),
    "VARBINARY": (0.95, "Exact type match"),
    "TIMESTAMP_NTZ": (0.95, "Wall-clock timestamp preserved as TIMESTAMP_NTZ"),
    "DATETIME": (0.95, "Wall-clock timestamp preserved as TIMESTAMP_NTZ"),
    "TIMESTAMP_LTZ": (0.88, "Converted to a UTC instant; display depends on session time zone"),
    "TIMESTAMP_TZ": (0.85, "Stored as a UTC instant; original offset kept in a companion column"),
    "TIMESTAMP": (0.88, "Converted to a UTC instant; display depends on session time zone"),
    "VARIANT": (0.75, "Semi-structured value stored as JSON text; queries need from_json / ':' paths"),
    "OBJECT": (0.75, "Semi-structured value stored as JSON text; queries need from_json / ':' paths"),
    "ARRAY": (0.75, "Semi-structured value stored as JSON text; queries need from_json / ':' paths"),
    "JSON": (0.75, "Semi-structured value stored as JSON text; queries need from_json / ':' paths"),
    "TIME": (0.70, "No TIME type in Databricks; stored as STRING"),
    "GEOGRAPHY": (0.55, "Stored as WKT text; spatial semantics must be re-implemented"),
    "GEOMETRY": (0.55, "Stored as WKT text; spatial semantics must be re-implemented"),
}


def confidence_for_column(status: str, source_type: str = "") -> tuple[float, str | None]:
    """Return (confidence, reason) for a column based on its source_type and compatibility_status."""
    if status == CompatibilityStatus.UNSUPPORTED.value:
        return 0.0, "No Databricks equivalent: exclude the column or keep the table blocked"
    base_type = (source_type or "").split("(")[0].strip().upper()
    if base_type in _TYPE_CONFIDENCE:
        return _TYPE_CONFIDENCE[base_type]
    if status == CompatibilityStatus.EXACT.value:
        return 1.0, "Exact type match"
    if status == CompatibilityStatus.CONVERTED.value:
        return 0.85, "Converted to compatible target type"
    return 0.0, "Unsupported type"


def confidence_for_status(status: str) -> float:
    """Return mapping confidence score (0.0 to 1.0) for a compatibility status."""
    conf, _ = confidence_for_column(status)
    return conf


class AutoMapper:
    """Generates enriched table/column mapping recommendations from Knowledge Base rules."""

    def enrich_columns(
        self,
        mapped_columns: list[dict[str, Any]],
    ) -> tuple[list[dict[str, Any]], float, dict[str, str]]:
        """Attach confidence scores and PII masking suggestions to mapped columns.

        Returns (enriched_columns, avg_confidence, suggested_masking_rules).
        """
        enriched: list[dict[str, Any]] = []
        masking_rules: dict[str, str] = {}
        confidences: list[float] = []

        for col in mapped_columns:
            conf, reason = confidence_for_column(
                col["compatibility_status"],
                col.get("source_type", ""),
            )
            is_pii, suggested_mask = detect_pii(col["name"])
            confidences.append(conf)
            if is_pii and suggested_mask:
                masking_rules[col["name"]] = suggested_mask

            enriched.append(
                {
                    **col,
                    "confidence": conf,
                    "confidence_reason": reason,
                    "pii_detected": is_pii,
                    "suggested_masking": suggested_mask,
                }
            )

        avg_conf = round(sum(confidences) / len(confidences), 2) if confidences else 1.0
        return enriched, avg_conf, masking_rules
