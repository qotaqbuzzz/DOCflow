"""Load legal trade contract extraction into normalized tables."""
from datetime import date, datetime

from sqlalchemy.orm import Session

from src.agents.legal_parser import resolve_operation_type
from src.models.legal_trade import (
    LegalContractCondition, LegalContractDeadline, LegalContractLine,
    LegalContractParty, LegalPaymentTerm, LegalTradeContract,
)
from src.models.orm import Tenant
from src.agents.counterparty_loader import upsert_counterparty
from src.agents.counterparty_mapper import from_legal_party
from src.services.contract_constants import DOC_TYPE_TO_SUBTYPE
from src.validators.kz import parse_kz_date


def _to_date(value) -> date | None:
    if not value:
        return None
    if isinstance(value, date):
        return value
    return parse_kz_date(str(value))


def _section(fields: dict, key: str) -> dict:
    val = fields.get(key)
    return val if isinstance(val, dict) else {}


def _resolve_contract_number(db: Session, tenant_id, fields: dict) -> tuple[str, dict]:
    admin = _section(fields, "admin")
    contract_number = admin.get("contract_id") or fields.get("contract_number")
    if not contract_number or not str(contract_number).strip():
        from src.services.contract_id import next_contract_id

        doc_type = fields.get("doc_type") if isinstance(fields.get("doc_type"), str) else None
        document_kind = admin.get("document_kind") or fields.get("document_kind")
        parent_number = admin.get("parent_contract_number") or fields.get("parent_contract_number")
        contract_number = next_contract_id(
            db,
            tenant_id,
            doc_type,
            str(document_kind) if document_kind else None,
            str(parent_number) if parent_number else None,
        )
        admin = {**admin, "contract_id": contract_number}
        fields = {**fields, "admin": admin, "contract_number": contract_number}
    return str(contract_number), fields


def _apply_scalar_fields(contract: LegalTradeContract, fields: dict, operation_type: str) -> None:
    admin = _section(fields, "admin")
    financial = _section(fields, "financial")
    lifecycle = _section(fields, "lifecycle")
    contract.contract_number = admin.get("contract_id") or fields.get("contract_number") or contract.contract_number
    contract.contract_date = _to_date(admin.get("signing_date") or admin.get("effective_date") or fields.get("contract_date"))
    contract.operation_type = operation_type
    contract.contract_subtype = fields.get("contract_subtype") or DOC_TYPE_TO_SUBTYPE.get(fields.get("doc_type", ""), fields.get("contract_subtype"))
    contract.tender_number = fields.get("tender_number")
    contract.commodity_group = fields.get("commodity_group")
    contract.total_amount = financial.get("total_contract_value") or fields.get("total_amount")
    contract.currency = financial.get("currency") or fields.get("currency", "KZT")
    contract.incoterms = financial.get("incoterms") or fields.get("incoterms")
    contract.payment_method = fields.get("payment_method")
    contract.valid_from = _to_date(fields.get("valid_from"))
    contract.valid_until = _to_date(lifecycle.get("expiration_date") or fields.get("valid_until"))
    contract.language = fields.get("language")
    contract.fields_json = fields


