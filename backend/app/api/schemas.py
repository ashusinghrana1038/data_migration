"""Pydantic request and response schemas for the Control Plane API."""

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field


class MigrationCreateRequest(BaseModel):
    name: str = Field(..., min_length=1, max_length=200)
    source_type: str = Field(..., min_length=1, max_length=64)
    destination_type: str = Field(..., min_length=1, max_length=64)
    source_config: dict[str, Any] = Field(default_factory=dict)
    destination_config: dict[str, Any] = Field(default_factory=dict)
    scope: dict[str, Any] = Field(default_factory=dict)
    migration_type: Literal["full", "incremental"] = "full"
    migrate_schema: bool = True
    migrate_data: bool = True
    cloud_target: Literal["aws", "azure"] = "azure"
    template_id: str | None = None
    source_connection_id: str | None = None
    destination_connection_id: str | None = None
    auto_prepare: bool = False


class MigrationUpdateRequest(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    source_config: dict[str, Any] | None = None
    destination_config: dict[str, Any] | None = None
    source_connection_id: str | None = None
    destination_connection_id: str | None = None
    scope: dict[str, Any] | None = None
    migration_type: Literal["full", "incremental"] | None = None
    migrate_schema: bool | None = None
    migrate_data: bool | None = None
    cloud_target: Literal["aws", "azure"] | None = None


class MigrationResponse(BaseModel):
    id: str
    name: str
    source_type: str
    destination_type: str
    source_config: dict[str, Any]
    destination_config: dict[str, Any]
    scope: dict[str, Any]
    migration_type: str
    migrate_schema: bool
    migrate_data: bool
    cloud_target: str
    template_id: str | None = None
    source_connection_id: str | None = None
    destination_connection_id: str | None = None
    status: str
    current_step: int
    error_message: str | None = None
    created_at: datetime
    updated_at: datetime


class CanonicalObjectOverrideRequest(BaseModel):
    target_fqn: str | None = None
    target_schema: dict[str, Any] | None = None
    translated_sql: str | None = None
    excluded: bool | None = None


class PlanApproveRequest(BaseModel):
    approved_by: str = Field(..., min_length=1, max_length=128)
    auto_execute: bool = True


class DatatypeTemplateCreateRequest(BaseModel):
    pathway_id: str = Field(..., min_length=1, max_length=128)
    name: str = Field(..., min_length=1, max_length=200)
    description: str | None = None
    base_template_id: str | None = None
    rules: dict[str, Any] = Field(default_factory=dict)


class DatatypeTemplateUpdateRequest(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    description: str | None = None
    rules: dict[str, Any] | None = None


class ApplyTemplateRequest(BaseModel):
    template_id: str | None = None


class WaveApproveRequest(BaseModel):
    approved_by: str = Field(..., min_length=1, max_length=128)
    auto_execute: bool = False


class ActionAcceptedResponse(BaseModel):
    migration_id: str
    status: str
    message: str
    details: dict[str, Any] = Field(default_factory=dict)


class ConnectorCreateRequest(BaseModel):
    name: str = Field(..., min_length=1, max_length=128)
    connector_type: str = Field(..., min_length=1, max_length=64)
    role: Literal["source", "destination", "both"] = "source"
    cloud_target: Literal["aws", "azure"] = "azure"
    config: dict[str, Any] = Field(default_factory=dict)
    source_origin: Literal["env", "manual"] = "manual"


class ConnectorUpdateRequest(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=128)
    connector_type: str | None = Field(default=None, min_length=1, max_length=64)
    role: Literal["source", "destination", "both"] | None = None
    cloud_target: Literal["aws", "azure"] | None = None
    config: dict[str, Any] | None = None


class ConnectorResponse(BaseModel):
    id: str
    name: str
    connector_type: str
    role: str
    cloud_target: str
    config: dict[str, Any]
    source_origin: str
    has_secret: bool = False
    secret_mode: str = "none"
    last_status: str | None = None
    last_error: str | None = None
    last_tested_at: datetime | None = None
    created_at: datetime
    updated_at: datetime
