"""ERP role definitions and access helpers."""
from __future__ import annotations

# Only documents created by the user
OWN_DOCUMENT_ROLES = frozenset({"manager", "accountant"})

# All documents and contracts within the user's company (tenant)
ALL_COMPANY_DOCUMENT_ROLES = frozenset({
    "senior_manager",
    "chief_accountant",
    "director",
    "lawyer",
    "finance",
})

# Cross-tenant: all documents in assigned companies
CROSS_TENANT_ROLES = frozenset({"project_manager", "administrator"})

ADMIN_ROLES = frozenset({"administrator"})

LEGAL_TEMPLATE_MANAGER_ROLES = frozenset({"lawyer", "administrator"})

APPROVAL_ROLES = frozenset({"lawyer", "finance", "director"})

# Keep in sync with: frontend/erp/src/lib/executor.ts → USER_ROLE_LABELS
ROLE_LABELS_RU: dict[str, str] = {
    "manager": "Менеджер",
    "senior_manager": "Ст. менеджер",
    "accountant": "Бухгалтер",
    "chief_accountant": "Главный бухгалтер",
    "lawyer": "Юрист",
    "finance": "Финансы",
    "director": "Директор",
    "project_manager": "Проджект-менеджер",
    "administrator": "Администратор",
}

ALL_ROLES = OWN_DOCUMENT_ROLES | ALL_COMPANY_DOCUMENT_ROLES | CROSS_TENANT_ROLES


def role_label(role: str) -> str:
    return ROLE_LABELS_RU.get(role, role)


def is_admin(role: str | None) -> bool:
    return (role or "") in ADMIN_ROLES


def sees_own_documents_only(role: str | None) -> bool:
    return (role or "") in OWN_DOCUMENT_ROLES


def sees_all_company_documents(role: str | None) -> bool:
    r = role or ""
    return r in ALL_COMPANY_DOCUMENT_ROLES or r in CROSS_TENANT_ROLES


def can_edit_company_profile(role: str | None) -> bool:
    return (role or "") in {"administrator", "chief_accountant", "director"}


def can_manage_users(role: str | None) -> bool:
    return is_admin(role)


def can_manage_legal_templates(role: str | None) -> bool:
    return (role or "") in LEGAL_TEMPLATE_MANAGER_ROLES


def participates_in_approval(role: str | None) -> bool:
    return (role or "") in APPROVAL_ROLES
