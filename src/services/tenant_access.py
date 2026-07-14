"""Tenant visibility and user administration helpers."""
from __future__ import annotations

import uuid

from fastapi import HTTPException
from sqlalchemy import or_
from sqlalchemy.orm import Session

from src.models.orm import Tenant, User, UserTenantAccess
from src.services.request_scope import effective_scope
from src.services.user_roles import can_manage_users, can_manage_legal_templates, is_admin


def load_allowed_tenant_ids(db: Session, user: User | None) -> set[uuid.UUID]:
    if not user:
        return set()
    rows = db.query(UserTenantAccess.tenant_id).filter(UserTenantAccess.user_id == user.id).all()
    if rows:
        return {row[0] for row in rows}
    return {user.tenant_id}


def users_for_tenant(db: Session, tenant_id: uuid.UUID) -> list[User]:
    """Users who can work in this organization (assigned access or legacy home tenant)."""
    access_user_ids = {
        row[0]
        for row in db.query(UserTenantAccess.user_id).filter(UserTenantAccess.tenant_id == tenant_id).all()
    }
    q = db.query(User).filter(User.is_active.is_(True))
    if access_user_ids:
        q = q.filter(or_(User.tenant_id == tenant_id, User.id.in_(access_user_ids)))
    else:
        q = q.filter(User.tenant_id == tenant_id)
    users = q.order_by(User.full_name).all()
    return sorted(users, key=lambda u: u.full_name.casefold())


def tenants_visible_to_user(
    db: Session,
    scope_user_id: uuid.UUID | None,
    scope_role: str | None,
) -> list[Tenant]:
    scope_user_id, scope_role = effective_scope(scope_user_id, scope_role)
    q = db.query(Tenant).order_by(Tenant.name)
    if not scope_user_id:
        return q.all()

    user = db.query(User).filter(User.id == scope_user_id, User.is_active.is_(True)).first()
    role = scope_role or (user.role if user else None)

    if is_admin(role):
        return q.all()

    if not user:
        return []

    allowed = load_allowed_tenant_ids(db, user)
    return q.filter(Tenant.id.in_(allowed)).all()


def assert_tenant_visible(
    db: Session,
    tenant_id: uuid.UUID,
    scope_user_id: uuid.UUID | None,
    scope_role: str | None,
) -> Tenant:
    """Check visibility and return the Tenant object (avoids a second lookup)."""
    visible = tenants_visible_to_user(db, scope_user_id, scope_role)
    for t in visible:
        if t.id == tenant_id:
            return t
    raise HTTPException(403, "Нет доступа к этой организации")


def assert_can_manage_users(
    scope_role: str | None,
    db: Session | None = None,
    scope_user_id: uuid.UUID | None = None,
) -> None:
    scope_user_id, scope_role = effective_scope(scope_user_id, scope_role)
    role = scope_role
    if db is not None and scope_user_id is not None and not can_manage_users(role):
        user = db.query(User).filter(User.id == scope_user_id, User.is_active.is_(True)).first()
        if user and can_manage_users(user.role):
            return
    if not can_manage_users(role):
        raise HTTPException(403, "Недостаточно прав для управления пользователями")


def assert_can_manage_legal_templates(
    scope_role: str | None,
    db: Session | None = None,
    scope_user_id: uuid.UUID | None = None,
) -> None:
    scope_user_id, scope_role = effective_scope(scope_user_id, scope_role)
    role = scope_role
    if db is not None and scope_user_id is not None and not can_manage_legal_templates(role):
        user = db.query(User).filter(User.id == scope_user_id, User.is_active.is_(True)).first()
        if user and can_manage_legal_templates(user.role):
            return
    if not can_manage_legal_templates(role):
        raise HTTPException(403, "Недостаточно прав для изменения шаблонов")


def get_user_tenant_ids(db: Session, user_id: uuid.UUID) -> list[uuid.UUID]:
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        return []
    rows = [
        row[0]
        for row in db.query(UserTenantAccess.tenant_id)
        .filter(UserTenantAccess.user_id == user_id)
        .order_by(UserTenantAccess.created_at)
        .all()
    ]
    if rows:
        return list(dict.fromkeys(rows))
    return [user.tenant_id]


def set_user_tenant_access(db: Session, user_id: uuid.UUID, tenant_ids: list[uuid.UUID]) -> list[uuid.UUID]:
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise ValueError("User not found")
    if not tenant_ids:
        raise ValueError("Выберите хотя бы одну компанию")

    ordered: list[uuid.UUID] = []
    seen: set[uuid.UUID] = set()
    for tid in tenant_ids:
        uid = uuid.UUID(str(tid))
        if uid in seen:
            continue
        ordered.append(uid)
        seen.add(uid)

    user.tenant_id = ordered[0]
    db.query(UserTenantAccess).filter(UserTenantAccess.user_id == user_id).delete()
    for tid in ordered:
        db.add(UserTenantAccess(user_id=user_id, tenant_id=tid))
    db.flush()
    return get_user_tenant_ids(db, user_id)


def ensure_user_tenant_access_rows(db: Session) -> int:
    """Backfill access rows so every user has explicit company assignments."""
    added = 0
    for user in db.query(User).filter(User.is_active.is_(True)).all():
        exists = (
            db.query(UserTenantAccess)
            .filter(UserTenantAccess.user_id == user.id, UserTenantAccess.tenant_id == user.tenant_id)
            .first()
        )
        if not exists:
            db.add(UserTenantAccess(user_id=user.id, tenant_id=user.tenant_id))
            added += 1
    if added:
        db.flush()
    return added


