"""Secret reference validation, encryption for DB-stored credentials, and resolution.

Raw secrets are never returned by APIs.
Connection configs use explicit secret references:
  - env:<VAR_NAME>
  - kv:<AZURE_KEY_VAULT_SECRET_NAME>
  - sm:<AWS_SECRETS_MANAGER_SECRET_ID>
  - enc:<FERNET_CIPHERTEXT> (internal encrypted credential stored via Connectors UI)
"""

from __future__ import annotations

import base64
import hashlib
import os
from pathlib import Path
from typing import Any, Protocol

from cryptography.fernet import Fernet, InvalidToken

from backend.app.core.exceptions import SecretResolutionError, ValidationError

ALLOWED_SECRET_PREFIXES = ("env:", "kv:", "sm:")
ENCRYPTED_SECRET_PREFIX = "enc:"
SENSITIVE_KEYS = {"password", "secret", "token", "private_key", "api_key", "connection_string"}


class SecretsProvider(Protocol):
    """Protocol implemented by cloud secret adapters."""

    def get_secret(self, reference: str) -> str: ...


def _get_fernet() -> Fernet:
    """Return a Fernet cipher using DEP_SECRET_ENCRYPTION_KEY or a stable local key."""
    seed = os.environ.get("DEP_SECRET_ENCRYPTION_KEY") or f"{Path(__file__).resolve().parents[2]}:dep-migrator"
    digest = hashlib.sha256(seed.encode("utf-8")).digest()
    return Fernet(base64.urlsafe_b64encode(digest))


def encrypt_secret(value: str) -> str:
    """Encrypt a plaintext credential into an `enc:` token if not already a reference."""
    if value.startswith(ALLOWED_SECRET_PREFIXES) or value.startswith(ENCRYPTED_SECRET_PREFIX):
        return value
    token = _get_fernet().encrypt(value.encode("utf-8")).decode("ascii")
    return f"{ENCRYPTED_SECRET_PREFIX}{token}"


def decrypt_secret(reference: str) -> str:
    """Decrypt an `enc:` credential back to its plaintext value."""
    if not reference.startswith(ENCRYPTED_SECRET_PREFIX):
        raise SecretResolutionError("Expected an encrypted secret reference.")
    ciphertext = reference[len(ENCRYPTED_SECRET_PREFIX) :].encode("ascii")
    try:
        return _get_fernet().decrypt(ciphertext).decode("utf-8")
    except InvalidToken as exc:
        raise SecretResolutionError("Failed to decrypt stored credential.") from exc


def protect_config_secrets(
    config: dict[str, Any], existing_config: dict[str, Any] | None = None
) -> dict[str, Any]:
    """Encrypt any plaintext sensitive fields in config while keeping secret references intact.

    When updating (`existing_config` provided), blank or `***REDACTED***` sensitive values
    preserve the previously stored credential.
    """
    existing = existing_config or {}
    protected: dict[str, Any] = {}
    for key, value in config.items():
        if isinstance(value, dict):
            prev_sub = existing.get(key) if isinstance(existing.get(key), dict) else None
            protected[key] = protect_config_secrets(value, prev_sub)
        elif key.lower() in SENSITIVE_KEYS:
            if value is None or value == "" or value == "***REDACTED***":
                if key in existing and existing[key]:
                    protected[key] = existing[key]
            elif isinstance(value, str):
                protected[key] = encrypt_secret(value)
        else:
            protected[key] = value
    return protected


def validate_secret_references(
    config: dict[str, Any], *, allow_encrypted: bool = False
) -> None:
    """Reject any sensitive field that contains a plaintext secret instead of a reference."""
    prefixes = (
        ALLOWED_SECRET_PREFIXES + (ENCRYPTED_SECRET_PREFIX,)
        if allow_encrypted
        else ALLOWED_SECRET_PREFIXES
    )
    for key, value in config.items():
        if isinstance(value, dict):
            validate_secret_references(value, allow_encrypted=allow_encrypted)
        elif key.lower() in SENSITIVE_KEYS and value is not None:
            if not isinstance(value, str) or not value.startswith(prefixes):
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
    """Resolve a secret reference (env:, kv:, sm:, enc:) to its runtime value."""
    if not reference or not isinstance(reference, str):
        raise SecretResolutionError("Secret reference must be a non-empty string.")

    if reference.startswith(ENCRYPTED_SECRET_PREFIX):
        return decrypt_secret(reference)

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
