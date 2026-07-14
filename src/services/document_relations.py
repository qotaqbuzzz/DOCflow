"""Resolve parent, child, and linked documents for a document card."""
from __future__ import annotations

import re
import unicodedata
import uuid

from sqlalchemy.orm import Session

from src.models.contract_workflow import ContractDocumentLink
from src.models.legal_trade import LegalTradeContract
from src.models.orm import Document, Extraction
from src.services.document_kinds import DOCUMENT_KIND_LABELS, MAIN_DOCUMENT_KIND, default_document_kind

RELATION_LABELS = {
    "parent": "Основной договор",
    "child": "Связанный документ",
    "linked": "Привязанный документ",
}

_HOMOGLYPHS = str.maketrans(
    {
        "А": "A",
        "В": "B",
        "С": "C",
        "Е": "E",
        "Н": "H",
        "К": "K",
        "М": "M",
        "О": "O",
        "Р": "P",
        "Т": "T",
        "Х": "X",
        "а": "a",
        "в": "b",
        "с": "c",
        "е": "e",
        "н": "h",
        "к": "k",
        "м": "m",
        "о": "o",
        "р": "p",
        "т": "t",
        "х": "x",
    }
)


def _admin_section(fields: dict | None) -> dict:
    admin = (fields or {}).get("admin")
    return admin if isinstance(admin, dict) else {}


def _normalize_contract_number(value: str | None) -> str:
    if not value:
        return ""
    text = unicodedata.normalize("NFKC", str(value)).translate(_HOMOGLYPHS)
    text = text.casefold()
    return re.sub(r"\s+", "", text)


def _extraction_score(fields: dict | None) -> int:
    admin = _admin_section(fields)
    score = 0
    if admin.get("parent_contract_id"):
        score += 20
    if admin.get("parent_contract_number"):
        score += 10
    if admin.get("parent_document_id"):
        score += 10
    if admin.get("document_kind"):
        score += 5
    if admin.get("contract_id") or (fields or {}).get("contract_number"):
        score += 2
    return score


def _best_extraction(db: Session, document_id: uuid.UUID) -> Extraction | None:
    rows = (
        db.query(Extraction)
        .filter(Extraction.document_id == document_id)
        .order_by(Extraction.created_at.desc())
        .all()
    )
    if not rows:
        return None
    approved = [row for row in rows if row.is_approved]
    pool = approved or rows
    return max(pool, key=lambda row: (_extraction_score(row.fields_json), row.created_at))


def _contract_for_extraction(db: Session, extraction_id: uuid.UUID) -> LegalTradeContract | None:
    return (
        db.query(LegalTradeContract)
        .filter(LegalTradeContract.extraction_id == extraction_id)
        .first()
    )


def _contract_for_document(db: Session, document_id: uuid.UUID) -> LegalTradeContract | None:
    ext = _best_extraction(db, document_id)
    if not ext:
        return None
    return _contract_for_extraction(db, ext.id)


def _document_id_for_contract(
    db: Session,
    contract_id: uuid.UUID,
    *,
    exclude_document_id: uuid.UUID | None = None,
) -> uuid.UUID | None:
    contract = db.query(LegalTradeContract).filter(LegalTradeContract.id == contract_id).first()
    if not contract:
        return None
    ext = db.query(Extraction).filter(Extraction.id == contract.extraction_id).first()
    if not ext:
        return None
    if exclude_document_id and ext.document_id == exclude_document_id:
        return None
    return ext.document_id


def _document_id_for_contract_number(
    db: Session,
    tenant_id: uuid.UUID,
    contract_number: str,
    *,
    exclude_document_id: uuid.UUID | None = None,
) -> uuid.UUID | None:
    target = _normalize_contract_number(contract_number)
    if not target:
        return None

    matches: list[tuple[LegalTradeContract, Extraction]] = []
    contracts = (
        db.query(LegalTradeContract)
        .filter(LegalTradeContract.tenant_id == tenant_id)
        .order_by(LegalTradeContract.created_at.asc())
        .all()
    )
    for contract in contracts:
        if _normalize_contract_number(contract.contract_number) != target:
            continue
        ext = db.query(Extraction).filter(Extraction.id == contract.extraction_id).first()
        if not ext or (exclude_document_id and ext.document_id == exclude_document_id):
            continue
        matches.append((contract, ext))

    if not matches:
        return None

    def rank(item: tuple[LegalTradeContract, Extraction]) -> tuple[int, object]:
        contract, ext = item
        fields = ext.fields_json or {}
        kind = default_document_kind(fields)
        kind_rank = 0 if kind == MAIN_DOCUMENT_KIND else 1
        return (kind_rank, contract.created_at)

    _, best_ext = sorted(matches, key=rank)[0]
    return best_ext.document_id


