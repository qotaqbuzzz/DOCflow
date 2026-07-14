"""Tenant company card (наша организация) stored in settings_json."""
from __future__ import annotations

import re
import uuid

from sqlalchemy.orm import Session

from src.models.orm import Tenant

PROFILE_KEY = "company_profile"


def default_company_profile(tenant: Tenant) -> dict:
    existing = (tenant.settings_json or {}).get(PROFILE_KEY) or {}
    return {
        "legal_name": existing.get("legal_name") or tenant.name,
        "short_name": existing.get("short_name") or tenant.name,
        "bin": existing.get("bin") or tenant.bin,
        "iin": existing.get("iin"),
        "kbe": existing.get("kbe"),
        "entity_type": existing.get("entity_type") or "ТОО",
        "industry": existing.get("industry") or tenant.industry,
        "country": existing.get("country") or "Казахстан",
        "legal_address": existing.get("legal_address"),
        "actual_address": existing.get("actual_address"),
        "contact_email": existing.get("contact_email"),
        "contact_phone": existing.get("contact_phone"),
        "website": existing.get("website"),
        "director_name": existing.get("director_name"),
        "director_basis": existing.get("director_basis") or "Устава",
        "accountant_name": existing.get("accountant_name"),
        "bank_name": existing.get("bank_name"),
        "bank_account": existing.get("bank_account"),
        "bic": existing.get("bic"),
        "swift": existing.get("swift"),
        "notes": existing.get("notes"),
    }


def get_company_profile(db: Session, tenant_id: uuid.UUID) -> dict | None:
    tenant = db.query(Tenant).filter(Tenant.id == tenant_id).first()
    if not tenant:
        return None
    profile = default_company_profile(tenant)
    return {
        "tenant_id": str(tenant.id),
        "tenant_name": tenant.name,
        "bin": tenant.bin,
        "profile": profile,
        "updated_at": str(tenant.created_at),
    }


def update_company_profile(db: Session, tenant_id: uuid.UUID, patch: dict) -> dict:
    tenant = db.query(Tenant).filter(Tenant.id == tenant_id).first()
    if not tenant:
        raise ValueError("Tenant not found")
    settings = dict(tenant.settings_json or {})
    current = default_company_profile(tenant)
    allowed_keys = set(current.keys())
    for key, value in patch.items():
        if key not in allowed_keys:
            continue
        if value is None:
            current[key] = None
        elif isinstance(value, str):
            current[key] = value.strip() or None
        else:
            current[key] = value
    settings[PROFILE_KEY] = current
    tenant.settings_json = settings
    if current.get("legal_name"):
        tenant.name = str(current["legal_name"]).strip()
    db.flush()
    return get_company_profile(db, tenant_id) or {}



_PLACEHOLDER_SELLER_RE = re.compile(r"\b(демо|demo)\b", re.IGNORECASE)


def is_placeholder_seller_name(name: str | None) -> bool:
    if not name or not str(name).strip():
        return True
    return bool(_PLACEHOLDER_SELLER_RE.search(str(name)))


def apply_company_as_seller(db: Session, tenant_id: uuid.UUID, fields: dict) -> dict:
    """Pre-fill seller party from company card when empty or demo placeholder."""
    from src.services.extraction_datasets import assign_field_path, resolve_field_path

    tenant = db.query(Tenant).filter(Tenant.id == tenant_id).first()
    if not tenant:
        return fields

    profile = default_company_profile(tenant)
    legal_name = (profile.get("legal_name") or tenant.name or "").strip()
    bin_val = (profile.get("bin") or tenant.bin or "").strip()
    if not legal_name:
        return fields

    out = dict(fields or {})
    current = resolve_field_path(out, "parties[role=seller].legal_name")
    if current is None:
        raw = out.get("seller")
        current = raw if isinstance(raw, str) else None
    current_s = str(current).strip() if current else ""
    if current_s and not is_placeholder_seller_name(current_s):
        return out

    assign_field_path(out, "parties[role=seller].legal_name", legal_name)
    assign_field_path(out, "parties[role=seller].name", legal_name)
    out["seller"] = legal_name
    if bin_val:
        assign_field_path(out, "parties[role=seller].bin", bin_val)
    return out

def seed_default_company_profiles(db: Session) -> int:
    updated = 0
    for tenant in db.query(Tenant).all():
        settings = dict(tenant.settings_json or {})
        if PROFILE_KEY in settings and settings[PROFILE_KEY].get("legal_name"):
            continue
        profile = default_company_profile(tenant)
        if tenant.bin == "123456789012":
            profile.update({
                "legal_name": "ТОО «Алматы Трейд»",
                "short_name": "Алматы Трейд",
                "legal_address": "г. Алматы, пр. Абая 150, офис 401",
                "actual_address": "г. Алматы, пр. Абая 150, офис 401",
                "contact_email": "info@almaty-trade.kz",
                "contact_phone": "+7 (727) 300-12-34",
                "director_name": "Серик Жолдасов",
                "accountant_name": "Жанар Садыкова",
                "bank_name": "АО «Kaspi Bank»",
                "bank_account": "KZ86125KZT1001300103",
                "bic": "CASPKZKA",
            })
        settings[PROFILE_KEY] = profile
        tenant.settings_json = settings
        updated += 1
    return updated
