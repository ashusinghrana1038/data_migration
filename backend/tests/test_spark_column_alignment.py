from __future__ import annotations

import pytest

from backend.processing.spark_jobs.transforms import find_matching_column


def test_find_matching_column_ignores_case() -> None:
    assert find_matching_column("CUSTOMER_ID", ["customer_id", "email"]) == "customer_id"
    assert find_matching_column("customer_id", ["CUSTOMER_ID", "EMAIL"]) == "CUSTOMER_ID"


def test_find_matching_column_returns_none_when_missing() -> None:
    assert find_matching_column("CUSTOMER_ID", ["EMAIL"]) is None


def test_find_matching_column_rejects_case_ambiguous_names() -> None:
    with pytest.raises(ValueError, match="Ambiguous source columns"):
        find_matching_column("customer_id", ["CUSTOMER_ID", "customer_id"])
