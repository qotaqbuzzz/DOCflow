"""Generate sequential contract reference numbers per tenant."""
from __future__ import annotations

import re
import uuid
from datetime import datetime, timezone

from sqlalchemy.orm import Session

from src.models.enums import DocumentCategory
from src.models.legal_trade import LegalTradeContract
from src.models.orm import Document, Extraction

CONTRACT_ID_DOC_TYPES = frozenset({
    "supply_contract",
    "service_contract",
    "lease_contract",
    "framework_agreement",
    "work_contract",
    "agency_agreement",
})

DOC_TYPE_PREFIX = {
    "supply_contract": "SPLY",
    "service_contract": "SVC",
    "lease_contract": "LEASE",
    "framework_agreement": "FWK",
    "work_contract": "WORK",
    "agency_agreement": "AGN",
}
DOCUMENT_KIND_PREFIX = {
    "supplemental_agreement": "DS",
    "specification": "SPEC",
    "appendix": "APP",
    "amendment": "AMD",
    "protocol": "PRT",
}
CHILD_KINDS_WITH_PARENT_REF = frozenset({
    "supplemental_agreement",
    "specification",
})
DEFAULT_PREFIX = "CTR"


def _prefix_for(doc_type: str | None, document_kind: str | None = None) -> str:
    if document_kind and document_kind != "main_contract":
        kind_prefix = DOCUMENT_KIND_PREFIX.get(document_kind)
        if kind_prefix:
            return kind_prefix
    if doc_type and doc_type in DOC_TYPE_PREFIX:
        return DOC_TYPE_PREFIX[doc_type]
    return DEFAULT_PREFIX


def _sequence_pattern(prefix: str, year: int) -> re.Pattern[str]:
    return re.compile(rf"^{re.escape(prefix)}-{year}-(\d+)$", re.IGNORECASE)


def _child_ref_pattern(parent_number: str, kind_suffix: str) -> re.Pattern[str]:
    parent = re.escape(parent_number.strip())
    suffix = re.escape(kind_suffix)
    return re.compile(rf"^{parent}-{suffix}-(\d{{2}})$", re.IGNORECASE)


def _iter_contract_refs(db: Session, tenant_id: uuid.UUID):
    for (contract_number,) in db.query(LegalTradeContract.contract_number).filter(
        LegalTradeContract.tenant_id == tenant_id,
        LegalTradeContract.contract_number.isnot(None),
    ):
        if contract_number:
            yield str(contract_number).strip()

    rows = (
        db.query(Extraction.fields_json)
        .join(Document, Extraction.document_id == Document.id)
        .filter(
            Document.tenant_id == tenant_id,
            Document.category == DocumentCategory.LEGAL,
        )
    )
    for (fields_json,) in rows:
        if not isinstance(fields_json, dict):
            continue
        admin = fields_json.get("admin") if isinstance(fields_json.get("admin"), dict) else {}
        ref = admin.get("contract_id") or fields_json.get("contract_number")
        if ref:
            yield str(ref).strip()


def _collect_sequences(db: Session, tenant_id: uuid.UUID, prefix: str, year: int) -> list[int]:
    pattern = _sequence_pattern(prefix, year)
    sequences: list[int] = []
    for ref in _iter_contract_refs(db, tenant_id):
        match = pattern.match(ref)
        if match:
            sequences.append(int(match.group(1)))
    return sequences


def _collect_child_sequences(
    db: Session,
    tenant_id: uuid.UUID,
    parent_number: str,
    kind_suffix: str,
) -> list[int]:
    pattern = _child_ref_pattern(parent_number, kind_suffix)
    sequences: list[int] = []
    for ref in _iter_contract_refs(db, tenant_id):
        match = pattern.match(ref)
        if match:
            sequences.append(int(match.group(1)))
    return sequences


def next_contract_id(
    db: Session,
    tenant_id: uuid.UUID,
    doc_type: str | None = None,
    document_kind: str | None = None,
    parent_contract_number: str | None = None,
) -> str:
    """Return the next contract reference for a tenant."""
    kind = document_kind if document_kind and document_kind != "main_contract" else None
    if kind in CHILD_KINDS_WITH_PARENT_REF:
        parent_ref = (parent_contract_number or "").strip()
        if not parent_ref:
            raise ValueError("parent_contract_number is required for supplemental agreements and specifications")
        kind_suffix = DOCUMENT_KIND_PREFIX[kind]
        sequences = _collect_child_sequences(db, tenant_id, parent_ref, kind_suffix)
        seq = max(sequences, default=0) + 1
        return f"{parent_ref}-{kind_suffix}-{seq:02d}"

    prefix = _prefix_for(doc_type, kind)
    year = datetime.now(timezone.utc).year
    sequences = _collect_sequences(db, tenant_id, prefix, year)
    seq = max(sequences, default=0) + 1
    return f"{prefix}-{year}-{seq:04d}"


def has_contract_id(fields: dict) -> bool:
    admin = fields.get("admin") if isinstance(fields.get("admin"), dict) else {}
    ref = admin.get("contract_id") or fields.get("contract_number")
    return bool(ref and str(ref).strip())


def ensure_contract_id_in_fields(
    db: Session,
    tenant_id: uuid.UUID,
    doc_type: str,
    fields: dict,
) -> dict:
    """Fill admin.contract_id when missing for generated legal contracts."""
    admin = fields.get("admin") if isinstance(fields.get("admin"), dict) else {}
    document_kind = admin.get("document_kind") or fields.get("document_kind")
    kind = str(document_kind) if document_kind else None
    if doc_type not in CONTRACT_ID_DOC_TYPES and not (kind and kind != "main_contract"):
        return fields
    if has_contract_id(fields):
        return fields
    parent_number = admin.get("parent_contract_number") or fields.get("parent_contract_number")
    contract_id = next_contract_id(
        db,
        tenant_id,
        doc_type,
        kind,
        str(parent_number) if parent_number else None,
    )
    merged = dict(fields)
    admin = dict(merged["admin"]) if isinstance(merged.get("admin"), dict) else {}
    admin["contract_id"] = contract_id
    admin["contract_title"] = contract_id
    merged["admin"] = admin
    merged.setdefault("contract_number", contract_id)
    return merged
