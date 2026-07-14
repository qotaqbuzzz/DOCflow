"""Tests for counterparty mapper, loader, completeness, and API."""
import uuid

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from src.agents.counterparty_loader import upsert_counterparty
from src.agents.counterparty_mapper import (
    from_accounting,
    from_bank_payment,
    from_legal_party,
    normalize_legal_name,
)
from src.api.main import app
from src.models.counterparty import Counterparty
from src.models.database import SessionLocal, init_db
from src.models.orm import Tenant
from src.services.extraction_datasets import compute_party_completeness, load_dataset

AGRO_PARTY = {
    "role": "seller",
    "legal_name": "Agrosyndicate Kazakhstan LLP",
    "name": "Agrosyndicate Kazakhstan LLP",
    "bin": "150740003039",
    "address": "Almaty",
    "bank_account": "KZ5096502F0009831546",
    "swift": "IRTYKZKA",
    "signatory_name": "John Doe",
    "contact_email": "info@example.kz",
}

MINIMAL_PARTY = {"role": "buyer", "legal_name": "SSA AGRI DMCC", "address": "Dubai"}


def test_load_counterparty_dataset():
    spec = load_dataset("counterparty")
    assert spec["dataset_id"] == "counterparty"
    assert len(spec["sections"]) >= 5


def test_mapper_legal_party():
    profile = from_legal_party(AGRO_PARTY)
    assert profile["identity"]["legal_name"] == AGRO_PARTY["legal_name"]
    assert profile["tax_registration"]["bin"] == AGRO_PARTY["bin"]
    assert profile["banking"]["swift"] == "IRTYKZKA"


def test_mapper_accounting():
    fields = {
        "seller_name": "TOO Seller Co",
        "seller_bin": "123456789012",
        "buyer_name": "Buyer LLC",
        "buyer_bin": "210987654321",
    }
    seller = from_accounting(fields, "seller")
    assert seller["identity"]["legal_name"] == "TOO Seller Co"
    assert seller["tax_registration"]["bin"] == "123456789012"


def test_mapper_bank_payment():
    fields = {
        "counterparty_name": "Vendor TOO",
        "counterparty_bin": "111122223333",
        "counterparty_account": "KZ86125KZT1001300104",
    }
    profile = from_bank_payment(fields)
    assert profile["identity"]["legal_name"] == "Vendor TOO"
    assert profile["banking"]["bank_account"] == fields["counterparty_account"]


def test_normalize_legal_name():
    assert normalize_legal_name("Agrosyndicate Kazakhstan LLP") == normalize_legal_name("AGROSYNDICATE KAZAKHSTAN")


@pytest.fixture()
def db():
    init_db()
    session = SessionLocal()
    tenant = session.query(Tenant).filter(Tenant.bin == "999988887777").first()
    if not tenant:
        tenant = Tenant(bin="999988887777", name="Test Tenant")
        session.add(tenant)
        session.commit()
        session.refresh(tenant)
    yield session, tenant
    session.close()


def test_upsert_dedupe_by_bin(db: tuple[Session, Tenant]):
    session, tenant = db
    pid1 = upsert_counterparty(session, tenant.id, from_legal_party(AGRO_PARTY), {"source_category": "legal", "source_role": "seller"})
    updated = dict(AGRO_PARTY)
    updated["contact_phone"] = "+77001234567"
    pid2 = upsert_counterparty(session, tenant.id, from_legal_party(updated), {"source_category": "legal", "source_role": "seller"})
    assert pid1 == pid2
    cp = session.query(Counterparty).filter(Counterparty.id == pid1).first()
    assert cp.contact_phone == "+77001234567"
    assert cp.legal_name == AGRO_PARTY["legal_name"]


