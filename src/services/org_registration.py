"""Public organization self-registration with first administrator."""
from __future__ import annotations

import re

from fastapi import HTTPException
from sqlalchemy.orm import Session

from src.config import settings
from src.models.orm import Tenant, User, UserTenantAccess
from src.services.auth import hash_password

_BIN_RE = re.compile(r"^\d{12}$")


def _normalize_bin(raw: str) -> str:
    return re.sub(r"\D", "", raw or "").strip()


def _normalize_email(raw: str) -> str:
    return (raw or "").strip().lower()


def register_organization(
    db: Session,
    *,
    bin: str,
    organization_name: str,
    industry: str | None,
    admin_full_name: str,
    admin_email: str,
    password: str,
) -> User:
    if not settings.allow_public_registration:
        raise HTTPException(403, "Публичная регистрация отключена")

    normalized_bin = _normalize_bin(bin)
    if not _BIN_RE.match(normalized_bin):
        raise HTTPException(400, "БИН должен содержать ровно 12 цифр")

    org_name = (organization_name or "").strip()
    if len(org_name) < 2:
        raise HTTPException(400, "Укажите наименование организации")

    full_name = (admin_full_name or "").strip()
    if len(full_name) < 2:
        raise HTTPException(400, "Укажите ФИО администратора")

    email = _normalize_email(admin_email)
    if not email or "@" not in email:
        raise HTTPException(400, "Укажите корректный email")

    cleaned_password = (password or "").strip()
    if len(cleaned_password) < 6:
        raise HTTPException(400, "Пароль должен быть не короче 6 символов")

    if db.query(Tenant).filter(Tenant.bin == normalized_bin).first():
        raise HTTPException(409, "Организация с таким БИН уже зарегистрирована")

    existing_email = (
        db.query(User)
        .filter(User.email.isnot(None))
        .filter(User.email.ilike(email))
        .first()
    )
    if existing_email:
        raise HTTPException(409, "Пользователь с таким email уже существует")

    tenant = Tenant(
        bin=normalized_bin,
        name=org_name,
        industry=(industry or "").strip() or None,
        allow_cloud_llm=settings.allow_cloud_llm,
    )
    db.add(tenant)
    db.flush()

    user = User(
        tenant_id=tenant.id,
        full_name=full_name,
        email=email,
        role="administrator",
        password_hash=hash_password(cleaned_password),
        is_active=True,
    )
    db.add(user)
    db.flush()
    db.add(UserTenantAccess(user_id=user.id, tenant_id=tenant.id))

    from src.services.company_profile import update_company_profile

    update_company_profile(
        db,
        tenant.id,
        {
            "legal_name": org_name,
            "short_name": org_name,
            "industry": tenant.industry,
        },
    )
    db.commit()
    db.refresh(user)
    return user
