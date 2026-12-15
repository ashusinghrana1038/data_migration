"""Knowledge Base API endpoints for reusable per-pathway datatype templates."""

from __future__ import annotations

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from backend.app.api.schemas import (
    DatatypeTemplateCreateRequest,
    DatatypeTemplateUpdateRequest,
)
from backend.app.db.session import get_db
from backend.app.engine.mapping.knowledge_base import KnowledgeBaseService

router = APIRouter(prefix="/templates", tags=["Templates"])


def _serialize(tpl) -> dict:
    return {
        "id": tpl.id,
        "pathway_id": tpl.pathway_id,
        "name": tpl.name,
        "description": tpl.description,
        "is_default": tpl.is_default,
        "rules": tpl.rules,
        "created_at": tpl.created_at,
        "updated_at": tpl.updated_at,
    }


@router.get("")
def list_templates(
    pathway_id: str | None = None,
    source_type: str | None = None,
    destination_type: str | None = None,
    db: Session = Depends(get_db),
) -> list[dict]:
    kb = KnowledgeBaseService()
    if source_type and destination_type:
        kb.ensure_default_template(source_type, destination_type, db)
        pathway_id = f"{source_type.lower()}_to_{destination_type.lower()}"
    return [_serialize(t) for t in kb.list_templates(db, pathway_id=pathway_id)]


@router.post("", status_code=status.HTTP_201_CREATED)
def create_template(
    payload: DatatypeTemplateCreateRequest, db: Session = Depends(get_db)
) -> dict:
    tpl = KnowledgeBaseService().create_template(
        pathway_id=payload.pathway_id,
        name=payload.name,
        rules=payload.rules,
        db=db,
        description=payload.description,
        base_template_id=payload.base_template_id,
    )
    return _serialize(tpl)


@router.patch("/{template_id}")
def update_template(
    template_id: str,
    payload: DatatypeTemplateUpdateRequest,
    db: Session = Depends(get_db),
) -> dict:
    tpl = KnowledgeBaseService().update_template(
        template_id,
        db,
        name=payload.name,
        description=payload.description,
        rules=payload.rules,
    )
    return _serialize(tpl)
