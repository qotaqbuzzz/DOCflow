"""Seller defaults from company card."""
import uuid

import pytest

from src.models.database import SessionLocal, init_db
from src.models.orm import Tenant
from src.services.company_profile import apply_company_as_seller, default_company_profile


@pytest.fixture()
def db():
    init_db()
    session = SessionLocal()
    try:
        yield session
    finally:
        session.close()


def test_apply_company_replaces_demo_seller(db):
    suffix = uuid.uuid4().hex[:8]
    tenant = Tenant(bin=f"8888{suffix}01"[:12], name="Demo TOO Almaty")
    db.add(tenant)
    db.flush()
    profile = default_company_profile(tenant)
    profile["legal_name"] = "ТОО «Алматы Трейд»"
    tenant.settings_json = {"company_profile": profile}

    fields = {
        "doc_type": "supply_contract",
        "parties": [{"role": "seller", "legal_name": "Demo TOO Almaty"}],
    }
    out = apply_company_as_seller(db, tenant.id, fields)
    seller = next(p for p in out["parties"] if p["role"] == "seller")
    assert seller["legal_name"] == "ТОО «Алматы Трейд»"


def test_apply_company_skips_real_seller(db):
    suffix = uuid.uuid4().hex[:8]
    tenant = Tenant(bin=f"7777{suffix}01"[:12], name="Demo TOO")
    db.add(tenant)
    db.flush()

    fields = {
        "parties": [{"role": "seller", "legal_name": "ТОО Реальный Партнёр"}],
    }
    out = apply_company_as_seller(db, tenant.id, fields)
    seller = next(p for p in out["parties"] if p["role"] == "seller")
    assert seller["legal_name"] == "ТОО Реальный Партнёр"
