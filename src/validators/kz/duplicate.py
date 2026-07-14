"""Duplicate document detection."""
from sqlalchemy.orm import Session

from src.models.orm import AccountingInvoice, BankPayment, LegalContract


CATEGORY_MODELS = {
    "accounting": AccountingInvoice,
    "bank": BankPayment,
    "legal": LegalContract,
}


def check_duplicate(
    db: Session,
    tenant_id,
    category: str,
    doc_number: str | None,
    counterparty_bin: str | None,
    doc_date: str | None,
) -> dict | None:
    if not doc_number:
        return None
    model = CATEGORY_MODELS.get(category)
    if not model:
        return None
    q = db.query(model).filter(
        model.tenant_id == tenant_id,
        model.doc_number == doc_number,
    )
    if counterparty_bin and hasattr(model, "seller_bin"):
        q = q.filter(model.seller_bin == counterparty_bin)
    elif counterparty_bin and hasattr(model, "counterparty_bin"):
        q = q.filter(model.counterparty_bin == counterparty_bin)
    if q.first():
        return {
            "field": "doc_number",
            "message": f"Duplicate document: {doc_number} already exists",
        }
    return None
