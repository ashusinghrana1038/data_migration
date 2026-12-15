"""Secret reference validation and resolution.

Raw secrets are never stored in PostgreSQL or returned by APIs.
Connection configs must use explicit secret references:
  - env:<VAR_NAME>
  - kv:<AZURE_KEY_VAULT_SECRET_NAME>
  - sm:<AWS_SECRETS_MANAGER_SECRET_ID>
"""

from __future__ import annotations

import os
from typing import Any, Protocol

from backend.app.core.exceptions import SecretResolutionError, ValidationError

ALLOWED_SECRET_PREFIXES = ("env:", "kv:", "sm:")
SENSITIVE_KEYS = {"password", "secret", "token", "private_key", "api_key", "connection_string"}


class SecretsProvider(Protocol):
    """Protocol implemented by cloud secret adapters."""

    def get_secret(self, reference: str) -> str: ...


def validate_secret_references(config: dict[str, Any]) -> None:
    """Reject any sensitive field that contains a plaintext secret instead of a reference."""
    for key, value in config.items():
        if isinstance(value, dict):
            validate_secret_references(value)
        elif key.lower() in SENSITIVE_KEYS and value is not None:
            if not isinstance(value, str) or not value.startswith(ALLOWED_SECRET_PREFIXES):
                raise ValidationError(
                    f"Field '{key}' must be a secret reference starting with one of "
                    f"{ALLOWED_SECRET_PREFIXES}, never a plaintext secret."
                )


def redact_config(config: dict[str, Any]) -> dict[str, Any]:
    """Return a copy of config safe for logging/API responses (references are kept, values redacted)."""
    redacted: dict[str, Any] = {}
    for key, value in config.items():
        if isinstance(value, dict):
            redacted[key] = redact_config(value)
        elif key.lower() in SENSITIVE_KEYS and isinstance(value, str):
            redacted[key] = value if value.startswith(ALLOWED_SECRET_PREFIXES) else "***REDACTED***"
        else:
            redacted[key] = value
    return redacted


def resolve_secret_reference(reference: str, cloud_provider: SecretsProvider | None = None) -> str:
    """Resolve a secret reference (env:, kv:, sm:) to its runtime value."""
    if not reference or not isinstance(reference, str):
        raise SecretResolutionError("Secret reference must be a non-empty string.")

    if reference.startswith("env:"):
        var_name = reference[len("env:") :].strip()
        value = os.environ.get(var_name)
        if value is None or value == "":
            raise SecretResolutionError(f"Environment variable '{var_name}' is not set.")
        return value

    if reference.startswith(("kv:", "sm:")):
        if cloud_provider is None:
            raise SecretResolutionError(
                f"Cannot resolve '{reference}': no cloud SecretsAdapter configured."
            )
        return cloud_provider.get_secret(reference)

    raise SecretResolutionError(
        f"Unsupported secret reference '{reference}'. Expected prefix: {ALLOWED_SECRET_PREFIXES}"
    )
