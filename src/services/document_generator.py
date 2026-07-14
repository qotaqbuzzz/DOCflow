"""Render plain-text documents from structured fields for the ERP generator."""
from __future__ import annotations

from typing import Any

DOC_TYPE_LABELS: dict[str, str] = {
    "esf": "Electronic Invoice (ESF)",
    "invoice": "Invoice for Payment",
    "waybill": "Waybill",
    "act": "Act of Completion",
    "payment_invoice": "Payment Invoice",
    "reconciliation_act": "Reconciliation Act",
    "payment_order": "Payment Order",
    "bank_statement": "Bank Statement",
    "employment_contract": "Employment Contract",
    "hiring_order": "Hiring Order",
    "timesheet": "Timesheet",
    "dismissal_order": "Dismissal Order",
    "supply_contract": "Договор поставки",
    "service_contract": "Договор услуг",
    "lease_contract": "Договор аренды",
    "framework_agreement": "Рамочный договор",
    "work_contract": "Договор подряда",
    "agency_agreement": "Агентский договор",
    "poa": "Power of Attorney",
    "charter": "Company Charter",
    "registration_certificate": "Registration Certificate",
    "word": "Word Document (.docx)",
}


def _g(fields: dict[str, Any], key: str, default: str = "—") -> str:
    val = fields.get(key)
    if val is None or val == "":
        return default
    return str(val)


def _render_esf(fields: dict[str, Any]) -> str:
    return "\n".join([
        f"Электронная счёт-фактура ЭСФ № {_g(fields, 'doc_number')}",
        f"Дата: {_g(fields, 'doc_date')}",
        f"Поставщик БИН: {_g(fields, 'seller_bin')}",
        f"Покупатель БИН: {_g(fields, 'buyer_bin')}",
        f"Сумма: {_g(fields, 'total')} KZT",
        f"НДС: {_g(fields, 'vat_amount', '0')} KZT",
    ])


def _render_payment_order(fields: dict[str, Any]) -> str:
    return "\n".join([
        f"Платёжное поручение № {_g(fields, 'doc_number')}",
        f"Дата: {_g(fields, 'payment_date')}",
        f"Сумма: {_g(fields, 'amount')} KZT",
        f"Бенефициар БИН: {_g(fields, 'counterparty_bin')}",
        f"Назначение платежа: {_g(fields, 'purpose')}",
    ])


def _render_employment(fields: dict[str, Any]) -> str:
    return "\n".join([
        "ТРУДОВОЙ ДОГОВОР",
        f"Работник: {_g(fields, 'employee_name')}",
        f"ИИН: {_g(fields, 'employee_iin')}",
        f"Работодатель БИН: {_g(fields, 'employer_bin')}",
        f"Должность: {_g(fields, 'position')}",
        f"Дата начала: {_g(fields, 'start_date')}",
    ])



def _render_act(fields: dict[str, Any]) -> str:
    return "\n".join([
        f"Акт выполненных работ № {_g(fields, 'doc_number')}",
        f"Дата: {_g(fields, 'doc_date')}",
        f"Исполнитель БИН: {_g(fields, 'seller_bin')}",
        f"Заказчик БИН: {_g(fields, 'buyer_bin')}",
        f"Сумма: {_g(fields, 'total')} KZT",
    ])


def _render_waybill(fields: dict[str, Any]) -> str:
    return "\n".join([
        f"Товарная накладная № {_g(fields, 'doc_number')}",
        f"Дата: {_g(fields, 'doc_date')}",
        f"Поставщик БИН: {_g(fields, 'seller_bin')}",
    ])


def _render_reconciliation(fields: dict[str, Any]) -> str:
    return "\n".join([
        f"Акт сверки взаиморасчётов № {_g(fields, 'doc_number')}",
        f"Дата: {_g(fields, 'doc_date')}",
        f"Сторона А БИН: {_g(fields, 'party_a_bin')}",
        f"Сторона Б БИН: {_g(fields, 'party_b_bin')}",
    ])


