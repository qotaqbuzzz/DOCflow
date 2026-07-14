"""Remove disposable test tenants and duplicate demo organizations."""
from __future__ import annotations

import re
import uuid

from sqlalchemy.orm import Session

from src.config import settings
from src.models.contract_workflow import (
    ContractApprovalInstance,
    ContractApprovalLog,
    ContractApprovalTask,
    ContractControlPoint,
    ContractDispatchLog,
    ContractDocumentLink,
    LegalRiskReport,
)
from src.models.counterparty import Counterparty, CounterpartySource
from src.models.legal_trade import (
    LegalContractCondition,
    LegalContractDeadline,
    LegalContractLine,
    LegalContractParty,
    LegalPaymentTerm,
    LegalTradeContract,
)
from src.models.orm import (
    AccountingInvoice,
    AuditEvent,
    BankPayment,
    CustomRecord,
    Document,
    DocumentComment,
    Extraction,
    ExtractionJob,
    HrContract,
    LegalContract,
    SchemaRegistry,
    Tenant,
    User,
    UserTenantAccess,
)

# Real organizations that must never be auto-deleted.
KEEP_TENANT_BINS = frozenset({
    settings.default_tenant_bin,
    "150740003039",  # ТОО «Агросиндикат Казахстан»
})

# Demo stand: full roster of seeded users is maintained only here.
DEMO_SEED_BINS = frozenset({
    settings.default_tenant_bin,
})

_DISPOSABLE_BIN_PREFIXES = ("9999", "8888", "7777")

_DISPOSABLE_NAME_PATTERNS = (
    re.compile(r"^test org$", re.I),
    re.compile(r"^another org$", re.I),
    re.compile(r"^scope org( 2)?$", re.I),
    re.compile(r"^backfill org$", re.I),
    re.compile(r"^accounting org$", re.I),
    re.compile(r"^new org ltd$", re.I),
    re.compile(r"^test tenant$", re.I),
    re.compile(r"^home org$", re.I),
    re.compile(r"^other org$", re.I),
    re.compile(r"^org [abc]$", re.I),
    re.compile(r"^real org$", re.I),
    re.compile(r"^production org$", re.I),
)


def is_disposable_tenant(tenant: Tenant) -> bool:
    if tenant.bin in KEEP_TENANT_BINS:
        return False
    if tenant.bin.startswith(_DISPOSABLE_BIN_PREFIXES):
        return True
    name = (tenant.name or "").strip()
    return any(p.match(name) for p in _DISPOSABLE_NAME_PATTERNS)


