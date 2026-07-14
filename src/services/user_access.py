"""User update logic and human-readable access descriptions for admin UI."""
from __future__ import annotations

import uuid

from fastapi import HTTPException
from sqlalchemy.orm import Session

from src.models.orm import Tenant, User
from src.models.schemas import UserUpdate
from src.services.tenant_access import get_user_tenant_ids, set_user_tenant_access
from src.services.user_roles import (
    ALL_ROLES,
    can_edit_company_profile,
    can_manage_users,
    participates_in_approval,
    role_label,
    sees_all_company_documents,
    sees_own_documents_only,
)



def validate_role(role: str) -> str:
    """Raise 400 if role is not in the known set."""
    cleaned = role.strip()
    if cleaned not in ALL_ROLES:
        allowed = ", ".join(sorted(ALL_ROLES))
        raise HTTPException(400, f"Неизвестная роль «{cleaned}». Допустимые: {allowed}")
    return cleaned


def apply_user_update(db: Session, user: User, data: UserUpdate) -> None:
    """Apply UserUpdate fields to an ORM User instance (shared by both PATCH endpoints)."""
    if data.full_name is not None:
        user.full_name = data.full_name.strip()
    if data.email is not None:
        user.email = data.email.strip() or None
    if data.role is not None:
        user.role = validate_role(data.role)
    if data.is_active is not None:
        user.is_active = data.is_active
    if data.tenant_ids is not None:
        try:
            set_user_tenant_access(db, user.id, data.tenant_ids)
        except ValueError as exc:
            raise HTTPException(400, str(exc)) from exc


# Keep in sync with: frontend/erp/src/lib/executor.ts → ROLE_ACCESS_DESCRIPTIONS
ROLE_ACCESS_DESCRIPTIONS: dict[str, str] = {
    "manager": "Только свои договоры в назначенных компаниях",
    "accountant": "Только свои договоры в назначенных компаниях",
    "senior_manager": "Все договоры своей компании",
    "chief_accountant": "Все договоры своей компании; редактирование карточки компании",
    "lawyer": "Все договоры своей компании; согласование и шаблоны договоров",
    "finance": "Все договоры своей компании; участие в согласовании",
    "director": "Все договоры своей компании; согласование и карточка компании",
    "project_manager": "Все договоры в назначенных компаниях (доступ задаёт администратор)",
    "administrator": "Полный доступ: все компании, пользователи и настройки",
}


def describe_role_access(role: str | None) -> str:
    return ROLE_ACCESS_DESCRIPTIONS.get(role or "", "Доступ не определён")


def build_access_summary(db: Session, user: User) -> str:
    parts = [describe_role_access(user.role)]
    tenant_ids = get_user_tenant_ids(db, user.id)
    if len(tenant_ids) > 1:
        parts.append(f"компаний: {len(tenant_ids)}")
    flags: list[str] = []
    if can_manage_users(user.role):
        flags.append("администрирование")
    if participates_in_approval(user.role):
        flags.append("согласование")
    if can_edit_company_profile(user.role):
        flags.append("карточка компании")
    if flags:
        parts.append(" · ".join(flags))
    if not user.is_active:
        parts.append("учётная запись отключена")
    return "; ".join(parts)


def serialize_admin_user(db: Session, user: User) -> dict:
    tenant = db.query(Tenant).filter(Tenant.id == user.tenant_id).first()
    tenant_ids = get_user_tenant_ids(db, user.id)
    tenant_names = {
        row.id: row.name
        for row in db.query(Tenant).filter(Tenant.id.in_(tenant_ids)).all()
    }
    return {
        "id": str(user.id),
        "tenant_id": str(user.tenant_id),
        "tenant_name": tenant.name if tenant else None,
        "full_name": user.full_name,
        "email": user.email,
        "role": user.role,
        "role_label": role_label(user.role),
        "is_active": user.is_active,
        "created_at": user.created_at,
        "tenant_ids": [str(tid) for tid in tenant_ids],
        "tenant_names": [tenant_names.get(tid, str(tid)) for tid in tenant_ids],
        "access_summary": build_access_summary(db, user),
        "sees_own_documents_only": sees_own_documents_only(user.role),
        "sees_all_company_documents": sees_all_company_documents(user.role),
    }
