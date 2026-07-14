"""Role-based document visibility within a tenant."""
from __future__ import annotations

import uuid
from dataclasses import dataclass, field

from fastapi import HTTPException
from sqlalchemy.orm import Query, Session

from src.models.enums import AuditAction
from src.models.orm import AuditEvent, Document, User
from src.services.request_scope import effective_scope
from src.services.tenant_access import load_allowed_tenant_ids
from src.services.user_roles import is_admin, sees_all_company_documents, sees_own_documents_only


@dataclass
class DocumentScope:
    user_id: uuid.UUID | None
    role: str | None
    user_name: str | None
    home_tenant_id: uuid.UUID | None = None
    allowed_tenant_ids: set[uuid.UUID] = field(default_factory=set)

    def sees_all_tenant_documents(self) -> bool:
        return sees_all_company_documents(self.role)

    def sees_own_documents_only(self) -> bool:
        return sees_own_documents_only(self.role)

    def is_administrator(self) -> bool:
        return is_admin(self.role)

    def can_access_tenant(self, tenant_id: uuid.UUID) -> bool:
        if self.is_administrator():
            return True
        if tenant_id in self.allowed_tenant_ids:
            return True
        return self.home_tenant_id == tenant_id

    def apply_document_filter(self, query: Query) -> Query:
        if self.is_administrator():
            return query
        if self.sees_own_documents_only():
            if self.user_id is not None:
                return query.filter(Document.created_by_user_id == self.user_id)
            if self.user_name:
                return query.filter(Document.created_by_name == self.user_name)
            return query.filter(False)
        return query

    def can_access_document(self, doc: Document) -> bool:
        if not self.can_access_tenant(doc.tenant_id):
            return False
        if self.is_administrator() or self.sees_all_tenant_documents():
            return True
        if self.user_id is not None and doc.created_by_user_id == self.user_id:
            return True
        if self.user_name and doc.created_by_name:
            return doc.created_by_name.strip().casefold() == self.user_name.strip().casefold()
        return False


def build_document_scope(
    db: Session,
    scope_user_id: uuid.UUID | None,
    scope_role: str | None,
) -> DocumentScope:
    scope_user_id, scope_role = effective_scope(scope_user_id, scope_role)
    user_name = None
    role = scope_role
    home_tenant_id = None
    allowed: set[uuid.UUID] = set()
    if scope_user_id:
        user = db.query(User).filter(User.id == scope_user_id, User.is_active.is_(True)).first()
        if user:
            user_name = user.full_name
            role = role or user.role
            home_tenant_id = user.tenant_id
            allowed = load_allowed_tenant_ids(db, user)
    return DocumentScope(
        user_id=scope_user_id,
        role=role,
        user_name=user_name,
        home_tenant_id=home_tenant_id,
        allowed_tenant_ids=allowed,
    )


def assert_document_access(db: Session, doc: Document, scope: DocumentScope) -> None:
    if scope.can_access_document(doc):
        return
    raise HTTPException(403, "Нет доступа к этому документу")


def assert_scope_tenant_access(scope: DocumentScope, tenant_id: uuid.UUID | None) -> None:
    if tenant_id is None:
        return
    if scope.can_access_tenant(tenant_id):
        return
    raise HTTPException(403, "Нет доступа к этой организации")


def apply_tenant_filter(query: Query, scope: DocumentScope, tenant_id: uuid.UUID | None) -> Query:
    if tenant_id is not None:
        assert_scope_tenant_access(scope, tenant_id)
        return query.filter(Document.tenant_id == tenant_id)
    if scope.is_administrator():
        return query
    if scope.allowed_tenant_ids:
        return query.filter(Document.tenant_id.in_(scope.allowed_tenant_ids))
    if scope.home_tenant_id:
        return query.filter(Document.tenant_id == scope.home_tenant_id)
    return query.filter(False)


def stamp_document_creator(
    doc: Document,
    *,
    created_by_name: str | None = None,
    created_by_user_id: uuid.UUID | None = None,
) -> None:
    if created_by_name:
        doc.created_by_name = created_by_name.strip()
    if created_by_user_id:
        doc.created_by_user_id = created_by_user_id


def resolve_creator_name_from_audit(db: Session, document_id: uuid.UUID) -> str | None:
    from src.services.document_executor import resolve_document_executor

    return resolve_document_executor(db, document_id)


def backfill_document_creators(db: Session) -> int:
    """Populate created_by_name on legacy documents from audit events."""
    updated = 0
    rows = db.query(Document).filter(Document.created_by_name.is_(None)).all()
    for doc in rows:
        name = resolve_creator_name_from_audit(db, doc.id)
        if not name:
            continue
        doc.created_by_name = name
        event = (
            db.query(AuditEvent)
            .filter(
                AuditEvent.entity_type == "document",
                AuditEvent.entity_id == doc.id,
                AuditEvent.action == AuditAction.UPLOAD,
            )
            .order_by(AuditEvent.created_at.asc())
            .first()
        )
        if event and event.diff_json:
            raw_id = event.diff_json.get("created_by_user_id")
            if raw_id:
                try:
                    doc.created_by_user_id = uuid.UUID(str(raw_id))
                except ValueError:
                    pass
        updated += 1
    return updated
