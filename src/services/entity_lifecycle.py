"""Soft-delete and archive helpers for contracts, documents, counterparties."""
from __future__ import annotations

import uuid

from fastapi import HTTPException
from sqlalchemy.orm import Session

from src.models.enums import AuditAction, DocumentStatus
from src.models.orm import AuditEvent, Document
from src.models.legal_trade import LegalContractParty, LegalTradeContract
from src.models.counterparty import Counterparty

CONTRACT_DELETABLE_STATUSES = frozenset({"draft", "rejected"})
DOCUMENT_UNDELETABLE_STATUSES = frozenset({DocumentStatus.APPROVED.value})


def archive_or_delete_contract(db: Session, contract_id: uuid.UUID, *, archive: bool = False) -> dict:
    c = db.query(LegalTradeContract).filter(LegalTradeContract.id == contract_id).first()
    if not c:
        raise HTTPException(404, "Contract not found")
    status = (c.status or "active").lower()
    if archive:
        if status in ("archived", "deleted"):
            raise HTTPException(409, "Contract already archived or deleted")
        c.status = "archived"
        action = "archive"
    else:
        if status not in CONTRACT_DELETABLE_STATUSES:
            raise HTTPException(
                409,
                f"Cannot delete contract with status '{status}'. Only draft or rejected contracts can be deleted.",
            )
        c.status = "deleted"
        action = "delete"
    db.add(
        AuditEvent(
            entity_type="legal_trade_contract",
            entity_id=c.id,
            action=AuditAction.EDIT,
            diff_json={"lifecycle_action": action, "status": c.status},
        )
    )
    db.commit()
    return {"id": str(c.id), "status": c.status, "action": action}


def soft_delete_document(db: Session, document_id: uuid.UUID) -> dict:
    doc = db.query(Document).filter(Document.id == document_id).first()
    if not doc:
        raise HTTPException(404, "Document not found")
    if doc.status in DOCUMENT_UNDELETABLE_STATUSES:
        raise HTTPException(409, "Cannot delete an approved document")
    prev = doc.status
    doc.status = DocumentStatus.DELETED.value
    db.add(
        AuditEvent(
            entity_type="document",
            entity_id=doc.id,
            action=AuditAction.EDIT,
            diff_json={"lifecycle_action": "delete", "previous_status": prev, "status": doc.status},
        )
    )
    db.commit()
    return {"id": str(doc.id), "status": doc.status}


def delete_counterparty(db: Session, counterparty_id: uuid.UUID) -> dict:
    cp = db.query(Counterparty).filter(Counterparty.id == counterparty_id).first()
    if not cp:
        raise HTTPException(404, "Counterparty not found")
    links = db.query(LegalContractParty).filter(LegalContractParty.counterparty_id == cp.id).count()
    if links:
        raise HTTPException(409, f"Cannot delete counterparty linked to {links} contract(s)")
    cp_id = cp.id
    db.delete(cp)
    db.add(
        AuditEvent(
            entity_type="counterparty",
            entity_id=cp_id,
            action=AuditAction.EDIT,
            diff_json={"lifecycle_action": "delete"},
        )
    )
    db.commit()
    return {"ok": True, "id": str(cp_id)}


def patch_contract_metadata(db: Session, contract_id: uuid.UUID, body: dict) -> dict:
    from datetime import date

    c = db.query(LegalTradeContract).filter(LegalTradeContract.id == contract_id).first()
    if not c:
        raise HTTPException(404, "Contract not found")
    fields = dict(c.fields_json or {})
    admin = dict(fields.get("admin") or {}) if isinstance(fields.get("admin"), dict) else {}
    changed: dict = {}

    if "paper_copy_issued" in body:
        val = bool(body["paper_copy_issued"])
        fields["paper_copy_issued"] = val
        admin["paper_copy_issued"] = val
        changed["paper_copy_issued"] = val
    if "paper_copy_date" in body:
        fields["paper_copy_date"] = body["paper_copy_date"]
        admin["paper_copy_date"] = body["paper_copy_date"]
        changed["paper_copy_date"] = body["paper_copy_date"]
    if "contract_number" in body:
        c.contract_number = str(body["contract_number"]) if body["contract_number"] is not None else None
        changed["contract_number"] = c.contract_number
    for field_name, attr in (
        ("contract_date", "contract_date"),
        ("valid_from", "valid_from"),
        ("valid_until", "valid_until"),
    ):
        if field_name in body:
            raw = body[field_name]
            if raw is None or raw == "":
                setattr(c, attr, None)
            else:
                setattr(c, attr, date.fromisoformat(str(raw)[:10]))
            changed[field_name] = str(getattr(c, attr)) if getattr(c, attr) else None
    if admin:
        fields["admin"] = admin
    c.fields_json = fields
    if changed:
        db.add(
            AuditEvent(
                entity_type="legal_trade_contract",
                entity_id=c.id,
                action=AuditAction.EDIT,
                diff_json=changed,
            )
        )
    db.commit()
    return {
        "id": str(c.id),
        "contract_number": c.contract_number,
        "contract_date": str(c.contract_date) if c.contract_date else None,
        "valid_from": str(c.valid_from) if c.valid_from else None,
        "valid_until": str(c.valid_until) if c.valid_until else None,
        "paper_copy_issued": fields.get("paper_copy_issued"),
        "status": c.status,
    }
