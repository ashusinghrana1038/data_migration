"""PostgreSQL ORM models for Control Plane and Metadata Plane state."""

from __future__ import annotations

import enum
import uuid
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import JSON, Boolean, DateTime, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _new_uuid() -> str:
    return str(uuid.uuid4())


class Base(DeclarativeBase):
    """Declarative base for all platform tables."""


class MigrationStatus(str, enum.Enum):
    CREATED = "CREATED"
    DISCOVERING = "DISCOVERING"
    PLANNING = "PLANNING"
    APPROVED = "APPROVED"
    RUNNING = "RUNNING"
    VALIDATING = "VALIDATING"
    COMPLETED = "COMPLETED"
    FAILED = "FAILED"
    CANCELLED = "CANCELLED"


class CompatibilityStatus(str, enum.Enum):
    EXACT = "Exact"
    CONVERTED = "Converted"
    UNSUPPORTED = "Unsupported"
    MANUAL = "MANUAL"


class PartitionStatus(str, enum.Enum):
    PENDING = "PENDING"
    EXTRACTED = "EXTRACTED"
    STAGED = "STAGED"
    LOADED = "LOADED"
    FAILED = "FAILED"


class ValidationStatus(str, enum.Enum):
    PASS = "PASS"
    FAIL = "FAIL"


class Migration(Base):
    """Step 1 configuration and overall lifecycle state."""

    __tablename__ = "migrations"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_new_uuid)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    source_type: Mapped[str] = mapped_column(String(64), nullable=False)
    destination_type: Mapped[str] = mapped_column(String(64), nullable=False)
    source_config: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)
    destination_config: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)
    scope: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)
    migration_type: Mapped[str] = mapped_column(String(32), nullable=False, default="full")
    migrate_schema: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    migrate_data: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    cloud_target: Mapped[str] = mapped_column(String(32), nullable=False, default="azure")
    template_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    source_connection_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    destination_connection_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default=MigrationStatus.CREATED.value)
    current_step: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=_utcnow)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=_utcnow, onupdate=_utcnow
    )

    snapshots: Mapped[list[DiscoverySnapshot]] = relationship(
        back_populates="migration", cascade="all, delete-orphan"
    )
    canonical_objects: Mapped[list[CanonicalObject]] = relationship(
        back_populates="migration", cascade="all, delete-orphan"
    )
    plans: Mapped[list[MigrationPlan]] = relationship(
        back_populates="migration", cascade="all, delete-orphan"
    )
    partitions: Mapped[list[PartitionManifest]] = relationship(
        back_populates="migration", cascade="all, delete-orphan"
    )
    validations: Mapped[list[ValidationResult]] = relationship(
        back_populates="migration", cascade="all, delete-orphan"
    )
    logs: Mapped[list[ExecutionLog]] = relationship(
        back_populates="migration", cascade="all, delete-orphan"
    )
    waves: Mapped[list[MigrationWave]] = relationship(
        back_populates="migration", cascade="all, delete-orphan"
    )


class DiscoverySnapshot(Base):
    """Step 2 captured source and destination catalog snapshots."""

    __tablename__ = "discovery_snapshots"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_new_uuid)
    migration_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("migrations.id", ondelete="CASCADE"), nullable=False, index=True
    )
    side: Mapped[str] = mapped_column(String(16), nullable=False)  # source | destination
    raw_metadata: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)
    capabilities: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)
    captured_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=_utcnow)

    migration: Mapped[Migration] = relationship(back_populates="snapshots")


