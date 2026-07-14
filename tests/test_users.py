"""Tests for tenant users."""
import uuid

import pytest
from fastapi.testclient import TestClient

from src.api.main import app
from src.config import settings
from src.models.database import SessionLocal, init_db
from src.models.orm import Tenant, User
from src.services.user_seed import DEFAULT_USERS, seed_all_tenant_users, seed_tenant_users
from src.services.tenant_cleanup import cleanup_disposable_tenants, is_disposable_tenant, trim_cloned_demo_users

client = TestClient(app)


@pytest.fixture()
def db():
    init_db()
    session = SessionLocal()
    try:
        yield session
    finally:
        session.close()


def test_seed_tenant_users_creates_defaults(db):
    suffix = uuid.uuid4().hex[:8]
    tenant = Tenant(bin=f"9999{suffix}01"[:12], name="Test Org")
    db.add(tenant)
    db.flush()

    users = seed_tenant_users(db, tenant.id)
    db.commit()

    assert len(users) == len(DEFAULT_USERS)
    roles = {u.role for u in users}
    assert roles == {
        "manager", "senior_manager", "accountant", "chief_accountant",
        "lawyer", "finance", "director", "project_manager", "administrator",
    }

    again = seed_tenant_users(db, uuid.UUID(str(tenant.id)))
    assert len(again) == len(DEFAULT_USERS)


def test_seed_all_skips_non_demo_tenants(db):
    suffix = uuid.uuid4().hex[:8]
    tenant = Tenant(bin=f"9999{suffix}02"[:12], name="Another Org")
    db.add(tenant)
    db.commit()

    seed_all_tenant_users(db)
    db.commit()

    assert db.query(User).filter(User.tenant_id == tenant.id).count() == 0


def test_seed_all_repairs_demo_stand(db):
    demo = db.query(Tenant).filter(Tenant.bin == settings.default_tenant_bin).first()
    if not demo:
        demo = Tenant(bin=settings.default_tenant_bin, name="Demo TOO Almaty")
        db.add(demo)
        db.flush()

    before = db.query(User).filter(User.tenant_id == demo.id).count()
    seed_all_tenant_users(db)
    db.commit()
    after = db.query(User).filter(User.tenant_id == demo.id).count()

    assert after >= before
    if before == 0:
        assert after == len(DEFAULT_USERS)


def test_create_tenant_requires_admin():
    suffix = uuid.uuid4().hex[:8]
    payload = {"bin": f"7777{suffix}01"[:12], "name": "New Org Ltd"}
    denied = client.post("/api/v1/tenants", json=payload, params={"scope_role": "manager"})
    assert denied.status_code == 403

    created = client.post("/api/v1/tenants", json=payload, params={"scope_role": "administrator"})
    assert created.status_code == 200
    body = created.json()
    assert body["bin"] == payload["bin"]
    assert body["name"] == payload["name"]


def test_admin_users_list_requires_admin():
    denied = client.get("/api/v1/admin/users", params={"scope_role": "manager"})
    assert denied.status_code == 403

    resp = client.get("/api/v1/admin/users", params={"scope_role": "administrator"})
    assert resp.status_code == 200
    data = resp.json()
    assert isinstance(data, list)
    if data:
        assert "access_summary" in data[0]
        assert "tenant_name" in data[0]


def test_cleanup_removes_disposable_tenants(db):
    suffix = uuid.uuid4().hex[:8]
    junk = Tenant(bin=f"9999{suffix}99"[:12], name="Test Org")
    db.add(junk)
    db.flush()
    junk_id = junk.id
    seed_tenant_users(db, junk.id)
    db.commit()

    stats = cleanup_disposable_tenants(db)
    db.commit()

    assert stats["tenants_removed"] >= 1
    assert not db.query(Tenant).filter(Tenant.id == junk_id).first()


