"""Document visibility by role."""
import uuid

import pytest

from src.models.database import SessionLocal, init_db
from src.models.enums import AuditAction, DocumentStatus
from src.models.orm import AuditEvent, Document, Tenant, User
from src.services.document_scope import (
    DocumentScope,
    apply_tenant_filter,
    backfill_document_creators,
    build_document_scope,
    stamp_document_creator,
)


@pytest.fixture()
def db():
    init_db()
    session = SessionLocal()
    try:
        yield session
    finally:
        session.close()


def _doc(db, tenant_id, creator_id=None, creator_name=None):
    doc = Document(
        tenant_id=tenant_id,
        filename="test.docx",
        mime_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        status=DocumentStatus.DRAFT,
        raw_uri="inline://test.docx",
        checksum="abc",
    )
    stamp_document_creator(doc, created_by_name=creator_name, created_by_user_id=creator_id)
    db.add(doc)
    db.flush()
    return doc


def test_manager_sees_only_own_documents(db):
    suffix = uuid.uuid4().hex[:8]
    tenant = Tenant(bin=f"8888{suffix}11"[:12], name="Scope Org")
    db.add(tenant)
    db.flush()
    manager = User(tenant_id=tenant.id, full_name="Менеджер А", role="manager", is_active=True)
    other = User(tenant_id=tenant.id, full_name="Менеджер Б", role="manager", is_active=True)
    db.add_all([manager, other])
    db.flush()

    own = _doc(db, tenant.id, manager.id, manager.full_name)
    foreign = _doc(db, tenant.id, other.id, other.full_name)
    db.commit()

    scope = build_document_scope(db, manager.id, manager.role)
    q = db.query(Document).filter(Document.tenant_id == tenant.id)
    ids = {row.id for row in scope.apply_document_filter(q).all()}
    assert ids == {own.id}


def test_accountant_sees_only_own_documents(db):
    suffix = uuid.uuid4().hex[:8]
    tenant = Tenant(bin=f"8888{suffix}14"[:12], name="Accounting Org")
    db.add(tenant)
    db.flush()
    accountant = User(tenant_id=tenant.id, full_name="Бухгалтер А", role="accountant", is_active=True)
    other = User(tenant_id=tenant.id, full_name="Бухгалтер Б", role="accountant", is_active=True)
    db.add_all([accountant, other])
    db.flush()

    own = _doc(db, tenant.id, accountant.id, accountant.full_name)
    foreign = _doc(db, tenant.id, other.id, other.full_name)
    db.commit()

    scope = build_document_scope(db, accountant.id, accountant.role)
    q = db.query(Document).filter(Document.tenant_id == tenant.id)
    ids = {row.id for row in scope.apply_document_filter(q).all()}
    assert ids == {own.id}


def test_chief_accountant_sees_all_documents(db):
    suffix = uuid.uuid4().hex[:8]
    tenant = Tenant(bin=f"8888{suffix}12"[:12], name="Scope Org 2")
    db.add(tenant)
    db.flush()
    manager = User(tenant_id=tenant.id, full_name="Менеджер А", role="manager", is_active=True)
    senior = User(tenant_id=tenant.id, full_name="Главбух", role="chief_accountant", is_active=True)
    db.add_all([manager, senior])
    db.flush()

    own = _doc(db, tenant.id, manager.id, manager.full_name)
    foreign = _doc(db, tenant.id, senior.id, senior.full_name)
    db.commit()

    scope = build_document_scope(db, senior.id, senior.role)
    q = db.query(Document).filter(Document.tenant_id == tenant.id)
    ids = {row.id for row in scope.apply_document_filter(q).all()}
    assert ids == {own.id, foreign.id}


def test_multi_tenant_filter_uses_assigned_orgs(db):
    from src.models.orm import UserTenantAccess

    suffix = uuid.uuid4().hex[:8]
    org_a = Tenant(bin=f"8888{suffix[:4]}01"[:12], name="Org A")
    org_b = Tenant(bin=f"8888{suffix[:4]}02"[:12], name="Org B")
    org_c = Tenant(bin=f"8888{suffix[:4]}03"[:12], name="Org C")
    db.add_all([org_a, org_b, org_c])
    db.flush()
    director = User(tenant_id=org_a.id, full_name="Директор", role="director", is_active=True)
    db.add(director)
    db.flush()
    db.add_all([
        UserTenantAccess(user_id=director.id, tenant_id=org_a.id),
        UserTenantAccess(user_id=director.id, tenant_id=org_b.id),
    ])
    doc_a = _doc(db, org_a.id, director.id, director.full_name)
    doc_b = _doc(db, org_b.id, director.id, director.full_name)
    doc_c = _doc(db, org_c.id, director.id, director.full_name)
    db.commit()

    scope = build_document_scope(db, director.id, director.role)
    q = db.query(Document)
    ids = {row.id for row in apply_tenant_filter(q, scope, None).all()}
    assert ids == {doc_a.id, doc_b.id}
    assert doc_c.id not in ids


def test_backfill_document_creators_from_audit(db):
    suffix = uuid.uuid4().hex[:8]
    tenant = Tenant(bin=f"8888{suffix}13"[:12], name="Backfill Org")
    db.add(tenant)
    db.flush()
    doc = Document(
        tenant_id=tenant.id,
        filename="legacy.docx",
        mime_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        status=DocumentStatus.DRAFT,
        raw_uri="inline://legacy.docx",
        checksum="legacy",
    )
    db.add(doc)
    db.flush()
    db.add(AuditEvent(
        entity_type="document",
        entity_id=doc.id,
        action=AuditAction.UPLOAD,
        actor="Айгуль Нурланова",
        diff_json={"uploaded_by": "Айгуль Нурланова"},
    ))
    db.commit()

    updated = backfill_document_creators(db)
    db.commit()
    db.refresh(doc)

    assert updated == 1
    assert doc.created_by_name == "Айгуль Нурланова"
