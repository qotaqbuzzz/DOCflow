"""Tests for wizard doc_type hints on upload/ingest/autofill."""
import uuid

from fastapi.testclient import TestClient

from src.api.main import app
from src.models.database import SessionLocal
from src.models.orm import Extraction

client = TestClient(app)


def _tenant_id() -> str:
    tenants = client.get("/api/v1/tenants").json()
    assert tenants
    return tenants[0]["id"]


def _latest_fields(doc_id: str) -> dict:
    db = SessionLocal()
    try:
        ext = (
            db.query(Extraction)
            .filter(Extraction.document_id == uuid.UUID(doc_id))
            .order_by(Extraction.created_at.desc())
            .first()
        )
        return dict(ext.fields_json or {}) if ext else {}
    finally:
        db.close()


def test_ingest_text_with_doc_type_hint():
    tenant_id = _tenant_id()
    resp = client.post(
        "/api/v1/documents/ingest-text",
        json={
            "tenant_id": tenant_id,
            "filename": "framework.txt",
            "text": "Рамочный договор между ТОО A и ТОО B",
            "category": "legal",
            "doc_type": "framework_agreement",
            "uploaded_by": "pytest",
        },
    )
    assert resp.status_code == 200
    doc_id = resp.json()["id"]
    fields = _latest_fields(doc_id)
    assert fields.get("doc_type") == "framework_agreement"


def test_upload_audit_stores_doc_type_hint():
    from src.agents.orchestrator import Orchestrator
    from src.models.database import SessionLocal
    from src.models.orm import Tenant

    db = SessionLocal()
    try:
        tenant = db.query(Tenant).first()
        assert tenant is not None
        orchestrator = Orchestrator(db)
        doc = orchestrator.stage_upload(
            tenant.id,
            b"contract body",
            "hint.txt",
            "text/plain",
            expected_category="legal",
            uploaded_by="pytest",
            hint_doc_type="service_contract",
        )
        assert orchestrator._upload_hint_doc_type(doc.id) == "service_contract"
    finally:
        db.close()


def test_autofill_applies_doc_type_query():
    tenant_id = _tenant_id()
    ingest = client.post(
        "/api/v1/documents/ingest-text",
        json={
            "tenant_id": tenant_id,
            "filename": "bare.txt",
            "text": "x",
            "category": "legal",
        },
    )
    doc_id = ingest.json()["id"]
    af = client.post(
        f"/api/v1/documents/{doc_id}/autofill",
        params={"doc_type": "lease_contract"},
    )
    assert af.status_code == 200
    assert af.json()["fields_json"]["doc_type"] == "lease_contract"
