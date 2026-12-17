"""Datatype Knowledge Base: reusable per-pathway datatype conversion templates."""

from __future__ import annotations

from typing import Any

from sqlalchemy.orm import Session

from backend.app.core.exceptions import ConflictError, NotFoundError
from backend.app.db.models import DatatypeTemplate, Migration
from backend.app.pathways.registry import PathwayRegistry, get_pathway_registry


class KnowledgeBaseService:
    """Manages reusable datatype conversion templates per migration pathway."""

    def __init__(self, pathway_registry: PathwayRegistry | None = None) -> None:
        self.pathway_registry = pathway_registry or get_pathway_registry()

    def ensure_default_template(
        self, source_type: str, destination_type: str, db: Session
    ) -> DatatypeTemplate:
        pathway = self.pathway_registry.get(source_type, destination_type)
        latest_rules = pathway.load_type_mappings()
        existing = (
            db.query(DatatypeTemplate)
            .filter(
                DatatypeTemplate.pathway_id == pathway.pathway_id,
                DatatypeTemplate.is_default.is_(True),
            )
            .first()
        )
        if existing is not None:
            if existing.rules != latest_rules:
                existing.rules = latest_rules
                db.commit()
                db.refresh(existing)
            return existing

        tpl = DatatypeTemplate(
            pathway_id=pathway.pathway_id,
            name=f"Default {pathway.source_type} -> {pathway.destination_type}",
            description=f"Built-in datatype mapping template for {pathway.pathway_id}.",
            is_default=True,
            rules=latest_rules,
        )
        db.add(tpl)
        db.commit()
        db.refresh(tpl)
        return tpl

    def list_templates(
        self, db: Session, pathway_id: str | None = None
    ) -> list[DatatypeTemplate]:
        q = db.query(DatatypeTemplate)
        if pathway_id:
            q = q.filter(DatatypeTemplate.pathway_id == pathway_id)
        return q.order_by(DatatypeTemplate.is_default.desc(), DatatypeTemplate.created_at.desc()).all()

    def create_template(
        self,
        pathway_id: str,
        name: str,
        rules: dict[str, Any],
        db: Session,
        description: str | None = None,
        base_template_id: str | None = None,
    ) -> DatatypeTemplate:
        merged_rules: dict[str, Any] = {}
        if base_template_id:
            base = db.get(DatatypeTemplate, base_template_id)
            if base is None:
                raise NotFoundError(f"Base template '{base_template_id}' not found.")
            merged_rules.update(base.rules)
        merged_rules.update(rules)

        tpl = DatatypeTemplate(
            pathway_id=pathway_id,
            name=name,
            description=description,
            is_default=False,
            rules=merged_rules,
        )
        db.add(tpl)
        db.commit()
        db.refresh(tpl)
        return tpl

    def update_template(
        self,
        template_id: str,
        db: Session,
        *,
        name: str | None = None,
        description: str | None = None,
        rules: dict[str, Any] | None = None,
    ) -> DatatypeTemplate:
        tpl = db.get(DatatypeTemplate, template_id)
        if tpl is None:
            raise NotFoundError(f"Datatype template '{template_id}' not found.")
        if tpl.is_default and rules is not None:
            raise ConflictError("Cannot overwrite the built-in default template; create a custom template instead.")
        if name is not None:
            tpl.name = name
        if description is not None:
            tpl.description = description
        if rules is not None:
            updated = dict(tpl.rules)
            updated.update(rules)
            tpl.rules = updated
        db.commit()
        db.refresh(tpl)
        return tpl

    def resolve_type_mappings(self, migration: Migration, db: Session) -> dict[str, Any]:
        if migration.template_id:
            tpl = db.get(DatatypeTemplate, migration.template_id)
            if tpl is None:
                raise NotFoundError(f"Assigned datatype template '{migration.template_id}' not found.")
            if tpl.is_default:
                return self.ensure_default_template(
                    migration.source_type, migration.destination_type, db
                ).rules
            return tpl.rules
        default_tpl = self.ensure_default_template(
            migration.source_type, migration.destination_type, db
        )
        migration.template_id = default_tpl.id
        return default_tpl.rules
