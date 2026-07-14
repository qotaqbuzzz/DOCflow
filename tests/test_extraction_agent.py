"""Tests for hybrid LLM extraction agent."""
from unittest.mock import patch

from src.agents.extraction_agent import should_run_extraction_agent
from src.services.extraction_datasets import enrich_extraction_fields_with_agent


def test_hybrid_runs_agent_when_required_fields_missing():
    from tests.test_legal_trade import WFP_TEXT

    fields = enrich_extraction_fields_with_agent(
        "legal", {}, WFP_TEXT, "Contract_4500096342.pdf", "supply_contract",
    )
    assert fields.get("parties")
    assert fields.get("_dataset_id") == "legal_trade_contract"


def test_should_run_agent_in_hybrid_when_gaps():
    from tests.test_legal_trade import WFP_TEXT
    from src.services.extraction_datasets import enrich_extraction_fields

    fields = enrich_extraction_fields("legal", {}, WFP_TEXT, "Contract.pdf", "supply_contract")
    dataset_id = fields.get("_dataset_id")
    assert should_run_extraction_agent(fields, dataset_id, mode="hybrid") is True


def test_should_not_run_agent_in_rules_mode():
    assert should_run_extraction_agent({}, "accounting_esf", mode="rules") is False


@patch("src.services.llm.llm_client")
def test_agent_merges_llm_fields(mock_llm):
    from src.agents.extraction_agent import extract_with_agent

    mock_llm._call_llm.return_value = '{"admin": {"signing_date": "2026-01-16"}}'
    mock_llm._parse_response.return_value = {"admin": {"signing_date": "2026-01-16"}}
    fields = {"parties": [{"role": "seller", "legal_name": "Test LLP"}]}
    result = extract_with_agent(
        "Contract signed 16.01.2026",
        "legal",
        fields,
        dataset_id="legal_trade_contract",
        doc_type="supply_contract",
    )
    assert result["admin"]["signing_date"] == "2026-01-16"
    assert result.get("_llm_assisted") is True
