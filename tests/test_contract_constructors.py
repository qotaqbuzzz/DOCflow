"""Tests for contract constructor specs and document field mapping."""
from src.models.database import SessionLocal
from src.services.contract_constructors import (
    answers_to_document_fields,
    evaluate_when,
    get_constructor,
    is_question_visible,
    iter_questions,
    list_constructors,
    validate_answers,
)


def test_list_constructors_includes_supply():
    items = list_constructors()
    ids = {i["constructor_id"] for i in items}
    assert "supply_contract_v1" in ids


def test_get_constructor_spec():
    spec = get_constructor("supply_contract_v1")
    assert spec is not None
    assert spec["doc_type"] == "supply_contract"
    assert len(iter_questions(spec)) >= 12


def test_visible_when_contract_end_date():
    spec = get_constructor("supply_contract_v1")
    assert spec is not None
    end_q = next(q for q in iter_questions(spec) if q["id"] == "contract_end_date")
    answers_hidden = {"contract_term": "until_fulfilled", "construct": {"contract_term": "until_fulfilled"}}
    answers_visible = {"contract_term": "fixed_date", "construct": {"contract_term": "fixed_date"}}
    assert not is_question_visible(end_q, answers_hidden)
    assert is_question_visible(end_q, answers_visible)


def test_validate_answers_requires_visible_fields():
    spec = get_constructor("supply_contract_v1")
    assert spec is not None
    partial = {"contract_language": "ru", "seller_party_type": "legal", "buyer_party_type": "legal"}
    errors = validate_answers(spec, partial)
    assert errors


def test_answers_to_document_fields_maps_construct():
    spec = get_constructor("supply_contract_v1")
    assert spec is not None
    raw = {
        "contract_language": "ru",
        "seller_party_type": "legal",
        "buyer_party_type": "legal",
        "vat_mode": "with_vat",
        "payment_terms": "full_prepay",
        "payment_method": "bank",
        "liability_mode": "by_law",
        "force_majeure_mode": "by_law",
        "pretrial_required": "yes",
        "confidentiality": "no",
        "contract_term": "until_fulfilled",
    }
    parties = {
        "parties": [
            {"role": "seller", "legal_name": "ТОО Продавец"},
            {"role": "buyer", "legal_name": "ТОО Покупатель"},
        ]
    }
    fields = answers_to_document_fields(spec, raw, parties)
    assert fields["construct"]["vat_mode"] == "with_vat"
    assert fields["doc_type"] == "supply_contract"


def test_constructor_preview_docx_bytes():
    from src.services.docx_render import build_preview_docx_bytes

    spec = get_constructor("supply_contract_v1")
    assert spec is not None
    raw = {
        "contract_language": "ru",
        "seller_party_type": "legal",
        "buyer_party_type": "legal",
        "vat_mode": "with_vat",
        "payment_terms": "full_prepay",
        "payment_method": "bank",
        "liability_mode": "by_law",
        "force_majeure_mode": "by_law",
        "pretrial_required": "yes",
        "confidentiality": "no",
        "contract_term": "until_fulfilled",
    }
    parties = {
        "parties": [
            {"role": "seller", "legal_name": "ТОО Продавец"},
            {"role": "buyer", "legal_name": "ТОО Покупатель"},
        ]
    }
    fields = answers_to_document_fields(spec, raw, parties)
    db = SessionLocal()
    try:
        data, _ = build_preview_docx_bytes(
            db,
            doc_type="supply_contract",
            fields=fields,
            template_id=spec["template_id"],
        )
        assert data.startswith(b"PK\x03\x04")
        assert len(data) > 1000
    finally:
        db.close()
