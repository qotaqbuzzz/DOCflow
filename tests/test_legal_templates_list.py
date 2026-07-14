"""Tests for legal template listing builtins."""
from src.models.database import SessionLocal
from src.services.legal_templates import get_template, list_templates


def test_list_templates_includes_builtins():
    db = SessionLocal()
    try:
        items = list_templates(db, None)
        ids = {t["id"] for t in items}
        assert "builtin:supply_contract" in ids
        assert "builtin:framework_agreement" in ids
        assert all(t["id"] == tid for t in items for tid in [t["id"]])  # no dup ids
        assert len(ids) == len(items)
    finally:
        db.close()


def test_get_builtin_template():
    db = SessionLocal()
    try:
        tpl = get_template(db, "builtin:lease_contract", None)
        assert tpl is not None
        assert tpl["doc_type"] == "lease_contract"
        assert tpl["is_builtin"] is True
    finally:
        db.close()


def test_builtin_templates_are_docx():
    db = SessionLocal()
    try:
        tpl = get_template(db, "builtin:supply_contract", None)
        assert tpl is not None
        assert tpl["template_format"] == "docx"
        assert tpl["docx_filename"] == "supply-contract.docx"
        assert tpl["docx_storage_key"] == "builtin:supply_contract"
    finally:
        db.close()


def test_get_builtin_docx_bytes():
    from src.services.legal_templates import get_builtin_docx_bytes

    data = get_builtin_docx_bytes("framework_agreement")
    assert data.startswith(b"PK\x03\x04")
    assert len(data) > 500


def test_get_template_docx_bytes_for_builtin():
    from src.services.legal_templates import get_template_docx_bytes

    db = SessionLocal()
    try:
        data = get_template_docx_bytes(db, "builtin:work_contract", None)
        assert data is not None
        assert data.startswith(b"PK\x03\x04")
    finally:
        db.close()
