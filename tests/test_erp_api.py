"""Tests for ERP paginated list endpoints."""
import re
import uuid

from fastapi.testclient import TestClient

from src.api.main import app

client = TestClient(app)


def test_list_tenants():
    resp = client.get("/api/v1/tenants")
    assert resp.status_code == 200
    assert isinstance(resp.json(), list)


def test_paginated_documents():
    resp = client.get("/api/v1/documents", params={"limit": 10, "offset": 0})
    assert resp.status_code == 200
    data = resp.json()
    assert "items" in data and "total" in data
    assert data["limit"] == 10


def test_paginated_review_queue():
    resp = client.get("/api/v1/review/queue", params={"limit": 5})
    assert resp.status_code == 200
    data = resp.json()
    assert "items" in data


def test_paginated_counterparties():
    resp = client.get("/api/v1/counterparties", params={"search": "AGRO", "limit": 5})
    assert resp.status_code == 200
    assert "items" in resp.json()


def test_paginated_contracts():
    resp = client.get("/api/v1/data/legal/contracts", params={"limit": 5})
    assert resp.status_code == 200
    assert "items" in resp.json()


def test_audit_events():
    resp = client.get("/api/v1/audit/events", params={"limit": 10})
    assert resp.status_code == 200
    data = resp.json()
    assert isinstance(data["items"], list)


def test_audit_events_entity_id_filter():
    listed = client.get("/api/v1/audit/events", params={"entity_type": "document", "limit": 1}).json()
    if not listed["items"]:
        return
    entity_id = listed["items"][0]["entity_id"]
    resp = client.get(
        "/api/v1/audit/events",
        params={"entity_type": "document", "entity_id": entity_id, "limit": 50},
    )
    assert resp.status_code == 200
    items = resp.json()["items"]
    assert all(item["entity_id"] == entity_id for item in items)


def test_legal_template_delete_requires_lawyer_or_admin():
    tenants = client.get("/api/v1/tenants").json()
    assert tenants
    tenant_id = tenants[0]["id"]
    fake_id = "00000000-0000-4000-8000-000000000001"
    denied = client.delete(
        f"/api/v1/legal/templates/{fake_id}",
        params={"tenant_id": tenant_id, "scope_role": "manager"},
    )
    assert denied.status_code == 403
    not_found = client.delete(
        f"/api/v1/legal/templates/{fake_id}",
        params={"tenant_id": tenant_id, "scope_role": "lawyer"},
    )
    assert not_found.status_code == 404


