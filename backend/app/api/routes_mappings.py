"""Step 3: Table & Column Mappings (AutoMapper, overrides, KB templates)."""

from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from backend.app.api.schemas import (
    ApplyTemplateRequest,
    CanonicalObjectOverrideRequest,
)
from backend.app.core.exceptions import NotFoundError, ValidationError
from backend.app.db.models import (
    CanonicalObject,
    DatatypeTemplate,
    DiscoverySnapshot,
    Migration,
)
from backend.app.db.session import get_db
from backend.app.engine.mapping.compatibility_engine import CompatibilityEngine

router = APIRouter(prefix="/migrations/{migration_id}", tags=["Mappings"])


def _human_bytes(num: int) -> str:
    val = float(num)
    for unit in ("B", "KB", "MB", "GB", "TB"):
        if val < 1024 or unit == "TB":
            return f"{val:.1f} {unit}" if unit != "B" else f"{int(val)} B"
        val /= 1024
    return f"{num} B"


def _size_class(size_bytes: int) -> str:
    if size_bytes >= 10 * 1024**3:
        return "VERY_LARGE"
    if size_bytes >= 1024**3:
        return "LARGE"
    if size_bytes >= 100 * 1024**2:
        return "MEDIUM"
    return "SMALL"


@router.post("/mappings")
def run_automapper(migration_id: str, db: Session = Depends(get_db)) -> dict:
    """Run Step 3 AutoMapper + CompatibilityEngine across all tables, views & code objects."""
    migration = db.get(Migration, migration_id)
    if migration is None:
        raise NotFoundError(f"Migration '{migration_id}' not found.")
    snap = (
        db.query(DiscoverySnapshot)
        .filter(DiscoverySnapshot.migration_id == migration_id, DiscoverySnapshot.side == "source")
        .order_by(DiscoverySnapshot.captured_at.desc())
        .first()
    )
    if snap is None:
        raise NotFoundError("Run discovery before running AutoMapper.")

    objects = CompatibilityEngine().analyze(migration, snap.raw_metadata, db)
    tables = [o for o in objects if o.object_type == "table"]
    pii_columns = {
        o.source_fqn: o.target_schema.get("pii_columns", [])
        for o in tables
        if o.target_schema.get("pii_columns")
    }
    return {
        "migration_id": migration_id,
        "status": migration.status,
        "total_mapped": len(objects),
        "tables_mapped": len(tables),
        "pii_columns": pii_columns,
    }


@router.get("/mappings")
def list_mappings(
    migration_id: str,
    object_type: str | None = None,
    status: str | None = None,
    db: Session = Depends(get_db),
) -> list[dict]:
    migration = db.get(Migration, migration_id)
    if migration is None:
        raise NotFoundError(f"Migration '{migration_id}' not found.")
    q = db.query(CanonicalObject).filter(CanonicalObject.migration_id == migration_id)
    if object_type:
        q = q.filter(CanonicalObject.object_type == object_type.lower())
    if status:
        q = q.filter(CanonicalObject.compatibility_status == status)
    objs = q.all()
    return [
        {
            "id": o.id,
            "object_type": o.object_type,
            "source_fqn": o.source_fqn,
            "target_fqn": o.target_fqn,
            "row_count": o.source_schema.get("row_count", 0) if o.object_type == "table" else None,
            "size_bytes": int(o.source_schema.get("size_bytes", 0)) if o.object_type == "table" else None,
            "size_human": _human_bytes(int(o.source_schema.get("size_bytes", 0))) if o.object_type == "table" else None,
            "size_class": _size_class(int(o.source_schema.get("size_bytes", 0))) if o.object_type == "table" else None,
            "target_schema": o.target_schema,
            "compatibility_status": o.compatibility_status,
            "warnings": o.warnings,
            "translated_sql": o.translated_sql,
            "dependencies": o.dependencies,
            "excluded": o.excluded,
        }
        for o in objs
    ]


@router.patch("/mappings/{object_id}")
def override_mapping(
    migration_id: str,
    object_id: str,
    payload: CanonicalObjectOverrideRequest,
    db: Session = Depends(get_db),
) -> dict:
    obj = (
        db.query(CanonicalObject)
        .filter(CanonicalObject.id == object_id, CanonicalObject.migration_id == migration_id)
        .first()
    )
    if obj is None:
        raise NotFoundError(f"Mapped object '{object_id}' not found for migration '{migration_id}'.")

    updates = payload.model_dump(exclude_unset=True)
    if "target_schema" in updates and isinstance(updates["target_schema"], dict):
        for col in updates["target_schema"].get("columns", []):
            is_unsupported = (
                (col.get("compatibility_status") or "").upper() == "UNSUPPORTED"
                or not col.get("target_type")
            )
            is_accepted = bool(col.get("accepted")) or (col.get("review_status") or "").upper() == "ACCEPTED"
            if is_unsupported and not col.get("excluded") and is_accepted:
                raise ValidationError(
                    f"Column '{col.get('name')}' ({col.get('source_type', 'unknown')}) has no supported target type; exclude it instead."
                )

    for field, value in updates.items():
        setattr(obj, field, value)
    db.commit()
    db.refresh(obj)
    return {
        "id": obj.id,
        "target_fqn": obj.target_fqn,
        "target_schema": obj.target_schema,
        "compatibility_status": obj.compatibility_status,
        "excluded": obj.excluded,
    }


@router.post("/mappings/apply-template")
def apply_mapping_template(
    migration_id: str,
    payload: ApplyTemplateRequest,
    db: Session = Depends(get_db),
) -> dict:
    """Explicitly apply (or clear) a Knowledge Base datatype template and re-run AutoMapper."""
    migration = db.get(Migration, migration_id)
    if migration is None:
        raise NotFoundError(f"Migration '{migration_id}' not found.")
    if payload.template_id:
        tpl = db.get(DatatypeTemplate, payload.template_id)
        if tpl is None:
            raise NotFoundError(f"Datatype template '{payload.template_id}' not found.")
    migration.template_id = payload.template_id or None
    db.commit()
    db.refresh(migration)

    snap = (
        db.query(DiscoverySnapshot)
        .filter(DiscoverySnapshot.migration_id == migration_id, DiscoverySnapshot.side == "source")
        .order_by(DiscoverySnapshot.captured_at.desc())
        .first()
    )
    total_mapped = 0
    tables_mapped = 0
    if snap is not None:
        objects = CompatibilityEngine().analyze(migration, snap.raw_metadata, db)
        total_mapped = len(objects)
        tables_mapped = len([o for o in objects if o.object_type == "table"])

    return {
        "migration_id": migration_id,
        "template_id": migration.template_id,
        "total_mapped": total_mapped,
        "tables_mapped": tables_mapped,
    }
