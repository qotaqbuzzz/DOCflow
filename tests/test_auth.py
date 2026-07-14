import uuid

import pytest
from fastapi.testclient import TestClient

from src.api.main import app
from src.models.database import SessionLocal, init_db
from src.models.orm import Tenant, User, UserTenantAccess
from src.services.auth import hash_password, verify_password


@pytest.fixture()
def client():
    init_db()
    return TestClient(app)


def test_validate_role_rejects_unknown():
    from fastapi import HTTPException
    from src.services.user_access import validate_role

    with pytest.raises(HTTPException):
        validate_role("superadmin")


def test_password_hash_roundtrip():
    hashed = hash_password("secret123")
    assert verify_password("secret123", hashed)
    assert not verify_password("wrong", hashed)


def test_login_with_admin(client):
    email = f"auth-admin-{uuid.uuid4().hex[:8]}@test.kz"
    password = "testpass"
    db = SessionLocal()
    try:
        tenant = Tenant(bin=str(uuid.uuid4().int)[:12], name="Auth Test Org")
        db.add(tenant)
        db.flush()
        user = User(
            tenant_id=tenant.id,
            full_name="Auth Admin",
            email=email,
            role="administrator",
            password_hash=hash_password(password),
            is_active=True,
        )
        db.add(user)
        db.flush()
        db.add(UserTenantAccess(user_id=user.id, tenant_id=tenant.id))
        db.commit()
    finally:
        db.close()

    bad = client.post("/api/v1/auth/login", json={"email": email, "password": "wrong"})
    assert bad.status_code == 401

    ok = client.post("/api/v1/auth/login", json={"email": email, "password": password})
    assert ok.status_code == 200
    body = ok.json()
    assert body["access_token"]
    assert body["user"]["role"] == "administrator"

    me = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {body['access_token']}"})
    assert me.status_code == 200
    assert me.json()["email"] == email


def test_register_organization(client):
    bin_value = str(uuid.uuid4().int)[:12]
    email = f"register-{uuid.uuid4().hex[:8]}@test.kz"
    payload = {
        "bin": bin_value,
        "organization_name": "ТОО Тест Регистрация",
        "industry": "trade",
        "admin_full_name": "Тест Админ",
        "admin_email": email,
        "password": "secure12",
    }
    res = client.post("/api/v1/auth/register", json=payload)
    assert res.status_code == 200
    body = res.json()
    assert body["access_token"]
    assert body["user"]["role"] == "administrator"
    assert body["user"]["email"] == email

    dup_bin = client.post("/api/v1/auth/register", json={**payload, "admin_email": f"other-{email}"})
    assert dup_bin.status_code == 409

    dup_email = client.post(
        "/api/v1/auth/register",
        json={**payload, "bin": str(uuid.uuid4().int)[:12]},
    )
    assert dup_email.status_code == 409

    weak = client.post(
        "/api/v1/auth/register",
        json={**payload, "bin": str(uuid.uuid4().int)[:12], "password": "123"},
    )
    assert weak.status_code in (400, 422)