class CanonicalObject(Base):
    """Step 3 normalized metadata, target mappings, and compatibility outcomes."""

    __tablename__ = "canonical_objects"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_new_uuid)
    migration_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("migrations.id", ondelete="CASCADE"), nullable=False, index=True
    )
    object_type: Mapped[str] = mapped_column(String(32), nullable=False)  # schema | table | view | constraint
    source_fqn: Mapped[str] = mapped_column(String(512), nullable=False)
    target_fqn: Mapped[str] = mapped_column(String(512), nullable=False)
    source_schema: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)
    target_schema: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)
    compatibility_status: Mapped[str] = mapped_column(
        String(32), nullable=False, default=CompatibilityStatus.EXACT.value
    )
    warnings: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)
    translated_sql: Mapped[str | None] = mapped_column(Text, nullable=True)
    dependencies: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)
    excluded: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)

    migration: Mapped[Migration] = relationship(back_populates="canonical_objects")


class MigrationPlan(Base):
    """Step 4 versioned, immutable execution plan."""

    __tablename__ = "migration_plans"
    __table_args__ = (UniqueConstraint("migration_id", "version", name="uq_plan_migration_version"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_new_uuid)
    migration_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("migrations.id", ondelete="CASCADE"), nullable=False, index=True
    )
    version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    execution_steps: Mapped[list[dict[str, Any]]] = mapped_column(JSON, nullable=False, default=list)
    partition_strategies: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)
    is_approved: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    approved_by: Mapped[str | None] = mapped_column(String(128), nullable=True)
    approved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=_utcnow)

    migration: Mapped[Migration] = relationship(back_populates="plans")


class PartitionManifest(Base):
    """Steps 6–8 partition-level manifest ledger for idempotent retries."""

    __tablename__ = "partition_manifests"
    __table_args__ = (
        UniqueConstraint("plan_id", "table_fqn", "partition_index", name="uq_partition_plan_table_idx"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_new_uuid)
    migration_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("migrations.id", ondelete="CASCADE"), nullable=False, index=True
    )
    plan_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("migration_plans.id", ondelete="CASCADE"), nullable=False, index=True
    )
    table_fqn: Mapped[str] = mapped_column(String(512), nullable=False)
    partition_index: Mapped[int] = mapped_column(Integer, nullable=False)
    range_start: Mapped[str | None] = mapped_column(String(256), nullable=True)
    range_end: Mapped[str | None] = mapped_column(String(256), nullable=True)
    staging_uri: Mapped[str | None] = mapped_column(String(1024), nullable=True)
    checksum: Mapped[str | None] = mapped_column(String(128), nullable=True)
    row_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default=PartitionStatus.PENDING.value)
    retry_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=_utcnow, onupdate=_utcnow
    )

    migration: Mapped[Migration] = relationship(back_populates="partitions")


class ValidationResult(Base):
    """Step 10 deterministic validation and reconciliation evidence."""

    __tablename__ = "validation_results"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_new_uuid)
    migration_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("migrations.id", ondelete="CASCADE"), nullable=False, index=True
    )
    table_fqn: Mapped[str] = mapped_column(String(512), nullable=False)
    check_type: Mapped[str] = mapped_column(String(64), nullable=False)
    source_value: Mapped[str | None] = mapped_column(Text, nullable=True)
    target_value: Mapped[str | None] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(String(16), nullable=False, default=ValidationStatus.PASS.value)
    details: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)
    checked_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=_utcnow)

    migration: Mapped[Migration] = relationship(back_populates="validations")


class ExecutionLog(Base):
    """Step 11 audit trail and structured execution logs."""

    __tablename__ = "execution_logs"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_new_uuid)
    migration_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("migrations.id", ondelete="CASCADE"), nullable=False, index=True
    )
    step: Mapped[int] = mapped_column(Integer, nullable=False)
    table_fqn: Mapped[str | None] = mapped_column(String(512), nullable=True)
    level: Mapped[str] = mapped_column(String(16), nullable=False, default="INFO")
    message: Mapped[str] = mapped_column(Text, nullable=False)
    details: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=_utcnow)

    migration: Mapped[Migration] = relationship(back_populates="logs")


class DatatypeTemplate(Base):
    """Knowledge Base reusable per-pathway datatype conversion template."""

    __tablename__ = "datatype_templates"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_new_uuid)
    pathway_id: Mapped[str] = mapped_column(String(128), nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    is_default: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    rules: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=_utcnow)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=_utcnow, onupdate=_utcnow
    )