def test_upload_text_file():
    tenants = client.get("/api/v1/tenants").json()
    assert tenants
    tenant_id = tenants[0]["id"]
    resp = client.post(
        "/api/v1/documents/upload",
        params={"tenant_id": tenant_id},
        files={"file": ("note.txt", b"invoice text", "text/plain")},
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["filename"] == "note.txt"
    assert "id" in data


def test_ingest_text_json_body():
    tenants = client.get("/api/v1/tenants").json()
    tenant_id = tenants[0]["id"]
    resp = client.post(
        "/api/v1/documents/ingest-text",
        json={"tenant_id": tenant_id, "filename": "paste.txt", "text": "pasted content"},
    )
    assert resp.status_code == 200
    assert resp.json()["filename"] == "paste.txt"




def test_ingest_text_with_category_hr():
    tenants = client.get("/api/v1/tenants").json()
    tenant_id = tenants[0]["id"]
    resp = client.post(
        "/api/v1/documents/ingest-text",
        json={
            "tenant_id": tenant_id,
            "filename": "hr_order.txt",
            "text": "Приказ о приёме на работу. Иванов Иван. Должность: бухгалтер.",
            "category": "hr",
        },
    )
    assert resp.status_code == 200
    doc_id = resp.json()["id"]
    doc = client.get(f"/api/v1/documents/{doc_id}").json()
    assert doc["category"] == "hr"


def test_upload_invalid_category_rejected():
    tenants = client.get("/api/v1/tenants").json()
    tenant_id = tenants[0]["id"]
    resp = client.post(
        f"/api/v1/documents/upload?tenant_id={tenant_id}&category=invalid",
        files={"file": ("bad.txt", b"hello", "text/plain")},
    )
    assert resp.status_code == 400


def test_list_wizard_tasks():
    resp = client.get("/api/v1/tasks")
    assert resp.status_code == 200
    data = resp.json()
    assert "tasks" in data
    assert any(t["id"] == "payment_request" for t in data["tasks"])


def test_list_doc_types():
    resp = client.get("/api/v1/doc-types", params={"category": "hr"})
    assert resp.status_code == 200
    data = resp.json()
    assert any(d["doc_type"] == "employment_contract" for d in data)


def test_generate_document():
    tenants = client.get("/api/v1/tenants").json()
    tenant_id = tenants[0]["id"]
    resp = client.post(
        "/api/v1/documents/generate",
        json={
            "tenant_id": tenant_id,
            "doc_type": "esf",
            "fields_json": {
                "doc_number": "GEN-001",
                "doc_date": "2026-06-17",
                "seller_bin": "600101000123",
                "buyer_bin": "123456789012",
                "total": 1000,
            },
        },
    )
    assert resp.status_code == 200
    data = resp.json()
    assert "id" in data
    assert data["status"] == "needs_review"
    assert data["filename"].endswith(".docx")

    file_resp = client.get(f"/api/v1/documents/{data['id']}/file")
    assert file_resp.status_code == 200
    assert file_resp.headers["content-type"].startswith(
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    )
    assert file_resp.content[:2] == b"PK"


def test_preview_generated_text():
    resp = client.post(
        "/api/v1/documents/preview-text",
        json={"doc_type": "esf", "fields_json": {"doc_number": "SF-1", "doc_date": "2026-06-17"}},
    )
    assert resp.status_code == 200
    assert "SF-1" in resp.json()["text"]


def test_next_contract_id_api():
    tenants = client.get("/api/v1/tenants").json()
    tenant_id = tenants[0]["id"]
    resp = client.get(
        f"/api/v1/tenants/{tenant_id}/next-contract-id",
        params={"doc_type": "supply_contract"},
    )
    assert resp.status_code == 200
    assert re.match(r"^SPLY-\d{4}-\d{4}$", resp.json()["contract_id"])


def test_generate_supply_contract_assigns_contract_id():
    tenants = client.get("/api/v1/tenants").json()
    tenant_id = tenants[0]["id"]
    resp = client.post(
        "/api/v1/documents/generate",
        json={
            "tenant_id": tenant_id,
            "doc_type": "supply_contract",
            "fields_json": {
                "admin": {"signing_date": "2026-06-20"},
                "financial": {"currency": "KZT"},
            },
        },
    )
    assert resp.status_code == 200
    doc_id = resp.json()["id"]
    file_resp = client.get(f"/api/v1/documents/{doc_id}/file")
    assert file_resp.status_code == 200
    assert file_resp.content[:2] == b"PK"
    from src.services.docx_preview import docx_to_html

    html = docx_to_html(file_resp.content)
    assert re.search(r"SPLY-\d{4}-\d{4}", html)


def test_generate_document_docx_preview():
    tenants = client.get("/api/v1/tenants").json()
    tenant_id = tenants[0]["id"]
    resp = client.post(
        "/api/v1/documents/generate",
        json={
            "tenant_id": tenant_id,
            "doc_type": "esf",
            "fields_json": {"doc_number": "PREV-001", "doc_date": "2026-06-20"},
        },
    )
    assert resp.status_code == 200
    doc_id = resp.json()["id"]
    preview = client.get(f"/api/v1/documents/{doc_id}/docx-preview")
    assert preview.status_code == 200
    assert "PREV-001" in preview.json()["html"]


def test_upload_image_runs_ocr_pipeline():
    from PIL import Image, ImageDraw
    import io

    tenants = client.get("/api/v1/tenants").json()
    tenant_id = tenants[0]["id"]
    img = Image.new("RGB", (800, 200), "white")
    draw = ImageDraw.Draw(img)
    draw.text((20, 80), "ESF SF-001 Date 17.06.2026 BIN 600101000123 Amount 1250000 KZT", fill="black")
    buf = io.BytesIO()
    img.save(buf, format="PNG")

    resp = client.post(
        "/api/v1/documents/upload",
        params={"tenant_id": tenant_id, "sync": "true"},
        files={"file": ("invoice.png", buf.getvalue(), "image/png")},
    )
    assert resp.status_code == 200, resp.text
    doc_id = resp.json()["id"]

    extraction = client.get(f"/api/v1/documents/{doc_id}/extraction")
    assert extraction.status_code == 200, extraction.text
    data = extraction.json()
    fields = data["fields_json"]
    assert data["ocr_text"]
    assert data["category"] in {"accounting", "custom"}
    assert data.get("dataset_id") == "accounting_esf"
    assert fields.get("seller_bin") == "600101000123"
    assert fields.get("doc_number") == "SF-001"
    assert fields.get("total") == 1250000.0
    assert fields.get("doc_type") == "esf"


def test_ingest_legal_contract_fills_trade_form_fields():
    from tests.test_legal_trade import WFP_TEXT
    from src.services.extraction_datasets import compute_completeness, load_dataset

    tenants = client.get("/api/v1/tenants").json()
    tenant_id = tenants[0]["id"]
    resp = client.post(
        "/api/v1/documents/ingest-text",
        params={
            "tenant_id": tenant_id,
            "filename": "Contract_4500096342.pdf",
            "text": WFP_TEXT,
        },
    )
    assert resp.status_code == 200, resp.text
    doc_id = resp.json()["id"]
    extraction = client.get(f"/api/v1/documents/{doc_id}/extraction")
    assert extraction.status_code == 200, extraction.text
    data = extraction.json()
    fields = data["fields_json"]
    assert data["dataset_id"] == "legal_trade_contract"
    spec = load_dataset("legal_trade_contract")
    field_count = sum(len(s.get("fields", [])) for s in spec["sections"])
    assert field_count >= 20
    assert len(fields.get("parties", [])) >= 2
    seller = next(p for p in fields["parties"] if p["role"] == "seller")
    assert seller.get("legal_name") or seller.get("name")
    assert fields.get("financial", {}).get("currency") or fields.get("currency")
    report = compute_completeness(fields, "legal_trade_contract")
    assert report["required_present"] >= 4



def test_upload_unsupported_type_returns_400():
    tenants = client.get("/api/v1/tenants").json()
    tenant_id = tenants[0]["id"]
    resp = client.post(
        "/api/v1/documents/upload",
        params={"tenant_id": tenant_id},
        files={"file": ("data.zip", b"PK", "application/zip")},
    )
    assert resp.status_code == 400
    assert "Unsupported file type" in resp.json()["detail"]


def test_upload_docx_without_libreoffice():
    from src.services.docx_generator import text_to_docx_bytes

    tenants = client.get("/api/v1/tenants").json()
    tenant_id = tenants[0]["id"]
    docx_bytes = text_to_docx_bytes("Upload test paragraph")
    resp = client.post(
        "/api/v1/documents/upload",
        params={"tenant_id": tenant_id},
        files={
            "file": (
                "contract.docx",
                docx_bytes,
                "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            )
        },
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["filename"] == "contract.docx"


def _upload_test_document() -> str:
    tenants = client.get("/api/v1/tenants").json()
    tenant_id = tenants[0]["id"]
    resp = client.post(
        "/api/v1/documents/generate",
        json={
            "tenant_id": tenant_id,
            "doc_type": "esf",
            "fields_json": {"doc_number": "CMT-001", "doc_date": "2026-06-20"},
        },
    )
    assert resp.status_code == 200
    return resp.json()["id"]


def test_list_comments_empty():
    document_id = _upload_test_document()
    resp = client.get(f"/api/v1/documents/{document_id}/comments")
    assert resp.status_code == 200
    data = resp.json()
    assert data["items"] == []
    assert data["total"] == 0


def test_create_and_list_comment():
    document_id = _upload_test_document()
    create = client.post(
        f"/api/v1/documents/{document_id}/comments",
        json={"body": "Needs accountant review", "author": "reviewer"},
    )
    assert create.status_code == 200
    created = create.json()
    assert created["body"] == "Needs accountant review"
    assert created["author"] == "reviewer"
    assert created["document_id"] == document_id

    listed = client.get(f"/api/v1/documents/{document_id}/comments")
    assert listed.status_code == 200
    items = listed.json()["items"]
    assert len(items) == 1
    assert items[0]["body"] == "Needs accountant review"


def test_comment_unknown_document():
    resp = client.post(
        f"/api/v1/documents/{uuid.uuid4()}/comments",
        json={"body": "orphan comment"},
    )
    assert resp.status_code == 404