def test_trim_cloned_users_on_real_tenant(db):
    suffix = uuid.uuid4().hex[:8]
    real = Tenant(bin=f"15074000{suffix[:4]}", name="Real Org")
    db.add(real)
    db.flush()
    seed_tenant_users(db, real.id)
    db.commit()

    before = db.query(User).filter(User.tenant_id == real.id).count()
    trimmed = trim_cloned_demo_users(db)
    db.commit()
    after = db.query(User).filter(User.tenant_id == real.id).count()

    assert before == len(DEFAULT_USERS)
    assert trimmed == len(DEFAULT_USERS) - 1
    assert after == 1
    assert db.query(User).filter(User.tenant_id == real.id).first().role == "administrator"


def test_trim_preserves_demo_stand_users(db):
    demo_bin = settings.default_tenant_bin
    tenant = db.query(Tenant).filter(Tenant.bin == demo_bin).first()
    if not tenant:
        tenant = Tenant(bin=demo_bin, name="Demo TOO Almaty")
        db.add(tenant)
        db.flush()
    ensure_missing = __import__("src.services.user_seed", fromlist=["ensure_missing_demo_users"]).ensure_missing_demo_users
    ensure_missing(db, tenant.id)
    db.commit()

    before = db.query(User).filter(User.tenant_id == tenant.id).count()
    trimmed = trim_cloned_demo_users(db)
    db.commit()
    after = db.query(User).filter(User.tenant_id == tenant.id).count()

    assert trimmed == 0
    assert after == before
    assert any(
        u.full_name == "Айгуль Нурланова"
        for u in db.query(User).filter(User.tenant_id == tenant.id).all()
    )


def test_trim_removes_demo_clones_from_production_keep_tenant(db):
    suffix = uuid.uuid4().hex[:8]
    tenant = Tenant(bin=f"15074000{suffix[:4]}", name="Production Org")
    db.add(tenant)
    db.flush()
    seed_tenant_users(db, tenant.id)
    db.commit()

    trimmed = trim_cloned_demo_users(db)
    db.commit()
    remaining = db.query(User).filter(User.tenant_id == tenant.id).all()

    assert trimmed >= len(DEFAULT_USERS) - 1
    assert len(remaining) == 1
    assert remaining[0].role == "administrator"


def test_pm_access_survives_startup_seed(db):
    from src.models.orm import User
    from src.services.tenant_access import get_user_tenant_ids, set_user_tenant_access

    suffix = uuid.uuid4().hex[:8]
    org_a = Tenant(bin=f"15074400{suffix[:4]}", name="Org A")
    org_b = Tenant(bin=f"15074500{suffix[:4]}", name="Org B")
    db.add_all([org_a, org_b])
    db.flush()
    pm = User(tenant_id=org_a.id, full_name="PM User", role="project_manager", is_active=True)
    db.add(pm)
    db.flush()
    set_user_tenant_access(db, pm.id, [org_b.id])
    db.commit()

    seed_all_tenant_users(db)
    db.commit()

    assert get_user_tenant_ids(db, pm.id) == [org_b.id]


def test_pm_role_change_does_not_auto_grant_all_tenants(db):
    from src.models.orm import User, UserTenantAccess
    from src.services.tenant_access import get_user_tenant_ids, set_user_tenant_access

    suffix = uuid.uuid4().hex[:8]
    org_a = Tenant(bin=f"15074800{suffix[:4]}", name="Org A")
    org_b = Tenant(bin=f"15074900{suffix[:4]}", name="Org B")
    org_c = Tenant(bin=f"15074a00{suffix[:4]}", name="Org C")
    db.add_all([org_a, org_b, org_c])
    db.flush()
    user = User(tenant_id=org_a.id, full_name="Worker", role="manager", is_active=True)
    db.add(user)
    db.flush()
    db.add(UserTenantAccess(user_id=user.id, tenant_id=org_b.id))
    db.commit()

    resp = client.patch(
        f"/api/v1/users/{user.id}",
        json={"role": "project_manager"},
        params={"scope_role": "administrator"},
    )
    assert resp.status_code == 200
    assert get_user_tenant_ids(db, user.id) == [org_b.id]


