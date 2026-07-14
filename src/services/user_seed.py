"""Seed default tenant users for demo and approval workflows."""
from __future__ import annotations

import uuid

from sqlalchemy.orm import Session

from src.models.orm import Tenant, User
from src.services.tenant_cleanup import DEMO_SEED_BINS

DEFAULT_USERS: list[dict[str, str]] = [
    {"full_name": "Айгуль Нурланова", "email": "aigul@demo.kz", "role": "manager"},
    {"full_name": "Дана Абылкасымова", "email": "dana@demo.kz", "role": "senior_manager"},
    {"full_name": "Гульнара Омарова", "email": "gulnara@demo.kz", "role": "accountant"},
    {"full_name": "Жанар Садыкова", "email": "zhanar@demo.kz", "role": "chief_accountant"},
    {"full_name": "Ерлан Сейтбаев", "email": "erlan@demo.kz", "role": "lawyer"},
    {"full_name": "Асель Ким", "email": "asel@demo.kz", "role": "finance"},
    {"full_name": "Серик Жолдасов", "email": "serik@demo.kz", "role": "director"},
    {"full_name": "Марат Бекенов", "email": "marat@demo.kz", "role": "project_manager"},
    {"full_name": "Админ Системы", "email": "admin@demo.kz", "role": "administrator"},
]


def seed_tenant_admin(db: Session, tenant_id: uuid.UUID) -> User:
    """Create a single administrator for a newly registered organization."""
    from src.models.orm import UserTenantAccess

    existing = db.query(User).filter(User.tenant_id == tenant_id).first()
    if existing:
        return existing
    user = User(
        tenant_id=tenant_id,
        full_name="Админ Системы",
        email="admin@local",
        role="administrator",
        is_active=True,
    )
    db.add(user)
    db.flush()
    db.add(UserTenantAccess(user_id=user.id, tenant_id=tenant_id))
    db.flush()
    return user


def seed_tenant_users(db: Session, tenant_id: uuid.UUID) -> list[User]:
    """Create default users when tenant has none."""
    from src.models.orm import UserTenantAccess

    existing = db.query(User).filter(User.tenant_id == tenant_id).count()
    if existing:
        return db.query(User).filter(User.tenant_id == tenant_id, User.is_active.is_(True)).all()

    created: list[User] = []
    for item in DEFAULT_USERS:
        user = User(
            tenant_id=tenant_id,
            full_name=item["full_name"],
            email=item.get("email"),
            role=item["role"],
            is_active=True,
        )
        db.add(user)
        created.append(user)
    db.flush()
    for user in created:
        db.add(UserTenantAccess(user_id=user.id, tenant_id=tenant_id))
    db.flush()
    return created


def ensure_missing_demo_users(db: Session, tenant_id: uuid.UUID) -> int:
    """Add demo users that are missing after role expansion."""
    from src.models.orm import UserTenantAccess

    added = 0
    existing_roles = {
        row[0]
        for row in db.query(User.role).filter(User.tenant_id == tenant_id, User.is_active.is_(True)).all()
    }
    for item in DEFAULT_USERS:
        if item["role"] in existing_roles:
            continue
        user = User(
            tenant_id=tenant_id,
            full_name=item["full_name"],
            email=item.get("email"),
            role=item["role"],
            is_active=True,
        )
        db.add(user)
        db.flush()
        db.add(UserTenantAccess(user_id=user.id, tenant_id=tenant_id))
        added += 1
    if added:
        db.flush()
    return added


def seed_all_tenant_users(db: Session) -> int:
    """Ensure demo stand tenants have the full demo user roster."""
    count = 0
    for tenant in db.query(Tenant).filter(Tenant.bin.in_(DEMO_SEED_BINS)).all():
        before = db.query(User).filter(User.tenant_id == tenant.id).count()
        if before == 0:
            seed_tenant_users(db, tenant.id)
            count += len(DEFAULT_USERS)
        else:
            count += ensure_missing_demo_users(db, tenant.id)
    return count
