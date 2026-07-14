"""Tests for dual Word + final PDF storage."""
from unittest.mock import patch

from fastapi.testclient import TestClient

from src.api.main import app

client = TestClient(app)


def test_generate_final_pdf_stores_artifact():
    from src.agents.orchestrator import Orchestrator
    from src.models.database import SessionLocal
    from src.models.orm import Document
    from src.services.document_files import read_final_pdf_bytes

    db = SessionLocal()
    doc = db.query(Document).filter(Document.filename.ilike("%.docx")).first()
    if not doc:
        return
    original_uri = doc.raw_uri
    original_checksum = doc.checksum
    orchestrator = Orchestrator(db)
    fake_pdf = b"%PDF-1.4 fake"
    with patch("src.services.pdf_converter.docx_to_pdf_bytes", return_value=fake_pdf):
        ok = orchestrator.generate_final_pdf(doc)
    assert ok is True
    db.commit()
    db.refresh(doc)
    assert doc.final_pdf_uri
    assert doc.final_pdf_checksum
    assert doc.final_pdf_filename
    assert doc.raw_uri == original_uri
    assert doc.checksum == original_checksum
    data, mime = read_final_pdf_bytes(doc)
    assert data == fake_pdf
    assert mime == "application/pdf"


def test_onlyoffice_config_view_mode_for_loaded_docx():
    from src.models.database import SessionLocal
    from src.models.orm import Document
    from src.models.enums import DocumentStatus

    db = SessionLocal()
    doc = (
        db.query(Document)
        .filter(Document.filename.ilike("%.docx"))
        .filter(Document.status == DocumentStatus.LOADED)
        .first()
    )
    if not doc:
        doc = db.query(Document).filter(Document.filename.ilike("%.docx")).first()
        if not doc:
            return
        doc.status = DocumentStatus.LOADED
        db.commit()
    resp = client.get(f"/api/v1/documents/{doc.id}/onlyoffice-config", params={"mode": "view"})
    if resp.status_code == 503:
        return
    assert resp.status_code == 200
    cfg = resp.json()["config"]
    assert cfg["editorConfig"]["mode"] == "view"
    assert cfg["document"]["permissions"]["edit"] is False
    assert cfg["editorConfig"]["customization"]["review"]["reviewDisplay"] == "markup"


def test_onlyoffice_config_edit_has_track_changes():
    from src.models.database import SessionLocal
    from src.models.orm import Document
    from src.models.enums import DocumentStatus

    db = SessionLocal()
    doc = db.query(Document).filter(Document.filename.ilike("%.docx")).first()
    if not doc:
        return
    doc.status = DocumentStatus.DRAFT
    db.commit()
    resp = client.get(f"/api/v1/documents/{doc.id}/onlyoffice-config")
    if resp.status_code == 503:
        return
    assert resp.status_code == 200
    cfg = resp.json()["config"]
    assert cfg["editorConfig"]["mode"] == "edit"
    assert cfg["document"]["permissions"]["edit"] is False
    assert cfg["document"]["permissions"]["review"] is True
    assert cfg["editorConfig"]["customization"]["review"]["trackChanges"] is True
    assert cfg["editorConfig"]["customization"]["review"]["reviewDisplay"] == "markup"


def test_onlyoffice_config_markup_review_mode_for_draft():
    from src.models.database import SessionLocal
    from src.models.orm import Document
    from src.models.enums import DocumentStatus

    db = SessionLocal()
    doc = db.query(Document).filter(Document.filename.ilike("%.docx")).first()
    if not doc:
        return
    doc.status = DocumentStatus.DRAFT
    db.commit()
    resp = client.get(f"/api/v1/documents/{doc.id}/onlyoffice-config", params={"mode": "view"})
    if resp.status_code == 503:
        return
    assert resp.status_code == 200
    cfg = resp.json()["config"]
    assert cfg["editorConfig"]["mode"] == "view"
    assert cfg["document"]["permissions"]["edit"] is False
    assert cfg["document"]["permissions"]["review"] is True
    assert cfg["editorConfig"]["customization"]["review"]["reviewDisplay"] == "markup"
    assert "trackChanges" not in cfg["editorConfig"]["customization"]["review"]
