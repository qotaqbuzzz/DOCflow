"""Tests for extraction dataset specs and completeness engine."""
import uuid

from fastapi.testclient import TestClient

from src.api.main import app
from src.services.extraction_datasets import (
    compute_completeness,
    load_dataset,
    list_datasets,
    resolve_field_path,
)

LINSEEDS_LIKE = {
    "_dataset_id": "legal_trade_contract",
    "admin": {
        "contract_id": "2026-03E",
        "signing_date": "2026-01-16",
        "contract_title": "KONTRAKT 2026-03E",
        "document_type": "contract",
    },
    "parties": [
        {
            "role": "seller",
            "legal_name": "Agrosyndicate Kazakhstan LLP",
            "name": "Agrosyndicate Kazakhstan LLP",
            "bin": "150740003039",
            "address": "Almaty",
            "bank_account": "KZ5096502F0009831546",
            "swift": "IRTYKZKA",
        },
        {
            "role": "buyer",
            "legal_name": "SSA AGRI DMCC",
            "name": "SSA AGRI DMCC",
            "address": "Dubai, UAE",
        },
    ],
    "financial": {
        "currency": "USD",
        "total_contract_value": 230000.0,
        "incoterms": "FCA",
        "payment_deadline_days": 30,
        "payment_terms_text": "100% payment within 30 banking days after shipment",
        "payment_triggers": ["shipment"],
        "bank_details": [{"iban": "KZ5096502F0009831546"}],
    },
    "lifecycle": {
        "expiration_date": "2026-12-31",
        "renewal_terms": "via additional agreements",
        "notice_period_days": 60,
        "delivery_milestones": [{"deadline_type": "delivery_end"}],
    },
    "legal_compliance": {
        "governing_law": "Republic of Kazakhstan",
        "dispute_jurisdiction": "Court of Astana",
        "force_majeure": True,
    },
    "contract_number": "2026-03E",
    "lines": [{"line_no": 1, "commodity": "linseed"}],
}

MINIMAL = {"contract_number": "X-1", "currency": "USD"}


def test_load_legal_trade_dataset():
    spec = load_dataset("legal_trade_contract")
    assert spec["category"] == "legal"
    assert len(spec["sections"]) == 5


def test_list_datasets():
    datasets = list_datasets()
    assert any(d["dataset_id"] == "legal_trade_contract" for d in datasets)


def test_resolve_party_path():
    val = resolve_field_path(LINSEEDS_LIKE, "parties[role=seller].bin")
    assert val == "150740003039"


def test_completeness_full_fixture():
    report = compute_completeness(LINSEEDS_LIKE, "legal_trade_contract")
    assert report["required_present"] == report["required_total"]
    assert report["is_complete"] is True
    assert report["score_pct"] >= 80


def test_completeness_minimal_fixture():
    report = compute_completeness(MINIMAL, "legal_trade_contract")
    assert report["is_complete"] is False
    assert len(report["missing_required"]) >= 2


def test_api_list_datasets():
    client = TestClient(app)
    resp = client.get("/api/v1/datasets")
    assert resp.status_code == 200
    assert any(d["dataset_id"] == "legal_trade_contract" for d in resp.json())


def test_api_dataset_completeness_post():
    client = TestClient(app)
    resp = client.post(
        "/api/v1/datasets/legal_trade_contract/completeness",
        json={"fields_json": LINSEEDS_LIKE},
    )
    assert resp.status_code == 200
    assert resp.json()["is_complete"] is True
