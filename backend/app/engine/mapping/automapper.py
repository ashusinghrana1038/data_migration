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


def confidence_for_status(status: str) -> float:
    """Return mapping confidence score (0.0 to 1.0) for a compatibility status."""
    if status == CompatibilityStatus.EXACT.value:
        return 1.0
    if status == CompatibilityStatus.CONVERTED.value:
        return 0.85
    return 0.0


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
            conf = confidence_for_status(col["compatibility_status"])
            is_pii, suggested_mask = detect_pii(col["name"])
            confidences.append(conf)
            if is_pii and suggested_mask:
                masking_rules[col["name"]] = suggested_mask

            enriched.append(
                {
                    **col,
                    "confidence": conf,
                    "pii_detected": is_pii,
                    "suggested_masking": suggested_mask,
                }
            )

        avg_conf = round(sum(confidences) / len(confidences), 2) if confidences else 1.0
        return enriched, avg_conf, masking_rules
