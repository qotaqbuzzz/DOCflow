"""Word content-control values sync back to fields_json."""
import io

from docx import Document

from src.services.docx_placeholders import (
    apply_field_highlight_boxes,
    extract_fields_from_docx_bytes,
    path_to_placeholder_token,
)
from src.services.docxtpl_context import scalar_key_values_for_highlight, flatten_for_docxtpl


def _docx_with_sdt(tag: str, value: str) -> bytes:
    from src.services.docx_placeholders import _inline_plain_text_sdt

    doc = Document()
    p = doc.add_paragraph()
    p._p.append(_inline_plain_text_sdt(tag, value=value))
    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()


def test_extract_fields_from_tagged_sdt():
    raw = _docx_with_sdt("номер_договора", "SPLY-2026-0042")
    out = extract_fields_from_docx_bytes(
        raw,
        {"doc_type": "supply_contract", "_dataset_id": "legal_supply_contract"},
        "legal_supply_contract",
    )
    admin = out.get("admin") or {}
    assert admin.get("contract_id") == "SPLY-2026-0042"


def test_roundtrip_render_and_extract():
    fields = {
        "doc_type": "supply_contract",
        "_dataset_id": "legal_supply_contract",
        "admin": {"contract_id": "RT-001"},
        "parties": [
            {"role": "seller", "legal_name": "Seller LLC"},
            {"role": "buyer", "legal_name": "Buyer LLC"},
        ],
    }
    ctx = flatten_for_docxtpl(fields)
    token = path_to_placeholder_token("admin.contract_id", dataset_id="legal_supply_contract")
    doc = Document()
    doc.add_paragraph(f"Договор {token}")
    buf = io.BytesIO()
    doc.save(buf)
    rendered = apply_field_highlight_boxes(
        buf.getvalue(),
        field_key_values=scalar_key_values_for_highlight(ctx),
    )
    out = extract_fields_from_docx_bytes(rendered, fields, "legal_supply_contract")
    assert out["admin"]["contract_id"] == "RT-001"


def test_extract_legacy_pole_sdt():
    from docx.oxml.ns import qn

    fields = {
        "doc_type": "supply_contract",
        "_dataset_id": "legal_supply_contract",
        "admin": {"contract_id": "OLD-001"},
    }
    raw = _docx_with_sdt("поле", "OLD-001")
    doc = Document(io.BytesIO(raw))
    for sdt in doc.paragraphs[0]._p.iter(qn("w:sdt")):
        for node in sdt.iter(qn("w:t")):
            if node.text:
                node.text = "NEW-777"
    buf = io.BytesIO()
    doc.save(buf)
    out = extract_fields_from_docx_bytes(buf.getvalue(), fields, "legal_supply_contract")
    assert out["admin"]["contract_id"] == "NEW-777"
