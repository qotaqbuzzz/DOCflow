"""DB Load agent — upsert approved records into category datasets."""
from datetime import datetime

from sqlalchemy.orm import Session

from src.models.enums import DocumentCategory
from src.models.orm import (
    AccountingInvoice, BankPayment, CustomRecord, HrContract,
    LegalContract,
)
from src.validators.kz import parse_kz_date


def load_approved_record(
    db: Session,
    tenant_id,
    category: str,
    extraction_id,
    fields: dict,
    schema_id=None,
) -> str:
    loaders = {
        DocumentCategory.ACCOUNTING: _load_accounting,
        DocumentCategory.BANK: _load_bank,
        DocumentCategory.LEGAL: _load_legal,
        DocumentCategory.HR: _load_hr,
        DocumentCategory.CUSTOM: _load_custom,
    }
    loader = loaders.get(category)
    if not loader:
        raise ValueError(f"No loader for category: {category}")
    record_id = loader(db, tenant_id, extraction_id, fields, schema_id)
    return str(record_id)




def _counterparty_meta(db, extraction_id):
    from src.models.orm import Extraction
    ext = db.query(Extraction).filter(Extraction.id == extraction_id).first()
    return {"document_id": ext.document_id if ext else None, "extraction_id": extraction_id}


def _upsert_accounting_counterparties(db, tenant_id, extraction_id, fields):
    from src.agents.counterparty_loader import upsert_counterparty
    from src.agents.counterparty_mapper import from_accounting
    meta_base = _counterparty_meta(db, extraction_id)
    for role in ("seller", "buyer"):
        profile = from_accounting(fields, role)
        if (profile.get("identity") or {}).get("legal_name") or (profile.get("tax_registration") or {}).get("bin"):
            upsert_counterparty(db, tenant_id, profile, source_meta={**meta_base, "source_category": "accounting", "source_role": role})


def _upsert_bank_counterparty(db, tenant_id, extraction_id, fields):
    from src.agents.counterparty_loader import upsert_counterparty
    from src.agents.counterparty_mapper import from_bank_payment
    profile = from_bank_payment(fields)
    if (profile.get("identity") or {}).get("legal_name") or (profile.get("tax_registration") or {}).get("bin"):
        meta = _counterparty_meta(db, extraction_id)
        upsert_counterparty(db, tenant_id, profile, source_meta={**meta, "source_category": "bank", "source_role": "counterparty"})


def _parse_date(value) -> datetime | None:
    if not value:
        return None
    d = parse_kz_date(str(value))
    return datetime.combine(d, datetime.min.time()) if d else None


def _load_accounting(db, tenant_id, extraction_id, fields, _):
    record = AccountingInvoice(
        tenant_id=tenant_id, extraction_id=extraction_id,
        doc_type=fields.get("doc_type", "invoice"),
        doc_number=fields.get("doc_number", ""),
        doc_date=_parse_date(fields.get("doc_date")),
        seller_bin=fields.get("seller_bin"),
        buyer_bin=fields.get("buyer_bin"),
        total=fields.get("total"), vat_amount=fields.get("vat_amount"),
        currency=fields.get("currency", "KZT"), fields_json=fields,
    )
    db.add(record)
    db.flush()
    _upsert_accounting_counterparties(db, tenant_id, extraction_id, fields)
    return record.id


def _load_bank(db, tenant_id, extraction_id, fields, _):
    record = BankPayment(
        tenant_id=tenant_id, extraction_id=extraction_id,
        doc_type=fields.get("doc_type", "payment_order"),
        doc_number=fields.get("doc_number"),
        payment_date=_parse_date(fields.get("payment_date")),
        account_number=fields.get("account_number"),
        counterparty_bin=fields.get("counterparty_bin"),
        amount=fields.get("amount"), purpose=fields.get("purpose"),
        currency=fields.get("currency", "KZT"), fields_json=fields,
    )
    db.add(record)
    db.flush()
    _upsert_bank_counterparty(db, tenant_id, extraction_id, fields)
    return record.id


def _load_legal(db, tenant_id, extraction_id, fields, _):
    from src.services.contract_constants import TRADE_DOC_TYPES
    doc_type = fields.get("doc_type") if isinstance(fields.get("doc_type"), str) else None
    if doc_type in TRADE_DOC_TYPES:
        from src.agents.legal_loader import load_legal_trade
        return load_legal_trade(db, tenant_id, extraction_id, fields)
    return _load_legal_other(db, tenant_id, extraction_id, fields)


def _load_legal_other(db, tenant_id, extraction_id, fields):
    """Non-trade legal documents (POA, charter, etc.) — simple legal_contracts row."""
    admin = fields.get("admin") if isinstance(fields.get("admin"), dict) else {}
    parties = fields.get("parties") if isinstance(fields.get("parties"), list) else []
    party_a = next((p for p in parties if isinstance(p, dict) and p.get("role") in ("seller", "principal", "company")), {})
    party_b = next((p for p in parties if isinstance(p, dict) and p.get("role") in ("buyer", "agent")), {})
    record = LegalContract(
        tenant_id=tenant_id,
        extraction_id=extraction_id,
        doc_type=fields.get("doc_type", "legal_document"),
        doc_number=admin.get("contract_id") or fields.get("doc_number"),
        doc_date=_parse_date(admin.get("signing_date") or fields.get("doc_date")),
        party_a_bin=party_a.get("bin"),
        party_b_bin=party_b.get("bin"),
        contract_subject=fields.get("contract_subject") or fields.get("subject"),
        contract_amount=fields.get("total_amount"),
        fields_json=fields,
    )
    db.add(record)
    db.flush()
    return record.id



def _load_hr(db, tenant_id, extraction_id, fields, _):
    record = HrContract(
        tenant_id=tenant_id, extraction_id=extraction_id,
        doc_type=fields.get("doc_type", "employment_contract"),
        employee_iin=fields.get("employee_iin"),
        employer_bin=fields.get("employer_bin"),
        position=fields.get("position"),
        salary=fields.get("salary"),
        fields_json=fields,
    )
    db.add(record)
    db.flush()
    return record.id


def _load_custom(db, tenant_id, extraction_id, fields, schema_id):
    record = CustomRecord(
        tenant_id=tenant_id, schema_id=schema_id or fields.get("schema_id"),
        extraction_id=extraction_id, fields_json=fields,
    )
    db.add(record)
    db.flush()
    return record.id