def _document_item(
    doc: Document,
    fields: dict | None,
    relation: str,
    relation_label: str | None = None,
) -> dict:
    admin = _admin_section(fields)
    kind = admin.get("document_kind") or default_document_kind(fields or {})
    kind_label = DOCUMENT_KIND_LABELS.get(str(kind), str(kind))
    contract_number = admin.get("contract_id") or (fields or {}).get("contract_number")
    title = admin.get("contract_title") or doc.filename
    if relation == "child":
        rel_label = relation_label or kind_label
    else:
        rel_label = relation_label or RELATION_LABELS.get(relation, relation)
    return {
        "document_id": str(doc.id),
        "relation": relation,
        "relation_label": rel_label,
        "document_kind": str(kind),
        "document_kind_label": kind_label,
        "title": title,
        "contract_number": str(contract_number) if contract_number else None,
        "filename": doc.filename,
        "status": doc.status,
    }


def _resolve_parent_document_id(
    db: Session,
    fields: dict,
    *,
    current_document_id: uuid.UUID,
    tenant_id: uuid.UUID,
) -> uuid.UUID | None:
    admin = _admin_section(fields)

    parent_doc_raw = admin.get("parent_document_id")
    if parent_doc_raw:
        try:
            parent_doc_id = uuid.UUID(str(parent_doc_raw))
            if parent_doc_id != current_document_id:
                parent_doc = db.query(Document).filter(Document.id == parent_doc_id).first()
                if parent_doc:
                    return parent_doc_id
        except (ValueError, TypeError):
            pass

    parent_contract_raw = admin.get("parent_contract_id") or fields.get("parent_contract_id")
    if parent_contract_raw:
        try:
            parent_cid = uuid.UUID(str(parent_contract_raw))
            resolved = _document_id_for_contract(
                db,
                parent_cid,
                exclude_document_id=current_document_id,
            )
            if resolved:
                return resolved
        except (ValueError, TypeError):
            pass

    parent_number = admin.get("parent_contract_number") or fields.get("parent_contract_number")
    if parent_number:
        return _document_id_for_contract_number(
            db,
            tenant_id,
            str(parent_number),
            exclude_document_id=current_document_id,
        )

    return None


def _fields_for_document(db: Session, document_id: uuid.UUID) -> dict:
    ext = _best_extraction(db, document_id)
    return ext.fields_json if ext and ext.fields_json else {}


def _child_matches_parent(
    other_fields: dict,
    *,
    document_id: uuid.UUID,
    contract_id: str | None,
    contract_number: str | None,
) -> bool:
    other_admin = _admin_section(other_fields)
    parent_doc = other_admin.get("parent_document_id")
    if parent_doc and str(parent_doc) == str(document_id):
        return True

    if contract_id:
        other_parent_contract = other_admin.get("parent_contract_id") or other_fields.get("parent_contract_id")
        if other_parent_contract and str(other_parent_contract) == contract_id:
            return True

    if contract_number:
        other_parent_number = other_admin.get("parent_contract_number") or other_fields.get("parent_contract_number")
        if other_parent_number and _normalize_contract_number(str(other_parent_number)) == _normalize_contract_number(
            contract_number
        ):
            return True

    return False


def list_related_documents(db: Session, document_id: uuid.UUID) -> list[dict]:
    doc = db.query(Document).filter(Document.id == document_id).first()
    if not doc:
        return []

    seen: set[str] = {str(document_id)}
    items: list[dict] = []

    def add(item: dict) -> None:
        did = item.get("document_id")
        if not did or did in seen:
            return
        seen.add(did)
        items.append(item)

    fields = _fields_for_document(db, document_id)
    contract = _contract_for_document(db, document_id)
    contract_id = str(contract.id) if contract else None
    admin = _admin_section(fields)
    contract_number = admin.get("contract_id") or fields.get("contract_number") or (
        contract.contract_number if contract else None
    )

    parent_doc_id = _resolve_parent_document_id(
        db,
        fields,
        current_document_id=document_id,
        tenant_id=doc.tenant_id,
    )
    if parent_doc_id:
        parent_doc = db.query(Document).filter(Document.id == parent_doc_id).first()
        if parent_doc:
            add(_document_item(parent_doc, _fields_for_document(db, parent_doc_id), "parent"))

    tenant_docs = (
        db.query(Document)
        .filter(Document.tenant_id == doc.tenant_id, Document.id != document_id)
        .order_by(Document.created_at.desc())
        .all()
    )
    for other_doc in tenant_docs:
        other_fields = _fields_for_document(db, other_doc.id)
        if not _child_matches_parent(
            other_fields,
            document_id=document_id,
            contract_id=contract_id,
            contract_number=str(contract_number) if contract_number else None,
        ):
            continue
        add(_document_item(other_doc, other_fields, "child"))

    if contract:
        links = (
            db.query(ContractDocumentLink)
            .filter(ContractDocumentLink.contract_id == contract.id)
            .all()
        )
        for link in links:
            if str(link.document_id) == str(document_id):
                continue
            linked_doc = db.query(Document).filter(Document.id == link.document_id).first()
            if not linked_doc:
                continue
            add(
                _document_item(
                    linked_doc,
                    _fields_for_document(db, link.document_id),
                    "linked",
                    relation_label=link.title or RELATION_LABELS["linked"],
                )
            )

    return items
