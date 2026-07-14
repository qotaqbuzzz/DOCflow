from src.services.docxtpl_context import (
    field_path_to_docxtpl_key,
    field_path_to_docxtpl_key_en,
    flatten_for_docxtpl,
    placeholder_keys_for_path,
)


def test_field_path_to_docxtpl_key_ru():
    assert field_path_to_docxtpl_key("admin.contract_id") == "номер_договора"
    assert field_path_to_docxtpl_key("financial.currency") == "валюта"


def test_field_path_to_docxtpl_key_en_legacy():
    assert field_path_to_docxtpl_key_en("admin.contract_id") == "admin_contract_id"
    assert field_path_to_docxtpl_key_en("parties[role=seller].legal_name") == "party_seller_legal_name"


def test_field_path_to_docxtpl_key_party_ru():
    assert field_path_to_docxtpl_key("parties[role=seller].legal_name") == "продавец"
    assert field_path_to_docxtpl_key("parties[role=buyer].signatory_name") == "подписант_покупатель"


def test_flatten_for_docxtpl_parties_and_legacy_alias():
    fields = {
        "_dataset_id": "legal_trade_contract",
        "doc_type": "framework_agreement",
        "admin": {"contract_id": "SPLY-2026-0001", "signing_date": "2026-06-01"},
        "parties": [
            {"role": "seller", "legal_name": "ТОО Продавец"},
            {"role": "buyer", "legal_name": "ТОО Покупатель"},
        ],
        "financial": {"currency": "KZT"},
    }
    ctx = flatten_for_docxtpl(fields)
    assert ctx["номер_договора"] == "SPLY-2026-0001"
    assert ctx["admin_contract_id"] == "SPLY-2026-0001"
    assert ctx["продавец"] == "ТОО Продавец"
    assert ctx["party_seller_legal_name"] == "ТОО Продавец"
    assert ctx["покупатель"] == "ТОО Покупатель"
    assert ctx["валюта"] == "KZT"
    assert ctx["parties_role_seller_legal_name"] == "ТОО Продавец"


def test_supply_contract_explicit_placeholders():
    assert field_path_to_docxtpl_key(
        "commodity.name",
        dataset_id="legal_supply_contract",
    ) == "Наименование_товара"
    keys = placeholder_keys_for_path(
        "parties[role=seller].legal_name",
        dataset_id="legal_supply_contract",
    )
    assert "Наименование_продавца" in keys
    assert "продавец" in keys
    keys = placeholder_keys_for_path(
        "parties[role=seller].bin",
        dataset_id="legal_supply_contract",
    )
    assert "БИН_продавца" in keys
    assert "бин_продавца" in keys


def test_flatten_supply_contract_grain_fields():
    fields = {
        "_dataset_id": "legal_supply_contract",
        "doc_type": "supply_contract",
        "admin": {"contract_id": "BTQA-001", "signing_date": "2026-06-01"},
        "parties": [
            {
                "role": "seller",
                "legal_name": "ТОО Grainox",
                "signatory_name": "Иванов И.И.",
            },
            {"role": "buyer", "legal_name": "Покупатель ТОО"},
        ],
        "commodity": {"name": "чечевица красная", "harvest_year": "2025"},
        "total_quantity": 212.386,
        "financial": {"unit_price": 130000, "currency": "KZT", "total_contract_value": 27610180},
    }
    ctx = flatten_for_docxtpl(fields)
    assert ctx["номер_договора"] == "BTQA-001"
    assert ctx["Наименование_продавца"] == "ТОО Grainox"
    assert ctx["продавец"] == "ТОО Grainox"
    assert ctx["Наименование_товара"] == "чечевица красная"
    assert ctx["Количество"] == 212.386
    assert ctx["Цена_за_тонну"] == 130000
    assert ctx["ФИО_руководителя_продавца"] == "Иванов И.И."
    assert ctx["подписант_продавец"] == "Иванов И.И."


def test_flatten_resolves_alternate_seller_field():
    fields = {
        "_dataset_id": "legal_trade_contract",
        "doc_type": "framework_agreement",
        "seller": "ТОО из поля seller",
        "buyer": "ТОО покупатель",
        "admin": {"contract_id": "CTR-1"},
    }
    ctx = flatten_for_docxtpl(fields)
    assert ctx["продавец"] == "ТОО из поля seller"
    assert ctx["party_seller_legal_name"] == "ТОО из поля seller"


def test_prepare_legal_trade_fields_supply_dataset():
    from src.services.contract_constants import prepare_legal_trade_fields

    out = prepare_legal_trade_fields({"doc_type": "supply_contract"})
    assert out["_dataset_id"] == "legal_supply_contract"