def test_atomic_admin_update_saves_role_and_tenants(db):
    from src.models.orm import User, UserTenantAccess

    suffix = uuid.uuid4().hex[:8]
    home = Tenant(bin=f"15074b00{suffix[:4]}", name="Home Org")
    other = Tenant(bin=f"15074c00{suffix[:4]}", name="Other Org")
    db.add_all([home, other])
    db.flush()
    user = User(tenant_id=home.id, full_name="Atomic User", role="manager", is_active=True)
    db.add(user)
    db.flush()
    db.add(UserTenantAccess(user_id=user.id, tenant_id=home.id))
    db.commit()

    resp = client.patch(
        f"/api/v1/users/{user.id}",
        json={"role": "senior_manager", "is_active": True, "tenant_ids": [str(other.id), str(home.id)]},
        params={"scope_role": "administrator"},
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["role"] == "senior_manager"
    assert body["tenant_ids"] == [str(other.id), str(home.id)]
    db.refresh(user)
    assert user.tenant_id == other.id


def test_admin_users_filter_includes_assigned_access(db):
    from src.models.orm import User, UserTenantAccess
    from src.services.user_access import serialize_admin_user

    suffix = uuid.uuid4().hex[:8]
    home = Tenant(bin=f"15074600{suffix[:4]}", name="Home Org")
    other = Tenant(bin=f"15074700{suffix[:4]}", name="Other Org")
    db.add_all([home, other])
    db.flush()
    user = User(tenant_id=home.id, full_name="Cross Org User", role="manager", is_active=True)
    db.add(user)
    db.flush()
    db.add(UserTenantAccess(user_id=user.id, tenant_id=other.id))
    db.commit()

    rows = [
        serialize_admin_user(db, row)
        for row in db.query(User).filter(User.id == user.id).all()
    ]
    assert str(other.id) in rows[0]["tenant_ids"]


def test_users_for_tenant_includes_access_assignments(db):
    from src.models.orm import User, UserTenantAccess
    from src.services.tenant_access import users_for_tenant

    suffix = uuid.uuid4().hex[:8]
    org_a = Tenant(bin=f"15074200{suffix[:4]}", name="Org A")
    org_b = Tenant(bin=f"15074300{suffix[:4]}", name="Org B")
    db.add_all([org_a, org_b])
    db.flush()
    user = User(tenant_id=org_a.id, full_name="Айгуль Нурланова", role="manager", is_active=True)
    db.add(user)
    db.flush()
    db.add(UserTenantAccess(user_id=user.id, tenant_id=org_b.id))
    db.commit()

    on_b = users_for_tenant(db, org_b.id)
    assert any(u.id == user.id for u in on_b)


def test_set_user_tenant_access_without_home_lock(db):
    from src.models.orm import User, UserTenantAccess
    from src.services.tenant_access import set_user_tenant_access

    suffix = uuid.uuid4().hex[:8]
    home = Tenant(bin=f"15074000{suffix[:4]}", name="Home Org")
    other = Tenant(bin=f"15074100{suffix[:4]}", name="Other Org")
    db.add_all([home, other])
    db.flush()
    user = User(tenant_id=home.id, full_name="Worker", role="manager", is_active=True)
    db.add(user)
    db.flush()
    db.add(UserTenantAccess(user_id=user.id, tenant_id=home.id))
    db.commit()

    result = set_user_tenant_access(db, user.id, [other.id])
    db.commit()

    assert result == [other.id]
    assert user.tenant_id == other.id
    rows = [r[0] for r in db.query(UserTenantAccess.tenant_id).filter(UserTenantAccess.user_id == user.id).all()]
    assert rows == [other.id]