def _replace_children(db: Session, tenant_id, extraction_id, contract: LegalTradeContract, fields: dict, document_id) -> None:
    contract.parties.clear()
    contract.lines.clear()
    contract.deadlines.clear()
    contract.conditions.clear()
    contract.payment_terms.clear()
    db.flush()

    for party in fields.get("parties", []):
        cp_id = None
        if party.get("legal_name") or party.get("name") or party.get("bin"):
            cp_id = upsert_counterparty(
                db, tenant_id, from_legal_party(party),
                source_meta={
                    "document_id": document_id,
                    "extraction_id": extraction_id,
                    "source_category": "legal",
                    "source_role": party.get("role", "other"),
                },
            )
        db.add(LegalContractParty(
            contract_id=contract.id,
            role=party.get("role", "other"),
            name=party.get("legal_name") or party.get("name"),
            bin=party.get("bin") or party.get("tax_id"),
            iin=party.get("iin"),
            rnn=party.get("rnn"),
            address=party.get("address"),
            country=party.get("country"),
            bank_account=party.get("bank_account"),
            bank_name=party.get("bank_name"),
            contact_email=party.get("contact_email"),
            vendor_number=party.get("vendor_number"),
            counterparty_id=cp_id,
            requisites_json=party,
        ))

    for i, line in enumerate(fields.get("lines", []), start=1):
        db.add(LegalContractLine(
            contract_id=contract.id,
            line_no=line.get("line_no", i),
            commodity=line.get("commodity"),
            grade_class=line.get("grade_class"),
            quantity=line.get("quantity"),
            unit=line.get("unit"),
            unit_price=line.get("unit_price"),
            line_amount=line.get("line_amount"),
            currency=line.get("currency") or fields.get("currency"),
            origin_country=line.get("origin_country"),
            delivery_point=line.get("delivery_point"),
            specifications_json=line.get("specifications_json") or {},
        ))

    for dl in fields.get("deadlines", []):
        db.add(LegalContractDeadline(
            contract_id=contract.id,
            deadline_type=dl.get("deadline_type", "custom"),
            due_date=_to_date(dl.get("due_date")),
            due_date_end=_to_date(dl.get("due_date_end")),
            description=dl.get("description"),
        ))

    for cond in fields.get("conditions", []):
        db.add(LegalContractCondition(
            contract_id=contract.id,
            condition_type=cond.get("condition_type", "other"),
            text=cond.get("text"),
            value=cond.get("value"),
        ))

    for pt in fields.get("payment_terms", []):
        db.add(LegalPaymentTerm(
            contract_id=contract.id,
            tranche_no=pt.get("tranche_no", 1),
            amount_pct=pt.get("amount_pct"),
            amount_value=pt.get("amount_value"),
            currency=pt.get("currency"),
            days_after_event=pt.get("days_after_event"),
            trigger_event=pt.get("trigger_event"),
        ))


def _document_id_for_extraction(db: Session, extraction_id) -> object | None:
    from src.models.orm import Extraction
    ext = db.query(Extraction).filter(Extraction.id == extraction_id).first()
    return ext.document_id if ext else None


def upsert_legal_trade(db: Session, tenant_id, extraction_id, fields: dict, *, activate: bool = False) -> str:
    tenant = db.query(Tenant).filter(Tenant.id == tenant_id).first()
    tenant_bin = tenant.bin if tenant else None
    operation_type = resolve_operation_type(tenant_bin or "", fields)

    contract_number, fields = _resolve_contract_number(db, tenant_id, fields)
    document_id = _document_id_for_extraction(db, extraction_id)

    existing = db.query(LegalTradeContract).filter(LegalTradeContract.extraction_id == extraction_id).first()
    if existing:
        _apply_scalar_fields(existing, fields, operation_type)
        existing.status = "active" if activate else "draft"
        _replace_children(db, tenant_id, extraction_id, existing, fields, document_id)
        db.flush()
        return str(existing.id)

    contract = LegalTradeContract(
        tenant_id=tenant_id,
        extraction_id=extraction_id,
        status="active" if activate else "draft",
    )
    _apply_scalar_fields(contract, fields, operation_type)
    db.add(contract)
    db.flush()
    _replace_children(db, tenant_id, extraction_id, contract, fields, document_id)
    db.flush()
    return str(contract.id)


def sync_legal_trade_draft(db: Session, tenant_id, extraction_id, fields: dict) -> str:
    return upsert_legal_trade(db, tenant_id, extraction_id, fields, activate=False)


def load_legal_trade(db: Session, tenant_id, extraction_id, fields: dict) -> str:
    return upsert_legal_trade(db, tenant_id, extraction_id, fields, activate=True)