def _delete_documents_for_tenant(db: Session, tenant_id: uuid.UUID) -> int:
    doc_ids = [
        row[0]
        for row in db.query(Document.id).filter(Document.tenant_id == tenant_id).all()
    ]
    if not doc_ids:
        return 0

    instance_ids = [
        row[0]
        for row in db.query(ContractApprovalInstance.id)
        .filter(ContractApprovalInstance.document_id.in_(doc_ids))
        .all()
    ]
    if instance_ids:
        db.query(ContractApprovalLog).filter(
            ContractApprovalLog.instance_id.in_(instance_ids)
        ).delete(synchronize_session=False)
        db.query(ContractApprovalTask).filter(
            ContractApprovalTask.instance_id.in_(instance_ids)
        ).delete(synchronize_session=False)
        db.query(ContractApprovalInstance).filter(
            ContractApprovalInstance.id.in_(instance_ids)
        ).delete(synchronize_session=False)

    db.query(LegalRiskReport).filter(LegalRiskReport.document_id.in_(doc_ids)).delete(synchronize_session=False)
    db.query(ContractDispatchLog).filter(ContractDispatchLog.document_id.in_(doc_ids)).delete(synchronize_session=False)

    contract_ids = [
        row[0]
        for row in db.query(LegalTradeContract.id).filter(LegalTradeContract.tenant_id == tenant_id).all()
    ]
    if contract_ids:
        db.query(ContractDocumentLink).filter(
            ContractDocumentLink.contract_id.in_(contract_ids)
        ).delete(synchronize_session=False)
        db.query(ContractControlPoint).filter(
            ContractControlPoint.contract_id.in_(contract_ids)
        ).delete(synchronize_session=False)
        for model in (
            LegalContractParty,
            LegalContractLine,
            LegalContractDeadline,
            LegalContractCondition,
            LegalPaymentTerm,
        ):
            db.query(model).filter(model.contract_id.in_(contract_ids)).delete(synchronize_session=False)
        db.query(LegalTradeContract).filter(LegalTradeContract.id.in_(contract_ids)).delete(synchronize_session=False)

    extraction_ids = [
        row[0]
        for row in db.query(Extraction.id).filter(Extraction.document_id.in_(doc_ids)).all()
    ]
    if extraction_ids:
        for model in (AccountingInvoice, BankPayment, LegalContract, HrContract, CustomRecord):
            db.query(model).filter(model.extraction_id.in_(extraction_ids)).delete(synchronize_session=False)
        db.query(Extraction).filter(Extraction.id.in_(extraction_ids)).delete(synchronize_session=False)

    db.query(ExtractionJob).filter(ExtractionJob.document_id.in_(doc_ids)).delete(synchronize_session=False)
    db.query(DocumentComment).filter(DocumentComment.document_id.in_(doc_ids)).delete(synchronize_session=False)

    cp_ids = [
        row[0]
        for row in db.query(Counterparty.id).filter(Counterparty.tenant_id == tenant_id).all()
    ]
    if cp_ids:
        db.query(CounterpartySource).filter(CounterpartySource.counterparty_id.in_(cp_ids)).delete(synchronize_session=False)
        db.query(Counterparty).filter(Counterparty.id.in_(cp_ids)).delete(synchronize_session=False)

    db.query(Document).filter(Document.id.in_(doc_ids)).delete(synchronize_session=False)
    return len(doc_ids)


def delete_tenant_cascade(db: Session, tenant_id: uuid.UUID) -> None:
    user_ids = [row[0] for row in db.query(User.id).filter(User.tenant_id == tenant_id).all()]

    _delete_documents_for_tenant(db, tenant_id)

    db.query(UserTenantAccess).filter(UserTenantAccess.tenant_id == tenant_id).delete(synchronize_session=False)
    if user_ids:
        db.query(UserTenantAccess).filter(UserTenantAccess.user_id.in_(user_ids)).delete(synchronize_session=False)
        db.query(User).filter(User.id.in_(user_ids)).delete(synchronize_session=False)

    db.query(SchemaRegistry).filter(SchemaRegistry.tenant_id == tenant_id).delete(synchronize_session=False)
    db.query(Tenant).filter(Tenant.id == tenant_id).delete(synchronize_session=False)


def trim_cloned_demo_users(db: Session) -> int:
    """Remove auto-seeded demo users from every org except the demo stand."""
    from src.services.user_seed import DEFAULT_USERS

    removed = 0
    for tenant in db.query(Tenant).filter(Tenant.bin.notin_(DEMO_SEED_BINS)).all():
        for item in DEFAULT_USERS:
            if item["role"] == "administrator":
                continue
            rows = db.query(User).filter(
                User.tenant_id == tenant.id,
                User.full_name == item["full_name"],
                User.role == item["role"],
            ).all()
            for user in rows:
                db.query(UserTenantAccess).filter(UserTenantAccess.user_id == user.id).delete(
                    synchronize_session=False
                )
                db.delete(user)
                removed += 1
    if removed:
        db.flush()
    return removed


def cleanup_disposable_tenants(db: Session) -> dict[str, int]:
    """Delete test and duplicate demo tenants. Returns stats."""
    removed_tenants = 0
    removed_users = 0

    disposable = [t for t in db.query(Tenant).all() if is_disposable_tenant(t)]
    for tenant in disposable:
        user_count = db.query(User).filter(User.tenant_id == tenant.id).count()
        delete_tenant_cascade(db, tenant.id)
        removed_tenants += 1
        removed_users += user_count

    trimmed = trim_cloned_demo_users(db)
    db.flush()
    return {
        "tenants_removed": removed_tenants,
        "users_removed": removed_users,
        "cloned_users_trimmed": trimmed,
    }
