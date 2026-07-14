"""Registry of rule-based document parsers by doc_type."""
from src.agents.parsers.accounting_act import parse_act
from src.agents.parsers.accounting_esf import parse_esf
from src.agents.parsers.accounting_reconciliation import parse_reconciliation_act
from src.agents.parsers.accounting_waybill import parse_waybill
from src.agents.parsers.bank_payment import parse_payment_order
from src.agents.parsers.bank_statement import parse_bank_statement
from src.agents.parsers.hr_employment import parse_employment_contract
from src.agents.parsers.legal_service import parse_service_contract

PARSERS: dict[str, object] = {
    "esf": parse_esf,
    "payment_order": parse_payment_order,
    "act": parse_act,
    "waybill": parse_waybill,
    "bank_statement": parse_bank_statement,
    "employment_contract": parse_employment_contract,
    "service_contract": parse_service_contract,
    "reconciliation_act": parse_reconciliation_act,
}


def parse_by_doc_type(doc_type: str | None, text: str, filename: str = "") -> dict:
    if not doc_type:
        return {}
    fn = PARSERS.get(doc_type)
    if not fn:
        return {}
    return fn(text, filename)
