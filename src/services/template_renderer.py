"""Render documents from Word templates (docxtpl) with text fallback."""
from __future__ import annotations

import io
import logging
from pathlib import Path

from src.services.document_generator import render_document_text
from src.services.docx_placeholders import (
    apply_field_highlight_boxes,
    is_opf_placeholder_key,
    remove_opf_placeholders,
)
from src.services.docxtpl_context import (
    context_without_empty_values,
    flatten_for_docxtpl,
    scalar_key_values_for_highlight,
    scalar_values_for_highlight,
)
from src.services.legal_templates import extract_docx_placeholder_keys

logger = logging.getLogger(__name__)

_TEMPLATES_DIR = Path(__file__).resolve().parents[2] / "docs" / "templates"


def template_path_for_doc_type(doc_type: str) -> Path | None:
    for name in (f"{doc_type}.docx", f"legal_{doc_type}.docx"):
        path = _TEMPLATES_DIR / name
        if path.is_file():
            return path
    return None


def _render_docxtpl(template_docx_bytes: bytes, fields: dict) -> bytes | None:
    try:
        from docxtpl import DocxTemplate
    except ImportError:
        logger.warning("docxtpl is not installed — Word placeholders will not be substituted")
        return None

    try:
        tpl = DocxTemplate(io.BytesIO(template_docx_bytes))
        ctx = flatten_for_docxtpl(fields)
        render_ctx = context_without_empty_values(ctx)
        for key in extract_docx_placeholder_keys(template_docx_bytes):
            if key not in render_ctx and not is_opf_placeholder_key(key):
                render_ctx[key] = f"{{{{ {key} }}}}"
        tpl.render(render_ctx)
        buf = io.BytesIO()
        tpl.save(buf)
        rendered = remove_opf_placeholders(buf.getvalue())
        return apply_field_highlight_boxes(
            rendered,
            field_key_values=scalar_key_values_for_highlight(ctx),
        )
    except Exception:
        logger.exception("docxtpl render failed")
        return None


def render_docx_bytes(
    doc_type: str,
    fields: dict,
    body_text: str | None = None,
    template_docx_bytes: bytes | None = None,
) -> bytes:
    if template_docx_bytes:
        rendered = _render_docxtpl(template_docx_bytes, fields)
        if rendered is not None:
            return rendered
    path = template_path_for_doc_type(doc_type)
    if path:
        rendered = _render_docxtpl(path.read_bytes(), fields)
        if rendered is not None:
            return rendered
    from src.services.docx_generator import text_to_docx_bytes
    text = body_text or render_document_text(doc_type, fields)
    return text_to_docx_bytes(text)