def _render_bank_statement(fields: dict[str, Any]) -> str:
    return "\n".join([
        "Выписка по счёту",
        f"Счёт: {_g(fields, 'account_number')}",
        f"Период с: {_g(fields, 'statement_period_from')}",
        f"Период по: {_g(fields, 'statement_period_to', '—')}",
    ])


def _render_service_contract(fields: dict[str, Any]) -> str:
    admin = fields.get("admin") if isinstance(fields.get("admin"), dict) else {}
    return "\n".join([
        "Договор оказания услуг",
        f"Номер договора: {_g(admin, 'contract_id', _g(fields, 'contract_number'))}",
        f"Дата подписания: {_g(admin, 'signing_date', _g(fields, 'contract_date'))}",
    ])


def _party_by_role(fields: dict[str, Any], role: str) -> dict[str, Any]:
    parties = fields.get("parties")
    if not isinstance(parties, list):
        return {}
    for party in parties:
        if isinstance(party, dict) and party.get("role") == role:
            return party
    return {}


def _render_supply_contract(fields: dict[str, Any]) -> str:
    admin = fields.get("admin") if isinstance(fields.get("admin"), dict) else {}
    financial = fields.get("financial") if isinstance(fields.get("financial"), dict) else {}
    seller = _party_by_role(fields, "seller")
    buyer = _party_by_role(fields, "buyer")
    lines = [
        "Договор поставки",
        f"Номер договора: {_g(admin, 'contract_id', _g(fields, 'contract_number'))}",
        f"Дата подписания: {_g(admin, 'signing_date', _g(fields, 'contract_date'))}",
    ]
    if seller.get("legal_name"):
        lines.append(f"Продавец: {_g(seller, 'legal_name')}")
    if seller.get("signatory_name"):
        lines.append(f"Директор (продавец): {_g(seller, 'signatory_name')}")
    if buyer.get("legal_name"):
        lines.append(f"Покупатель: {_g(buyer, 'legal_name')}")
    if buyer.get("signatory_name"):
        lines.append(f"Директор (покупатель): {_g(buyer, 'signatory_name')}")
    lines.append(f"Валюта: {_g(financial, 'currency', 'KZT')}")
    return "\n".join(lines)


def _render_generic(doc_type: str, fields: dict[str, Any]) -> str:
    label = DOC_TYPE_LABELS.get(doc_type, doc_type)
    lines = [label, ""]
    for key, value in sorted(fields.items()):
        if key.startswith("_") or key == "doc_type":
            continue
        if isinstance(value, (dict, list)):
            continue
        lines.append(f"{key}: {value}")
    return "\n".join(lines) if len(lines) > 2 else f"{label}\n\n(Generated document)"


_RENDERERS: dict[str, Any] = {
    "esf": _render_esf,
    "payment_order": _render_payment_order,
    "employment_contract": _render_employment,
    "act": _render_act,
    "waybill": _render_waybill,
    "reconciliation_act": _render_reconciliation,
    "bank_statement": _render_bank_statement,
    "service_contract": _render_service_contract,
    "supply_contract": _render_supply_contract,
}


def render_document_text(doc_type: str, fields: dict[str, Any]) -> str:
    renderer = _RENDERERS.get(doc_type)
    if renderer:
        return renderer(fields)
    return _render_generic(doc_type, fields)


def default_filename(doc_type: str, fields: dict[str, Any], *, extension: str = "docx") -> str:
    admin = fields.get("admin") if isinstance(fields.get("admin"), dict) else {}
    ref = (
        fields.get("doc_number")
        or admin.get("contract_id")
        or fields.get("employee_name")
        or fields.get("form_code")
    )
    slug = str(ref).replace(" ", "_")[:40] if ref else "generated"
    ext = extension.lstrip(".")
    return f"{doc_type}_{slug}.{ext}"
