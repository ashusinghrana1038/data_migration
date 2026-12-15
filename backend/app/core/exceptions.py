"""Typed domain exceptions mapped to HTTP status codes."""

from __future__ import annotations


class PlatformError(Exception):
    """Base exception for all DEP Migrator Accelerator errors."""

    status_code: int = 500
    error_code: str = "INTERNAL_ERROR"

    def __init__(self, message: str, *, details: dict | None = None) -> None:
        super().__init__(message)
        self.message = message
        self.details = details or {}


class NotFoundError(PlatformError):
    status_code = 404
    error_code = "NOT_FOUND"


class ValidationError(PlatformError):
    status_code = 422
    error_code = "VALIDATION_ERROR"


class ConflictError(PlatformError):
    status_code = 409
    error_code = "CONFLICT"


class ConfigurationError(PlatformError):
    status_code = 400
    error_code = "CONFIGURATION_ERROR"


class ConnectorError(PlatformError):
    status_code = 502
    error_code = "CONNECTOR_ERROR"


class SecretResolutionError(PlatformError):
    status_code = 400
    error_code = "SECRET_RESOLUTION_ERROR"
