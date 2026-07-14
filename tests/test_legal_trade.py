from src.agents.legal_parser import parse_trade_contract, resolve_operation_type
from src.validators.kz.legal_trade import validate_legal_trade

WFP_TEXT = """
FORMAL PURCHASE CONTRACT No. HQ/2026/4500096342
Tender number : HQ26RIC04
Supplier
0050083482Vendor Number
Agrosyndicate Kazakhstan LLP
Bostandyk District, Timiryazev Street
Almaty
Kazakhstan
Buyer
World Food Programme
WFP Headquarters
Via Cesare Giulio Viola 68/70
Rome 00148
Italy
eleni.pantiora@wfp.orgProcurement Contact mail:
Payment within 30 days of delivery
500 MT wheat class 3
Total amount USD 125000.00
DAP Incoterms
"""


def test_parse_wfp_contract():
    fields = parse_trade_contract(WFP_TEXT, "Contract_4500096342.pdf")
    assert "4500096342" in fields.get("contract_number", "") or "HQ/2026" in fields.get("contract_number", "")
    assert fields.get("tender_number") == "HQ26RIC04"
    assert len(fields.get("parties", [])) >= 2
    seller = next(p for p in fields["parties"] if p["role"] == "seller")
    assert "Agrosyndicate" in seller["name"]
    buyer = next(p for p in fields["parties"] if p["role"] == "buyer")
    assert "World Food Programme" in buyer["name"]


def test_resolve_operation_type_sales():
    fields = {"parties": [{"role": "seller", "name": "Test KZ", "bin": "123456789012"}]}
    assert resolve_operation_type("123456789012", fields) == "sales"


def test_validate_legal_trade_lines():
    fields = {
        "contract_number": "C-001",
        "lines": [{"quantity": 100, "unit_price": 10, "line_amount": 1000}],
        "total_amount": 1000,
    }
    errors, warnings = validate_legal_trade(fields)
    assert errors == []