class MigrationWave(Base):
    """Pilot and dependency-ordered execution waves."""

    __tablename__ = "migration_waves"
    __table_args__ = (
        UniqueConstraint("migration_id", "wave_number", name="uq_wave_migration_number"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_new_uuid)
    migration_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("migrations.id", ondelete="CASCADE"), nullable=False, index=True
    )
    plan_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("migration_plans.id", ondelete="CASCADE"), nullable=False
    )
    wave_number: Mapped[int] = mapped_column(Integer, nullable=False)
    name: Mapped[str] = mapped_column(String(128), nullable=False)
    tables: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="PENDING")
    approved_by: Mapped[str | None] = mapped_column(String(128), nullable=True)
    approved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=_utcnow)

    migration: Mapped[Migration] = relationship(back_populates="waves")


class CdcCheckpoint(Base):
    """Per-table CDC watermark / offset checkpoint (pluggable for watermark, stream, or kafka)."""

    __tablename__ = "cdc_checkpoints"
    __table_args__ = (
        UniqueConstraint("migration_id", "table_fqn", name="uq_cdc_migration_table"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_new_uuid)
    migration_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("migrations.id", ondelete="CASCADE"), nullable=False, index=True
    )
    table_fqn: Mapped[str] = mapped_column(String(512), nullable=False)
    provider_type: Mapped[str] = mapped_column(String(32), nullable=False, default="watermark")
    watermark_column: Mapped[str | None] = mapped_column(String(128), nullable=True)
    last_offset_or_watermark: Mapped[str | None] = mapped_column(String(256), nullable=True)
    last_synced_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    rows_upserted: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    rows_deleted: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="PENDING")


class DataQualityRule(Base):
    """Per-table Data Quality rule evaluated during PySpark staging/load."""

    __tablename__ = "data_quality_rules"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_new_uuid)
    migration_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("migrations.id", ondelete="CASCADE"), nullable=False, index=True
    )
    table_fqn: Mapped[str] = mapped_column(String(512), nullable=False)
    column_name: Mapped[str] = mapped_column(String(256), nullable=False)
    rule_type: Mapped[str] = mapped_column(String(64), nullable=False)  # NOT_NULL, REGEX, RANGE, ALLOWED_VALUES
    params: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)
    action: Mapped[str] = mapped_column(String(32), nullable=False, default="QUARANTINE")  # QUARANTINE, WARN
    enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=_utcnow)


class QuarantineRecord(Base):
    """Tracks rows isolated into the Quarantine Zone during execution."""

    __tablename__ = "quarantine_records"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_new_uuid)
    migration_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("migrations.id", ondelete="CASCADE"), nullable=False, index=True
    )
    table_fqn: Mapped[str] = mapped_column(String(512), nullable=False)
    rows_read: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    good_rows: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    bad_rows: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    quarantine_uri: Mapped[str | None] = mapped_column(String(1024), nullable=True)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="HELD")  # HELD, PROMOTED, DISCARDED
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=_utcnow)


class ConnectorConnection(Base):
    """Named, reusable source/destination connector configurations persisted in DB."""

    __tablename__ = "connectors"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_new_uuid)
    name: Mapped[str] = mapped_column(String(128), nullable=False, unique=True, index=True)
    connector_type: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    role: Mapped[str] = mapped_column(String(32), nullable=False, default="source")  # source | destination | both
    cloud_target: Mapped[str] = mapped_column(String(32), nullable=False, default="azure")
    config: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)
    source_origin: Mapped[str] = mapped_column(String(32), nullable=False, default="manual")  # env | manual
    last_status: Mapped[str | None] = mapped_column(String(64), nullable=True)
    last_error: Mapped[str | None] = mapped_column(Text, nullable=True)
    last_tested_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=_utcnow)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=_utcnow, onupdate=_utcnow
    )
