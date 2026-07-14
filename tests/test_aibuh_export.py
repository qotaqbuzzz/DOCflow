from src.agents.aibuh_export import AIBuhExportAgent
from src.services.extraction_datasets import get_dataset_for_extraction


def test_map_accounting_esf():
    agent = AIBuhExportAgent()
    fields = {
        "doc_type": "esf",
        "doc_number": "ESF-001",
        "doc_date": "2026-06-17",
        "seller_bin": "123456789012",
        "buyer_bin": "210987654321",
        "total": 112000,
        "vat_amount": 12000,
    }
    result = agent.map_to_1c("accounting", fields)
    assert result["entity"] == "Document_ЭСФ"
    assert result["fields"]["Номер"] == "ESF-001"
    assert result["fields"]["БИНПоставщика"] == "123456789012"


def test_map_bank_payment():
    agent = AIBuhExportAgent()
    fields = {
        "doc_type": "payment_order",
        "doc_number": "PP-100",
        "amount": 50000,
        "purpose": "Оплата по договору",
    }
    result = agent.map_to_1c("bank", fields)
    assert result["entity"] == "Document_ПлатежноеПоручениеИсходящее"


def test_map_accounting_act():
    agent = AIBuhExportAgent()
    fields = {
        "doc_type": "act",
        "doc_number": "A-1",
        "doc_date": "2026-06-01",
        "seller_bin": "123456789012",
        "buyer_bin": "210987654321",
        "total": 100000,
    }
    result = agent.map_to_1c("accounting", fields)
    assert result["entity"] == "Document_АктВыполненныхРабот"
    assert result["fields"]["Номер"] == "A-1"



def test_map_unknown_type():
    agent = AIBuhExportAgent()
    result = agent.map_to_1c("accounting", {"doc_type": "unknown_type"})
    assert "error" in result


def test_dataset_resolution_by_doc_type():
    assert get_dataset_for_extraction("accounting", {"doc_type": "esf"}) == "accounting_esf"
    assert get_dataset_for_extraction("bank", {"doc_type": "payment_order"}) == "bank_payment_order"
    assert get_dataset_for_extraction("legal", {"doc_type": "supply_contract"}) == "legal_supply_contract"
    assert get_dataset_for_extraction("hr", {"doc_type": "employment_contract"}) == "hr_employment"
