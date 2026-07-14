"""Upsert counterparty master records with dedupe, merge, and lineage."""
from __future__ import annotations

import uuid
from typing import Any

from sqlalchemy.orm import Session

from src.agents.counterparty_mapper import normalize_legal_name, profile_to_row
from src.models.counterparty import Counterparty, CounterpartySource


def _fill_if_empty(existing: Counterparty, row: dict) -> None:
    scalar_cols = (
        "legal_name", "short_name", "entity_type", "bin", "iin", "country",
        "contact_email", "contact_phone", "legal_address", "bank_account",
        "bank_name", "swift", "vendor_number",
    )
    for col in scalar_cols:
        new_val = row.get(col)
        if new_val and not getattr(existing, col):
            setattr(existing, col, new_val)

    incoming = row.get("fields_json") or {}
    stored = dict(existing.fields_json or {})
    for section in ("identity", "tax_registration", "contacts", "address", "banking", "commercial"):
        inc_sec = incoming.get(section) or {}
        if not inc_sec:
            continue
        cur_sec = dict(stored.get(section) or {})
        for k, v in inc_sec.items():
            if v and not cur_sec.get(k):
                cur_sec[k] = v
        stored[section] = cur_sec

    new_iban = (incoming.get("banking") or {}).get("bank_account") or incoming.get("bank_account")
    old_iban = (stored.get("banking") or {}).get("bank_account") or stored.get("bank_account")
    if new_iban and old_iban and new_iban != old_iban:
        history = list(stored.get("banking_history") or [])
        history.append({"bank_account": new_iban, "bank_name": (incoming.get("banking") or {}).get("bank_name")})
        stored["banking_history"] = history

    existing.fields_json = stored


def _find_existing(db: Session, tenant_id, row: dict) -> Counterparty | None:
    bin_val = row.get("bin")
    if bin_val:
        cp = db.query(Counterparty).filter(
            Counterparty.tenant_id == tenant_id,
            Counterparty.bin == bin_val,
        ).first()
        if cp:
            return cp

    name = normalize_legal_name(row.get("legal_name"))
    if not name:
        return None
    candidates = db.query(Counterparty).filter(Counterparty.tenant_id == tenant_id).all()
    for cp in candidates:
        if normalize_legal_name(cp.legal_name) == name:
            return cp
    return None


def upsert_counterparty(
    db: Session,
    tenant_id,
    profile: dict,
    source_meta: dict[str, Any] | None = None,
) -> uuid.UUID:
    row = profile_to_row(profile)
    if not row.get("legal_name") and not row.get("bin"):
        raise ValueError("Counterparty profile requires legal_name or bin")

    existing = _find_existing(db, tenant_id, row)
    if existing:
        _fill_if_empty(existing, row)
        cp = existing
    else:
        cp = Counterparty(tenant_id=tenant_id, **{k: v for k, v in row.items() if k != "fields_json"})
        cp.fields_json = row.get("fields_json") or {}
        db.add(cp)
        db.flush()

    meta = source_meta or {}
    db.add(CounterpartySource(
        counterparty_id=cp.id,
        document_id=meta.get("document_id"),
        extraction_id=meta.get("extraction_id"),
        source_category=meta.get("source_category", "unknown"),
        source_role=meta.get("source_role"),
    ))
    db.flush()
    return cp.id


def update_counterparty_manual(
    db: Session,
    counterparty_id: uuid.UUID,
    profile: dict,
) -> Counterparty:
    """Overwrite counterparty fields from a manual edit form."""
    row = profile_to_row(profile)
    if not row.get("legal_name") and not row.get("bin"):
        raise ValueError("Counterparty profile requires legal_name or bin")

    cp = db.query(Counterparty).filter(Counterparty.id == counterparty_id).first()
    if not cp:
        raise ValueError("Counterparty not found")

    bin_val = row.get("bin")
    if bin_val:
        clash = db.query(Counterparty).filter(
            Counterparty.tenant_id == cp.tenant_id,
            Counterparty.bin == bin_val,
            Counterparty.id != counterparty_id,
        ).first()
        if clash:
            raise ValueError(f"Counterparty with BIN {bin_val} already exists")

    scalar_cols = (
        "legal_name", "short_name", "entity_type", "bin", "iin", "country",
        "contact_email", "contact_phone", "legal_address", "bank_account",
        "bank_name", "swift", "vendor_number",
    )
    for col in scalar_cols:
        setattr(cp, col, row.get(col))

    incoming = row.get("fields_json") or {}
    stored = dict(cp.fields_json or {})
    for section in ("identity", "tax_registration", "contacts", "address", "banking", "commercial"):
        if section in incoming:
            stored[section] = incoming[section]
    cp.fields_json = stored
    db.flush()
    return cp