def test_merge_fills_empty_without_clobber(db: tuple[Session, Tenant]):
    session, tenant = db
    upsert_counterparty(session, tenant.id, from_legal_party(AGRO_PARTY), {"source_category": "legal", "source_role": "seller"})
    sparse = {"role": "seller", "legal_name": "Agrosyndicate Kazakhstan LLP", "bin": "150740003039"}
    upsert_counterparty(session, tenant.id, from_legal_party(sparse), {"source_category": "accounting", "source_role": "seller"})
    cp = session.query(Counterparty).filter(Counterparty.bin == "150740003039").first()
    assert cp.bank_account == AGRO_PARTY["bank_account"]
    assert cp.contact_email == AGRO_PARTY["contact_email"]


def test_party_completeness_full_vs_minimal():
    full = compute_party_completeness(AGRO_PARTY)
    minimal = compute_party_completeness(MINIMAL_PARTY)
    assert full["score_pct"] > minimal["score_pct"]
    assert full["required_present"] >= full["required_total"] - 1
    assert minimal["is_complete"] is False


def test_api_list_and_get_counterparties(db: tuple[Session, Tenant]):
    session, tenant = db
    cp_id = upsert_counterparty(session, tenant.id, from_legal_party(AGRO_PARTY), {"source_category": "legal", "source_role": "seller"})
    session.commit()
    client = TestClient(app)
    resp = client.get("/api/v1/counterparties")
    assert resp.status_code == 200
    items = resp.json()["items"]
    assert any(r["id"] == str(cp_id) for r in items)
    detail = client.get(f"/api/v1/counterparties/{cp_id}")
    assert detail.status_code == 200
    assert detail.json()["bin"] == AGRO_PARTY["bin"]


def test_api_summary_includes_counterparties(db: tuple[Session, Tenant]):
    session, tenant = db
    upsert_counterparty(session, tenant.id, from_legal_party(AGRO_PARTY), {"source_category": "legal", "source_role": "seller"})
    session.commit()
    client = TestClient(app)
    summary = client.get("/api/v1/data/summary").json()
    assert summary.get("counterparties", 0) >= 1


def test_api_create_counterparty(db: tuple[Session, Tenant]):
    session, tenant = db
    session.commit()
    client = TestClient(app)
    payload = {
        "legal_name": "Manual Partner TOO",
        "bin": "111122223344",
        "country": "Kazakhstan",
        "entity_type": "TOO",
        "contact_email": "partner@example.kz",
    }
    resp = client.post(f"/api/v1/counterparties?tenant_id={tenant.id}", json=payload)
    assert resp.status_code == 200
    body = resp.json()
    assert body["legal_name"] == payload["legal_name"]
    assert body["bin"] == payload["bin"]
    detail = client.get(f"/api/v1/counterparties/{body['id']}")
    assert detail.status_code == 200
    assert detail.json()["contact_email"] == payload["contact_email"]


def test_api_create_counterparty_duplicate_bin_409(db: tuple[Session, Tenant]):
    session, tenant = db
    upsert_counterparty(
        session,
        tenant.id,
        from_legal_party(AGRO_PARTY),
        {"source_category": "legal", "source_role": "seller"},
    )
    session.commit()
    client = TestClient(app)
    resp = client.post(
        f"/api/v1/counterparties?tenant_id={tenant.id}",
        json={"legal_name": "Duplicate BIN Test", "bin": AGRO_PARTY["bin"]},
    )
    assert resp.status_code == 409


def test_api_update_counterparty(db: tuple[Session, Tenant]):
    session, tenant = db
    cp_id = upsert_counterparty(
        session,
        tenant.id,
        from_legal_party(AGRO_PARTY),
        {"source_category": "legal", "source_role": "seller"},
    )
    session.commit()
    client = TestClient(app)
    resp = client.put(
        f"/api/v1/counterparties/{cp_id}",
        json={
            "legal_name": "Agrosyndicate Kazakhstan LLP",
            "bin": AGRO_PARTY["bin"],
            "country": "Kazakhstan",
            "signatory_name": "Petrov Petr Petrovich",
            "contact_phone": "+77001112233",
        },
    )
    assert resp.status_code == 200
    detail = client.get(f"/api/v1/counterparties/{cp_id}").json()
    assert detail["contact_phone"] == "+77001112233"
    assert detail["signatory_name"] == "Petrov Petr Petrovich"
