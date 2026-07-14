"""Draft save preserves template metadata and field values."""
import uuid

from src.agents.orchestrator import Orchestrator
from src.models.database import SessionLocal
from src.models.orm import Document, Extraction, Tenant


def test_save_document_draft_preserves_template_binding():
    db = SessionLocal()
    try:
        tenant = db.query(Tenant).first()
        assert tenant is not None
        orchestrator = Orchestrator(db)
        doc = orchestrator.process_generated(
            tenant.id,
            "supply_contract",
            {
                "doc_type": "supply_contract",
                "_template_id": "builtin:supply_contract",
                "_dataset_id": "legal_supply_contract",
                "admin": {"contract_id": "SPLY-TEST-001"},
                "financial": {"total_amount": 100000},
            },
            template_id="builtin:supply_contract",
            save_as_draft=True,
        )
        result = orchestrator.save_document_draft(
            doc.id,
            {
                "doc_type": "supply_contract",
                "_template_id": "builtin:supply_contract",
                "_dataset_id": "legal_supply_contract",
                "admin": {"contract_id": "SPLY-TEST-001", "contract_title": "Тест"},
                "financial": {"total_amount": 250000},
            },
            actor="pytest",
        )
        fields = result["fields_json"]
        assert fields["_template_id"] == "builtin:supply_contract"
        assert fields["_dataset_id"] == "legal_supply_contract"
        assert fields["financial"]["total_amount"] == 250000
        assert fields["admin"]["contract_title"] == "Тест"
    finally:
        db.close()


def test_process_generated_keeps_existing_dataset_with_template():
    db = SessionLocal()
    try:
        tenant = db.query(Tenant).first()
        assert tenant is not None
        orchestrator = Orchestrator(db)
        doc = orchestrator.process_generated(
            tenant.id,
            "supply_contract",
            {
                "doc_type": "supply_contract",
                "_template_id": "builtin:supply_contract",
                "_dataset_id": "legal_supply_contract",
            },
            template_id="builtin:supply_contract",
            save_as_draft=True,
        )
        ext = (
            db.query(Extraction)
            .filter(Extraction.document_id == doc.id)
            .order_by(Extraction.created_at.desc())
            .first()
        )
        assert ext is not None
        assert ext.fields_json["_dataset_id"] == "legal_supply_contract"
    finally:
        db.close()
