"""Build rendered DOCX bytes for preview and download."""
from __future__ import annotations

import uuid

from sqlalchemy.orm import Session

from src.services.contract_constants import TRADE_DATASET_ID, TRADE_DOC_TYPES, prepare_legal_trade_fields
from src.services.contract_id import ensure_contract_id_in_fields
from src.services.document_generator import render_document_text
from src.services.extraction_datasets import normalize_extraction_parties
from src.services.legal_templates import get_template, get_template_body, get_template_docx_bytes
from src.services.template_renderer import render_docx_bytes


def _coerce_tenant_id(tenant_id) -> uuid.UUID | None:
    if tenant_id is None:
        return None
    if isinstance(tenant_id, uuid.UUID):
        return tenant_id
    try:
        return uuid.UUID(str(tenant_id))
    except (ValueError, TypeError, AttributeError):
        return None


def build_preview_docx_bytes(
    db: Session,
    *,
    doc_type: str,
    fields: dict,
    tenant_id=None,
    template_id: str | None = None,
) -> tuple[bytes, str]:
    merged = dict(fields or {})
    merged["doc_type"] = doc_type
    tenant_uuid = _coerce_tenant_id(tenant_id)
    if tenant_uuid:
        merged = ensure_contract_id_in_fields(db, tenant_uuid, doc_type, merged)
        merged["_tenant_id"] = str(tenant_uuid)
    if doc_type in TRADE_DOC_TYPES or merged.get("_dataset_id") == TRADE_DATASET_ID:
        merged = prepare_legal_trade_fields(merged)
    normalize_extraction_parties(merged)

    tpl_docx = get_template_docx_bytes(db, template_id, tenant_id) if template_id else None
    custom = get_template_body(db, template_id, doc_type, merged)
    text_body = custom if custom is not None else render_document_text(doc_type, merged)
    file_bytes = render_docx_bytes(doc_type, merged, body_text=text_body, template_docx_bytes=tpl_docx)

    tpl = get_template(db, template_id, tenant_id) if template_id else None
    filename = (tpl or {}).get("docx_filename") or f"{doc_type}.docx"
    return file_bytes, filename
