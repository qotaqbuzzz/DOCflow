import base64
import uuid

from fastapi import APIRouter, BackgroundTasks, Depends, File, Form, HTTPException, Query, Request, UploadFile
from sqlalchemy.orm import Session

from src.agents.orchestrator import Orchestrator
from src.models.database import get_db
from src.models.orm import AuditEvent, Document, DocumentComment, Extraction, Tenant, User
from src.models.enums import DocumentCategory
from src.models.schemas import (
    CommentCreate, CommentResponse,
    CounterpartyCreate, CounterpartyResponse,
    DocumentResponse, DocumentUploadResponse, ExtractionResponse,
    GenerateDocumentRequest, IngestTextDocumentRequest, LegalTemplateCreate, LegalTemplateUpdate,
    ReviewAction, ReviewQueueItem, ReopenDocumentRequest, ReopenDocumentResponse, SaveDocumentDraftRequest, SaveDocumentDraftResponse,
    TenantCreate, TenantResponse, UserCreate, UserResponse, UserUpdate,
    CompanyProfileUpdate,
)
from src.services.document_files import document_file_meta, read_document_bytes
from src.services.http_headers import content_disposition_header
from src.workers.celery_app import process_document_task

router = APIRouter(prefix="/api/v1")

_UPLOAD_CATEGORIES = {
    DocumentCategory.ACCOUNTING,
    DocumentCategory.HR,
    DocumentCategory.LEGAL,
    DocumentCategory.BANK,
}


def _validate_upload_category(category: str | None) -> str | None:
    if category is None:
        return None
    if category not in _UPLOAD_CATEGORIES:
        raise HTTPException(400, f"Invalid category: {category}")
    return category


def _legal_template_write_guard(
    db: Session,
    tenant_id: uuid.UUID,
    scope_user_id: uuid.UUID | None = None,
    scope_role: str | None = None,
) -> None:
    from src.services.tenant_access import assert_can_manage_legal_templates, assert_tenant_visible

    assert_can_manage_legal_templates(scope_role, db, scope_user_id)
    assert_tenant_visible(db, tenant_id, scope_user_id, scope_role)


def _serialize_user(db: Session, user: User) -> dict:
    from src.services.tenant_access import get_user_tenant_ids

    payload = UserResponse.model_validate(user).model_dump()
    payload["tenant_ids"] = get_user_tenant_ids(db, user.id)
    return payload


@router.post("/tenants", response_model=TenantResponse)
def create_tenant(
    data: TenantCreate,
    scope_user_id: uuid.UUID | None = None,
    scope_role: str | None = None,
    db: Session = Depends(get_db),
):
    from src.services.company_profile import update_company_profile
    from src.services.tenant_access import assert_can_manage_users

    assert_can_manage_users(scope_role, db, scope_user_id)
    existing = db.query(Tenant).filter(Tenant.bin == data.bin).first()
    if existing:
        raise HTTPException(409, "Организация с таким БИН уже зарегистрирована")
    tenant = Tenant(
        bin=data.bin, name=data.name.strip(), industry=data.industry,
        allow_cloud_llm=data.allow_cloud_llm,
    )
    db.add(tenant)
    db.flush()
    from src.services.user_seed import seed_tenant_admin

    seed_tenant_admin(db, tenant.id)
    update_company_profile(db, tenant.id, {
        "legal_name": data.name.strip(),
        "short_name": data.name.strip(),
        "industry": data.industry,
    })
    db.commit()
    db.refresh(tenant)
    return tenant


@router.get("/tenants", response_model=list[TenantResponse])
def list_tenants(
    scope_user_id: uuid.UUID | None = None,
    scope_role: str | None = None,
    db: Session = Depends(get_db),
):
    from src.services.tenant_access import tenants_visible_to_user
    return tenants_visible_to_user(db, scope_user_id, scope_role)


@router.get("/tenants/{tenant_id}", response_model=TenantResponse)
def get_tenant(
    tenant_id: uuid.UUID,
    scope_user_id: uuid.UUID | None = None,
    scope_role: str | None = None,
    db: Session = Depends(get_db),
):
    from src.services.tenant_access import assert_tenant_visible

    return assert_tenant_visible(db, tenant_id, scope_user_id, scope_role)


@router.get("/tenants/{tenant_id}/users")
def list_tenant_users(
    tenant_id: uuid.UUID,
    scope_user_id: uuid.UUID | None = None,
    scope_role: str | None = None,
    db: Session = Depends(get_db),
):
    from src.services.tenant_access import assert_tenant_visible

    tenant = assert_tenant_visible(db, tenant_id, scope_user_id, scope_role)
    from src.services.tenant_access import users_for_tenant

    users = users_for_tenant(db, tenant_id)
    return [_serialize_user(db, user) for user in users]


@router.post("/tenants/{tenant_id}/users")
def create_tenant_user(
    tenant_id: uuid.UUID,
    data: UserCreate,
    scope_user_id: uuid.UUID | None = None,
    scope_role: str | None = None,
    db: Session = Depends(get_db),
):
    from src.models.orm import UserTenantAccess
    from src.services.tenant_access import assert_can_manage_users, assert_tenant_visible

    assert_can_manage_users(scope_role, db, scope_user_id)
    assert_tenant_visible(db, tenant_id, scope_user_id, scope_role)
    from src.services.user_access import validate_role

    role = validate_role(data.role.strip() or "manager")
    user = User(
        tenant_id=tenant_id,
        full_name=data.full_name.strip(),
        email=(data.email or "").strip() or None,
        role=role,
        is_active=True,
    )
    db.add(user)
    db.flush()
    db.add(UserTenantAccess(user_id=user.id, tenant_id=tenant_id))
    db.commit()
    db.refresh(user)
    return _serialize_user(db, user)


@router.patch("/tenants/{tenant_id}/users/{user_id}")
def update_tenant_user(
    tenant_id: uuid.UUID,
    user_id: uuid.UUID,
    data: UserUpdate,
    scope_user_id: uuid.UUID | None = None,
    scope_role: str | None = None,
    db: Session = Depends(get_db),
):
    from src.services.tenant_access import assert_can_manage_users, assert_tenant_visible
    from src.services.user_access import apply_user_update

    assert_can_manage_users(scope_role, db, scope_user_id)
    assert_tenant_visible(db, tenant_id, scope_user_id, scope_role)  # validates tenant access
    user = db.query(User).filter(User.id == user_id, User.tenant_id == tenant_id).first()
    if not user:
        raise HTTPException(404, "User not found")
    apply_user_update(db, user, data)
    db.commit()
    db.refresh(user)
    return _serialize_user(db, user)


@router.get("/users/{user_id}/tenant-access")
def get_user_tenant_access(
    user_id: uuid.UUID,
    scope_user_id: uuid.UUID | None = None,
    scope_role: str | None = None,
    db: Session = Depends(get_db),
):
    from src.services.tenant_access import assert_can_manage_users, get_user_tenant_ids

    assert_can_manage_users(scope_role, db, scope_user_id)
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(404, "User not found")
    return {"user_id": str(user_id), "tenant_ids": [str(tid) for tid in get_user_tenant_ids(db, user_id)]}



@router.get("/admin/users")
def list_admin_users(
    search: str | None = None,
    tenant_id: uuid.UUID | None = None,
    role: str | None = None,
    scope_user_id: uuid.UUID | None = None,
    scope_role: str | None = None,
    db: Session = Depends(get_db),
):
    from src.services.tenant_access import assert_can_manage_users
    from src.services.user_access import serialize_admin_user

    assert_can_manage_users(scope_role, db, scope_user_id)
    from sqlalchemy import or_
    from src.models.orm import UserTenantAccess

    q = db.query(User).join(Tenant, User.tenant_id == Tenant.id)
    if tenant_id:
        assigned_ids = {
            row[0]
            for row in db.query(UserTenantAccess.user_id)
            .filter(UserTenantAccess.tenant_id == tenant_id)
            .all()
        }
        if assigned_ids:
            q = q.filter(or_(User.tenant_id == tenant_id, User.id.in_(assigned_ids)))
        else:
            q = q.filter(User.tenant_id == tenant_id)
    if role:
        q = q.filter(User.role == role)
    if search:
        term = f"%{search.strip()}%"
        q = q.filter(
            (User.full_name.ilike(term))
            | (User.email.ilike(term))
            | (Tenant.name.ilike(term))
            | (Tenant.bin.ilike(term))
        )
    users = q.order_by(Tenant.name, User.full_name).all()
    return [serialize_admin_user(db, user) for user in users]


@router.patch("/users/{user_id}")
def update_user_admin(
    user_id: uuid.UUID,
    data: UserUpdate,
    scope_user_id: uuid.UUID | None = None,
    scope_role: str | None = None,
    db: Session = Depends(get_db),
):
    from src.services.tenant_access import assert_can_manage_users
    from src.services.user_access import apply_user_update, serialize_admin_user

    assert_can_manage_users(scope_role, db, scope_user_id)
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(404, "User not found")
    apply_user_update(db, user, data)
    db.commit()
    db.refresh(user)
    return serialize_admin_user(db, user)


@router.get("/tenants/{tenant_id}/company")
def get_tenant_company(
    tenant_id: uuid.UUID,
    scope_user_id: uuid.UUID | None = None,
    scope_role: str | None = None,
    db: Session = Depends(get_db),
):
    from src.services.company_profile import get_company_profile
    from src.services.tenant_access import assert_tenant_visible

    assert_tenant_visible(db, tenant_id, scope_user_id, scope_role)
    profile = get_company_profile(db, tenant_id)
    if not profile:
        raise HTTPException(404, "Organization not found")
    return profile


@router.patch("/tenants/{tenant_id}/company")
def update_tenant_company(
    tenant_id: uuid.UUID,
    data: CompanyProfileUpdate,
    scope_user_id: uuid.UUID | None = None,
    scope_role: str | None = None,
    db: Session = Depends(get_db),
):
    from src.services.company_profile import update_company_profile
    from src.services.document_scope import build_document_scope
    from src.services.tenant_access import assert_tenant_visible
    from src.services.user_roles import can_edit_company_profile

    assert_tenant_visible(db, tenant_id, scope_user_id, scope_role)
    scope = build_document_scope(db, scope_user_id, scope_role)
    if not can_edit_company_profile(scope.role):
        raise HTTPException(403, "Недостаточно прав для редактирования карточки компании")
    try:
        result = update_company_profile(db, tenant_id, data.model_dump(exclude_unset=True))
    except ValueError as exc:
        raise HTTPException(404, str(exc)) from exc
    db.commit()
    return result


@router.post("/documents/upload", response_model=DocumentUploadResponse)
async def upload_document(
    tenant_id: uuid.UUID,
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    category: str | None = None,
    async_process: bool = False,
    sync: bool = False,
    uploaded_by: str | None = Form(None),
    created_by_user_id: str | None = Form(None),
    doc_type: str | None = Form(None),
    db: Session = Depends(get_db),
):
    tenant = db.query(Tenant).filter(Tenant.id == tenant_id).first()
    if not tenant:
        raise HTTPException(404, "Tenant not found")

    file_data = await file.read()
    mime_type = file.content_type or "application/octet-stream"
    filename = file.filename or "unknown"

    if async_process:
        process_document_task.delay(str(tenant_id))
        doc = Document(
            tenant_id=tenant_id, filename=filename,
            mime_type=mime_type, status="uploaded",
            raw_uri="", checksum="",
        )
        db.add(doc)
        db.commit()
        return DocumentUploadResponse(id=doc.id, filename=doc.filename, status=doc.status)

    expected_category = _validate_upload_category(category)

    orchestrator = Orchestrator(db)
    creator_id = None
    if created_by_user_id:
        try:
            creator_id = uuid.UUID(created_by_user_id)
        except ValueError as exc:
            raise HTTPException(400, "Invalid created_by_user_id") from exc
    try:
        if sync:
            doc = orchestrator.process_upload(
                tenant_id, file_data, filename, mime_type, expected_category,
                uploaded_by=uploaded_by, created_by_user_id=creator_id,
                hint_doc_type=doc_type,
            )
        else:
            from src.services.upload_worker import run_upload_pipeline
            doc = orchestrator.stage_upload(
                tenant_id, file_data, filename, mime_type, expected_category,
                uploaded_by=uploaded_by, created_by_user_id=creator_id,
                hint_doc_type=doc_type,
            )
            background_tasks.add_task(run_upload_pipeline, str(doc.id))
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    return DocumentUploadResponse(id=doc.id, filename=doc.filename, status=doc.status)




@router.post("/documents/ingest-text", response_model=DocumentUploadResponse)
def ingest_text_document(data: IngestTextDocumentRequest, db: Session = Depends(get_db)):
    """Ingest plain text as a document (skips OCR)."""
    import hashlib
    from src.agents.orchestrator import Orchestrator
    from src.models.enums import AuditAction, DocumentStatus
    from src.models.orm import AuditEvent, Document
    from src.services.document_scope import stamp_document_creator

    tenant = db.query(Tenant).filter(Tenant.id == data.tenant_id).first()
    if not tenant:
        raise HTTPException(404, "Tenant not found")

    expected_category = _validate_upload_category(data.category)
    file_data = data.text.encode("utf-8")
    checksum = hashlib.sha256(file_data).hexdigest()
    doc = Document(
        tenant_id=data.tenant_id,
        filename=data.filename,
        mime_type="text/plain",
        status=DocumentStatus.UPLOADED,
        raw_uri=f"inline://{data.filename}",
        checksum=checksum,
        page_count=1,
        page_uris=[],
        embedded_text=data.text,
        category=expected_category,
    )
    stamp_document_creator(doc, created_by_name=data.uploaded_by, created_by_user_id=data.created_by_user_id)
    db.add(doc)
    db.flush()
    upload_diff: dict = {"filename": data.filename}
    if data.uploaded_by:
        upload_diff["uploaded_by"] = data.uploaded_by
    if data.created_by_user_id:
        upload_diff["created_by_user_id"] = str(data.created_by_user_id)
    if data.doc_type:
        upload_diff["hint_doc_type"] = data.doc_type
    db.add(AuditEvent(entity_type="document", entity_id=doc.id, action=AuditAction.UPLOAD, diff_json=upload_diff))
    db.commit()

    orchestrator = Orchestrator(db)
    orchestrator.run_pipeline(doc.id, force_category=expected_category, force_doc_type=data.doc_type)
    db.refresh(doc)
    return DocumentUploadResponse(id=doc.id, filename=doc.filename, status=doc.status)


@router.post("/documents/generate", response_model=DocumentUploadResponse)
def generate_document(data: GenerateDocumentRequest, db: Session = Depends(get_db)):
    """Generate a document from structured fields and queue for review."""
    tenant = db.query(Tenant).filter(Tenant.id == data.tenant_id).first()
    if not tenant:
        raise HTTPException(404, "Tenant not found")
    try:
        orchestrator = Orchestrator(db)
        doc = orchestrator.process_generated(
            data.tenant_id,
            data.doc_type,
            data.fields_json,
            filename=data.filename,
            output_format=data.output_format,
            template_id=data.template_id,
            uploaded_by=data.uploaded_by,
            onlyoffice_draft_id=data.onlyoffice_draft_id,
            save_as_draft=data.save_as_draft,
            created_by_user_id=data.created_by_user_id,
        )
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    return DocumentUploadResponse(
        id=doc.id,
        filename=doc.filename,
        status=doc.status,
        message="Document generated and queued for review",
    )


@router.post("/documents/preview-text")
def preview_generated_text(body: dict, db: Session = Depends(get_db)):
    """Preview plain-text output for the document generator form."""
    from src.services.contract_id import ensure_contract_id_in_fields
    from src.services.document_generator import render_document_text
    from src.services.legal_templates import get_template_body

    doc_type = body.get("doc_type")
    fields = body.get("fields_json") or {}
    template_id = body.get("template_id")
    if not doc_type:
        raise HTTPException(400, "doc_type is required")
    tenant_raw = body.get("tenant_id")
    if tenant_raw:
        try:
            tenant_id = uuid.UUID(str(tenant_raw))
        except ValueError as exc:
            raise HTTPException(400, "Invalid tenant_id") from exc
        fields = ensure_contract_id_in_fields(db, tenant_id, doc_type, fields)
        fields["_tenant_id"] = str(tenant_id)
    custom = get_template_body(db, template_id, doc_type, fields)
    if custom is not None:
        return {"text": custom}
    return {"text": render_document_text(doc_type, fields)}

@router.post("/documents/preview-docx")
def preview_generated_docx(body: dict, db: Session = Depends(get_db)):
    """Legacy HTML preview — prefer /documents/preview-docx/file + client docx-preview."""
    from src.services.docx_preview import docx_to_html
    from src.services.docx_render import build_preview_docx_bytes

    doc_type = body.get("doc_type")
    if not doc_type:
        raise HTTPException(400, "doc_type is required")
    try:
        file_bytes, filename = build_preview_docx_bytes(
            db,
            doc_type=doc_type,
            fields=body.get("fields_json") or {},
            tenant_id=body.get("tenant_id"),
            template_id=body.get("template_id"),
        )
        html_body = docx_to_html(file_bytes)
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    except Exception as exc:
        raise HTTPException(500, f"Could not render Word preview: {exc}") from exc
    return {"html": html_body, "filename": filename, "format": "docx"}


@router.post("/documents/preview-docx/file")
def preview_generated_docx_file(
    body: dict,
    as_pdf: bool = False,
    db: Session = Depends(get_db),
):
    """Return rendered Word bytes (or PDF when LibreOffice is available) for faithful preview."""
    from fastapi.responses import Response
    from src.services.docx_preview import DOCX_MIME, docx_to_pdf_preview
    from src.services.docx_render import build_preview_docx_bytes

    doc_type = body.get("doc_type")
    if not doc_type:
        raise HTTPException(400, "doc_type is required")
    try:
        file_bytes, filename = build_preview_docx_bytes(
            db,
            doc_type=doc_type,
            fields=body.get("fields_json") or {},
            tenant_id=body.get("tenant_id"),
            template_id=body.get("template_id"),
        )
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    except Exception as exc:
        raise HTTPException(500, f"Could not render Word preview: {exc}") from exc

    if as_pdf:
        pdf_bytes = docx_to_pdf_preview(file_bytes)
        if not pdf_bytes:
            raise HTTPException(503, "PDF preview requires LibreOffice (soffice)")
        safe = filename.replace(".docx", ".pdf").replace('"', "")
        return Response(
            content=pdf_bytes,
            media_type="application/pdf",
            headers=content_disposition_header(safe),
        )

    safe = filename.replace('"', "")
    return Response(
        content=file_bytes,
        media_type=DOCX_MIME,
        headers=content_disposition_header(safe),
    )


@router.get("/tenants/{tenant_id}/next-contract-id")
def get_next_contract_id(
    tenant_id: uuid.UUID,
    doc_type: str | None = None,
    document_kind: str | None = None,
    parent_contract_number: str | None = None,
    db: Session = Depends(get_db),
):
    """Suggest the next system contract reference for generator forms."""
    from src.services.contract_id import next_contract_id

    tenant = db.query(Tenant).filter(Tenant.id == tenant_id).first()
    if not tenant:
        raise HTTPException(404, "Tenant not found")
    try:
        contract_id = next_contract_id(db, tenant_id, doc_type, document_kind, parent_contract_number)
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    return {
        "contract_id": contract_id,
        "doc_type": doc_type,
        "document_kind": document_kind,
        "parent_contract_number": parent_contract_number,
    }


@router.get("/tasks")
def list_wizard_tasks(category: str | None = None):
    from src.services.task_catalog import list_tasks, load_task_catalog

    catalog = load_task_catalog()
    return {
        "version": catalog.get("version", 1),
        "tasks": list_tasks(category),
        "output_formats": catalog.get("output_formats", []),
    }


@router.get("/doc-types")
def list_doc_types(category: str | None = None):
    from src.agents.doc_type_specs import DOC_TYPE_SPECS, DOC_TYPE_TO_DATASET
    from src.services.document_generator import DOC_TYPE_LABELS

    result = []
    for spec in DOC_TYPE_SPECS:
        if category and spec.category != category:
            continue
        result.append({
            "doc_type": spec.doc_type,
            "category": spec.category,
            "label": DOC_TYPE_LABELS.get(spec.doc_type, spec.doc_type.replace("_", " ").title()),
            "dataset_id": DOC_TYPE_TO_DATASET.get(spec.doc_type),
        })
    return result



@router.get("/documents")
def list_documents_paginated(
    request: Request,
    search: str | None = None,
    status: str | None = None,
    category: str | None = None,
    tenant_id: uuid.UUID | None = None,
    scope_user_id: uuid.UUID | None = None,
    scope_role: str | None = None,
    limit: int | None = 50,
    offset: int | None = 0,
    db: Session = Depends(get_db),
):
    from src.api.pagination import clamp_limit, page_response, paginate_query
    from src.services.document_scope import apply_tenant_filter, build_document_scope

    scope = build_document_scope(db, scope_user_id, scope_role)
    q = db.query(Document)
    q = apply_tenant_filter(q, scope, tenant_id)
    q = scope.apply_document_filter(q)
    if status:
        q = q.filter(Document.status == status)
    if category:
        q = q.filter(Document.category == category)
    if search:
        q = q.filter(Document.filename.ilike(f"%{search}%"))
    q = q.order_by(Document.created_at.desc())
    lim = clamp_limit(limit)
    off = max(offset or 0, 0)
    rows, total = paginate_query(q, lim, off)
    base = str(request.base_url).rstrip("/")
    items = []
    for d in rows:
        row = {
            "id": str(d.id), "tenant_id": str(d.tenant_id), "filename": d.filename,
            "category": d.category, "status": d.status, "page_count": d.page_count,
            "mime_type": d.mime_type, "confidence": d.classification_confidence,
            "created_at": str(d.created_at),
        }
        row.update(document_file_meta(d, base))
        items.append(row)
    return page_response(items, total, lim, off)


@router.get("/documents/{document_id}/extraction", response_model=ExtractionResponse)
def get_extraction(
    document_id: uuid.UUID,
    scope_user_id: uuid.UUID | None = None,
    scope_role: str | None = None,
    db: Session = Depends(get_db),
):
    from src.services.document_scope import assert_document_access, build_document_scope

    doc = db.query(Document).filter(Document.id == document_id).first()
    if not doc:
        raise HTTPException(404, "Document not found")
    scope = build_document_scope(db, scope_user_id, scope_role)
    assert_document_access(db, doc, scope)

    extraction = (
        db.query(Extraction)
        .filter(Extraction.document_id == document_id)
        .order_by(Extraction.created_at.desc())
        .first()
    )
    if not extraction:
        raise HTTPException(404, "Extraction not found")
    from src.services.extraction_datasets import get_dataset_for_extraction, normalize_extraction_parties
    from src.services.document_executor import apply_executor_to_fields, resolve_document_executor
    executor = resolve_document_executor(db, document_id)
    fields = apply_executor_to_fields(extraction.fields_json or {}, executor)
    normalize_extraction_parties(fields)
    payload = ExtractionResponse.model_validate(extraction).model_dump()
    payload["fields_json"] = fields
    payload["dataset_id"] = get_dataset_for_extraction(extraction.category, fields)
    return payload




@router.post("/documents/{document_id}/reextract", response_model=ExtractionResponse)
def reextract_document(document_id: uuid.UUID, db: Session = Depends(get_db)):
    """Re-run field extraction (rules + DeepSeek) on stored OCR text."""
    from src.agents.orchestrator import _tenant_allow_cloud
    from src.models.enums import DocumentStatus
    from src.models.orm import Tenant
    from src.services.extraction_datasets import get_dataset_for_extraction, reextract_document_fields

    doc = db.query(Document).filter(Document.id == document_id).first()
    if not doc:
        raise HTTPException(404, "Document not found")
    extraction = (
        db.query(Extraction)
        .filter(Extraction.document_id == document_id)
        .order_by(Extraction.created_at.desc())
        .first()
    )
    if not extraction:
        raise HTTPException(404, "Extraction not found")
    ocr_text = extraction.ocr_text or doc.embedded_text or ""
    if not ocr_text.strip():
        raise HTTPException(400, "No OCR text available for re-extraction")

    tenant = db.query(Tenant).filter(Tenant.id == doc.tenant_id).first()
    fields = reextract_document_fields(
        extraction.category,
        dict(extraction.fields_json or {}),
        ocr_text,
        doc.filename,
        (extraction.fields_json or {}).get("doc_type"),
        allow_cloud=_tenant_allow_cloud(tenant),
        force_llm=True,
    )
    extraction.fields_json = fields
    from src.agents.validator import validate_extraction
    validation = validate_extraction(db, doc.tenant_id, extraction.category, fields)
    extraction.validation_errors = validation.errors + validation.warnings
    doc.status = DocumentStatus.DRAFT
    if extraction.category == "legal":
        from src.services.contract_constants import prepare_legal_trade_fields
        from src.agents.legal_loader import sync_legal_trade_draft
        fields = prepare_legal_trade_fields(fields)
        extraction.fields_json = fields
        sync_legal_trade_draft(db, doc.tenant_id, extraction.id, fields)
    db.commit()
    db.refresh(extraction)

    payload = ExtractionResponse.model_validate(extraction).model_dump()
    payload["dataset_id"] = get_dataset_for_extraction(extraction.category, fields)
    return payload




@router.post("/documents/{document_id}/autofill", response_model=ExtractionResponse)
def autofill_document(
    document_id: uuid.UUID,
    doc_type: str | None = Query(None),
    db: Session = Depends(get_db),
):
    """Run OCR pipeline if needed, then LLM field extraction into the document card."""
    from src.agents.orchestrator import Orchestrator, _tenant_allow_cloud
    from src.agents.validator import validate_extraction
    from src.models.enums import DocumentStatus
    from src.models.orm import Extraction, Tenant
    from src.services.extraction_datasets import get_dataset_for_extraction, reextract_document_fields

    orchestrator = Orchestrator(db)
    doc = db.query(Document).filter(Document.id == document_id).first()
    if not doc:
        raise HTTPException(404, "Document not found")

    needs_pipeline = (
        doc.status in {DocumentStatus.PROCESSING, DocumentStatus.UPLOADED}
        or not doc.page_count
    )
    if needs_pipeline:
        try:
            orchestrator.complete_upload(document_id)
        except Exception as exc:
            raise HTTPException(500, f"OCR pipeline failed: {exc}") from exc
        db.refresh(doc)

    def _latest_extraction():
        return (
            db.query(Extraction)
            .filter(Extraction.document_id == document_id)
            .order_by(Extraction.created_at.desc())
            .first()
        )

    extraction = _latest_extraction()
    hint_from_upload = orchestrator._upload_hint_doc_type(document_id)
    pipeline_doc_type = doc_type or hint_from_upload
    if not extraction:
        orchestrator.run_pipeline(
            document_id,
            force_category=doc.category,
            force_doc_type=pipeline_doc_type,
        )
        db.refresh(doc)
        extraction = _latest_extraction()

    if not extraction:
        raise HTTPException(400, "Не удалось выполнить OCR и извлечение полей")

    ocr_text = extraction.ocr_text or doc.embedded_text or ""
    if not ocr_text.strip():
        orchestrator.run_pipeline(
            document_id,
            force_category=doc.category,
            force_doc_type=pipeline_doc_type,
        )
        db.refresh(doc)
        extraction = _latest_extraction()
        if extraction:
            ocr_text = extraction.ocr_text or doc.embedded_text or ""

    type_hint = doc_type or (extraction.fields_json or {}).get("doc_type") or hint_from_upload

    if not ocr_text.strip():
        if type_hint and extraction.category == "legal":
            from src.services.contract_constants import prepare_legal_trade_fields
            from src.agents.legal_loader import sync_legal_trade_draft
            fields = prepare_legal_trade_fields({**(extraction.fields_json or {}), "doc_type": type_hint})
            extraction.fields_json = fields
            validation = validate_extraction(db, doc.tenant_id, extraction.category, fields)
            extraction.validation_errors = validation.errors + validation.warnings
            doc.status = DocumentStatus.DRAFT
            sync_legal_trade_draft(db, doc.tenant_id, extraction.id, fields)
            db.commit()
            db.refresh(extraction)
            payload = ExtractionResponse.model_validate(extraction).model_dump()
            payload["dataset_id"] = get_dataset_for_extraction(extraction.category, fields)
            return payload
        raise HTTPException(400, "Текст документа не распознан — проверьте качество файла")

    tenant = db.query(Tenant).filter(Tenant.id == doc.tenant_id).first()
    fields = reextract_document_fields(
        extraction.category,
        dict(extraction.fields_json or {}),
        ocr_text,
        doc.filename,
        type_hint,
        allow_cloud=_tenant_allow_cloud(tenant),
        force_llm=True,
    )
    if doc_type:
        fields["doc_type"] = doc_type
    extraction.fields_json = fields
    validation = validate_extraction(db, doc.tenant_id, extraction.category, fields)
    extraction.validation_errors = validation.errors + validation.warnings
    doc.status = DocumentStatus.DRAFT
    if extraction.category == "legal":
        from src.services.contract_constants import prepare_legal_trade_fields
        from src.agents.legal_loader import sync_legal_trade_draft
        fields = prepare_legal_trade_fields(fields)
        extraction.fields_json = fields
        sync_legal_trade_draft(db, doc.tenant_id, extraction.id, fields)
    db.commit()
    db.refresh(extraction)

    payload = ExtractionResponse.model_validate(extraction).model_dump()
    payload["dataset_id"] = get_dataset_for_extraction(extraction.category, fields)
    return payload




@router.post("/documents/{document_id}/draft", response_model=SaveDocumentDraftResponse)
def save_document_draft(
    document_id: uuid.UUID,
    body: SaveDocumentDraftRequest,
    db: Session = Depends(get_db),
):
    from src.agents.orchestrator import Orchestrator
    from src.models.schemas import SaveDocumentDraftResponse

    orchestrator = Orchestrator(db)
    try:
        result = orchestrator.save_document_draft(
            document_id,
            body.fields_json,
            actor=body.actor,
            onlyoffice_draft_id=body.onlyoffice_draft_id,
            preserve_word=body.preserve_word,
        )
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    return SaveDocumentDraftResponse.model_validate(result)


@router.post("/documents/{document_id}/reopen", response_model=ReopenDocumentResponse)
def reopen_document_for_edit(
    document_id: uuid.UUID,
    body: ReopenDocumentRequest | None = None,
    db: Session = Depends(get_db),
):
    from src.agents.orchestrator import Orchestrator
    from src.models.schemas import ReopenDocumentRequest, ReopenDocumentResponse

    orchestrator = Orchestrator(db)
    actor = body.actor if body else "user"
    try:
        result = orchestrator.reopen_document_for_edit(document_id, actor=actor)
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    return ReopenDocumentResponse.model_validate(result)


@router.post("/documents/{document_id}/replace-file", response_model=DocumentUploadResponse)
async def replace_document_file(
    document_id: uuid.UUID,
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    uploaded_by: str | None = Form(None),
    db: Session = Depends(get_db),
):
    from src.agents.orchestrator import Orchestrator
    from src.services.upload_worker import run_upload_pipeline

    doc = db.query(Document).filter(Document.id == document_id).first()
    if not doc:
        raise HTTPException(404, "Document not found")

    file_data = await file.read()
    mime_type = file.content_type or "application/octet-stream"
    filename = file.filename or "unknown"

    orchestrator = Orchestrator(db)
    try:
        doc = orchestrator.replace_document_file(
            document_id, file_data, filename, mime_type, uploaded_by=uploaded_by,
        )
        background_tasks.add_task(run_upload_pipeline, str(doc.id))
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    return DocumentUploadResponse(id=doc.id, filename=doc.filename, status=doc.status)


@router.get("/documents/{document_id}/related")
def get_document_related(document_id: uuid.UUID, db: Session = Depends(get_db)):
    from src.services.document_relations import list_related_documents

    doc = db.query(Document).filter(Document.id == document_id).first()
    if not doc:
        raise HTTPException(404, "Document not found")
    return {"items": list_related_documents(db, document_id)}


@router.get("/documents/{document_id}/comments")
def list_document_comments(
    document_id: uuid.UUID,
    limit: int | None = 50,
    offset: int | None = 0,
    db: Session = Depends(get_db),
):
    from src.api.pagination import clamp_limit, page_response, paginate_query

    doc = db.query(Document).filter(Document.id == document_id).first()
    if not doc:
        raise HTTPException(404, "Document not found")

    q = (
        db.query(DocumentComment)
        .filter(DocumentComment.document_id == document_id)
        .order_by(DocumentComment.created_at.desc())
    )
    lim = clamp_limit(limit)
    off = max(offset or 0, 0)
    rows, total = paginate_query(q, lim, off)
    items = [CommentResponse.model_validate(c).model_dump(mode="json") for c in rows]
    return page_response(items, total, lim, off)


@router.post("/documents/{document_id}/comments", response_model=CommentResponse)
def create_document_comment(
    document_id: uuid.UUID,
    data: CommentCreate,
    db: Session = Depends(get_db),
):
    from src.models.enums import AuditAction

    doc = db.query(Document).filter(Document.id == document_id).first()
    if not doc:
        raise HTTPException(404, "Document not found")

    comment = DocumentComment(
        document_id=doc.id,
        tenant_id=doc.tenant_id,
        author=data.author,
        body=data.body.strip(),
    )
    db.add(comment)
    db.flush()
    db.add(AuditEvent(
        entity_type="document",
        entity_id=doc.id,
        actor=data.author,
        action=AuditAction.COMMENT,
        diff_json={"comment_id": str(comment.id), "body_preview": data.body[:200]},
    ))
    db.commit()
    db.refresh(comment)
    return comment


@router.get("/review/queue")
def review_queue(
    tenant_id: uuid.UUID | None = None,
    category: str | None = None,
    scope_user_id: uuid.UUID | None = None,
    scope_role: str | None = None,
    limit: int | None = 50,
    offset: int | None = 0,
    db: Session = Depends(get_db),
):
    from src.api.pagination import clamp_limit, page_response, paginate_query
    from src.services.document_scope import apply_tenant_filter, build_document_scope

    scope = build_document_scope(db, scope_user_id, scope_role)
    q = db.query(Document).filter(Document.status.in_(["needs_review", "draft"]))
    if category:
        q = q.filter(Document.category == category)
    q = apply_tenant_filter(q, scope, tenant_id)
    q = scope.apply_document_filter(q)
    q = q.order_by(Document.created_at.desc())
    lim = clamp_limit(limit)
    off = max(offset or 0, 0)
    docs, total = paginate_query(q, lim, off)

    items = []
    for doc in docs:
        extraction = (
            db.query(Extraction)
            .filter(Extraction.document_id == doc.id)
            .order_by(Extraction.created_at.desc())
            .first()
        )
        if extraction:
            completeness = None
            from src.services.extraction_datasets import compute_completeness, get_dataset_for_extraction
            dataset_id = get_dataset_for_extraction(extraction.category, extraction.fields_json or {})
            if dataset_id:
                completeness = compute_completeness(extraction.fields_json or {}, dataset_id)
            party_completeness = None
            if extraction.category == "legal":
                from src.services.extraction_datasets import compute_parties_completeness
                parties = (extraction.fields_json or {}).get("parties") or []
                if parties:
                    party_completeness = compute_parties_completeness(parties)
            items.append(ReviewQueueItem(
                document=DocumentResponse.model_validate(doc),
                extraction=ExtractionResponse.model_validate(extraction),
                completeness=completeness,
                party_completeness=party_completeness,
            ).model_dump())
    return page_response(items, total, lim, off)


@router.post("/review/{document_id}")
def review_document(
    document_id: uuid.UUID,
    action: ReviewAction,
    db: Session = Depends(get_db),
):
    from src.models.legal_trade import LegalTradeContract
    orchestrator = Orchestrator(db)
    try:
        doc = orchestrator.handle_review(document_id, action)
    except ValueError as e:
        raise HTTPException(400, str(e))
    record_id = None
    record_type = None
    if action.action == "approve" and doc.category == "legal":
        ext = (
            db.query(Extraction)
            .filter(Extraction.document_id == document_id, Extraction.is_approved.is_(True))
            .order_by(Extraction.created_at.desc())
            .first()
        )
        if ext:
            fields = ext.fields_json or {}
            from src.services.contract_constants import TRADE_DOC_TYPES
            if fields.get("doc_type") in TRADE_DOC_TYPES:
                row = db.query(LegalTradeContract).filter(LegalTradeContract.extraction_id == ext.id).first()
                if row:
                    record_id = str(row.id)
                    record_type = "legal_trade_contract"
    return {"id": doc.id, "status": doc.status, "record_id": record_id, "record_type": record_type}




@router.get("/inbox/status")
def get_inbox_status():
    from src.services.folder_ingest import inbox_status
    return inbox_status()


@router.post("/inbox/scan")
def scan_inbox_now():
    from src.services.folder_ingest import scan_inbox
    results = scan_inbox()
    return {
        "scanned": len(results),
        "results": [r.__dict__ for r in results],
    }



@router.get("/data/summary")
def data_summary(db: Session = Depends(get_db)):
    from src.models.orm import (
        AccountingInvoice, AuditEvent, BankPayment, Document, Extraction,
        HrContract, LegalContract, Tenant,
    )
    from src.models.legal_trade import LegalTradeContract
    from src.models.counterparty import Counterparty
    return {
        "database": "sqlite" if "sqlite" in str(db.bind.url) else "postgresql",
        "tenants": db.query(Tenant).count(),
        "documents": db.query(Document).count(),
        "extractions": db.query(Extraction).count(),
        "audit_events": db.query(AuditEvent).count(),
        "counterparties": db.query(Counterparty).count(),
        "records": {
            "accounting": db.query(AccountingInvoice).count(),
            "bank": db.query(BankPayment).count(),
            "legal": db.query(LegalTradeContract).count(),
            "hr": db.query(HrContract).count(),
        },
    }


@router.get("/documents/{document_id}")
def get_document(
    document_id: uuid.UUID,
    request: Request,
    scope_user_id: uuid.UUID | None = None,
    scope_role: str | None = None,
    db: Session = Depends(get_db),
):
    from src.services.document_scope import assert_document_access, build_document_scope

    doc = db.query(Document).filter(Document.id == document_id).first()
    if not doc:
        raise HTTPException(404, "Document not found")
    scope = build_document_scope(db, scope_user_id, scope_role)
    assert_document_access(db, doc, scope)
    from src.services.document_executor import resolve_document_executor
    base = str(request.base_url).rstrip("/")
    return {
        "id": str(doc.id),
        "tenant_id": str(doc.tenant_id),
        "filename": doc.filename,
        "mime_type": doc.mime_type,
        "category": doc.category,
        "status": doc.status,
        "page_count": doc.page_count,
        "classification_confidence": doc.classification_confidence,
        "language": doc.language,
        "created_at": str(doc.created_at),
        "updated_at": str(doc.updated_at) if doc.updated_at else None,
        "checksum": doc.checksum,
        "created_by": doc.created_by_name or resolve_document_executor(db, doc.id),
        "created_by_user_id": str(doc.created_by_user_id) if doc.created_by_user_id else None,
        **document_file_meta(doc, base),
    }


@router.get("/documents/{document_id}/file")
def download_document_file(
    document_id: uuid.UUID,
    scope_user_id: uuid.UUID | None = None,
    scope_role: str | None = None,
    db: Session = Depends(get_db),
):
    from fastapi.responses import Response
    from src.services.document_scope import assert_document_access, build_document_scope

    doc = db.query(Document).filter(Document.id == document_id).first()
    if not doc:
        raise HTTPException(404, "Document not found")
    scope = build_document_scope(db, scope_user_id, scope_role)
    assert_document_access(db, doc, scope)
    try:
        data, media_type = read_document_bytes(doc)
    except FileNotFoundError:
        raise HTTPException(404, "File not found for this document")
    from src.services.docx_preview import is_docx_file as _is_docx_file

    disposition = "inline" if media_type.startswith(("application/pdf", "image/", "text/")) or _is_docx_file(doc.mime_type, doc.filename) else "attachment"
    safe_name = (doc.filename or "document").replace('"', "")
    return Response(
        content=data,
        media_type=media_type,
        headers=content_disposition_header(safe_name, disposition),
    )


@router.get("/documents/{document_id}/onlyoffice-file")
def download_document_file_for_onlyoffice(
    document_id: uuid.UUID,
    db: Session = Depends(get_db),
):
    """File download for OnlyOffice Document Server (no browser scope params)."""
    from fastapi.responses import Response
    from src.services.docx_preview import is_docx_file as _is_docx_file

    doc = db.query(Document).filter(Document.id == document_id).first()
    if not doc:
        raise HTTPException(404, "Document not found")
    try:
        data, media_type = read_document_bytes(doc)
    except FileNotFoundError:
        raise HTTPException(404, "File not found for this document")
    disposition = (
        "inline"
        if media_type.startswith(("application/pdf", "image/", "text/"))
        or _is_docx_file(doc.mime_type, doc.filename)
        else "attachment"
    )
    safe_name = (doc.filename or "document").replace('"', "")
    return Response(
        content=data,
        media_type=media_type,
        headers={
            **content_disposition_header(safe_name, disposition),
            "Cache-Control": "no-store, no-cache, must-revalidate",
            "Pragma": "no-cache",
        },
    )


@router.get("/documents/{document_id}/docx-preview")
def preview_docx_html(document_id: uuid.UUID, db: Session = Depends(get_db)):
    from src.services.docx_preview import docx_to_html, is_docx_file

    doc = db.query(Document).filter(Document.id == document_id).first()
    if not doc:
        raise HTTPException(404, "Document not found")
    if not is_docx_file(doc.mime_type, doc.filename):
        raise HTTPException(400, "Document is not a Word file")
    if not (doc.filename or "").lower().endswith(".docx"):
        raise HTTPException(400, "Only .docx preview is supported (legacy .doc not supported)")

    try:
        data, _ = read_document_bytes(doc)
        html_body = docx_to_html(data)
    except FileNotFoundError:
        raise HTTPException(404, "File not found for this document")
    except ValueError as exc:
        raise HTTPException(400, str(exc))

    return {"html": html_body, "filename": doc.filename}


@router.get("/documents/{document_id}/word-preview.pdf")
def preview_document_word_pdf(document_id: uuid.UUID, db: Session = Depends(get_db)):
    from fastapi.responses import Response
    from src.services.docx_preview import docx_to_pdf_preview, is_docx_file

    doc = db.query(Document).filter(Document.id == document_id).first()
    if not doc:
        raise HTTPException(404, "Document not found")
    if not is_docx_file(doc.mime_type, doc.filename):
        raise HTTPException(400, "Document is not a Word file")
    if not (doc.filename or "").lower().endswith(".docx"):
        raise HTTPException(400, "Only .docx preview is supported")

    try:
        data, _ = read_document_bytes(doc)
    except FileNotFoundError:
        raise HTTPException(404, "File not found for this document")

    pdf_bytes = docx_to_pdf_preview(data)
    if not pdf_bytes:
        raise HTTPException(503, "PDF preview requires LibreOffice (soffice)")
    safe = (doc.filename or "document.docx").replace(".docx", ".pdf").replace('"', "")
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers=content_disposition_header(safe),
    )


@router.get("/documents/{document_id}/final.pdf")
def download_document_final_pdf(
    document_id: uuid.UUID,
    scope_user_id: uuid.UUID | None = None,
    scope_role: str | None = None,
    db: Session = Depends(get_db),
):
    from fastapi.responses import Response
    from src.services.document_files import read_final_pdf_bytes
    from src.services.document_scope import assert_document_access, build_document_scope

    doc = db.query(Document).filter(Document.id == document_id).first()
    if not doc:
        raise HTTPException(404, "Document not found")
    scope = build_document_scope(db, scope_user_id, scope_role)
    assert_document_access(db, doc, scope)
    try:
        data, media_type = read_final_pdf_bytes(doc)
    except FileNotFoundError:
        raise HTTPException(404, "Final PDF not found for this document")
    safe = (doc.final_pdf_filename or "contract.pdf").replace('"', "")
    return Response(
        content=data,
        media_type=media_type,
        headers=content_disposition_header(safe, "inline"),
    )


@router.get("/data/documents")
def list_documents(request: Request, db: Session = Depends(get_db)):
    docs = db.query(Document).order_by(Document.created_at.desc()).all()
    base = str(request.base_url).rstrip("/")
    result = []
    for d in docs:
        row = {
            "id": str(d.id), "filename": d.filename, "category": d.category,
            "status": d.status, "page_count": d.page_count,
            "mime_type": d.mime_type,
            "confidence": d.classification_confidence,
            "created_at": str(d.created_at),
        }
        row.update(document_file_meta(d, base))
        result.append(row)
    return result


@router.get("/data/records/{category}")
def list_records(category: str, db: Session = Depends(get_db)):
    from src.models.orm import (
        AccountingInvoice, BankPayment, HrContract, LegalContract,
    )
    from src.models.legal_trade import LegalTradeContract
    models = {
        "accounting": AccountingInvoice,
        "bank": BankPayment,
        "legal": LegalTradeContract,
        "hr": HrContract,
    }
    model = models.get(category)
    if not model:
        raise HTTPException(404, f"Unknown category: {category}")
    rows = db.query(model).all()
    result = []
    for r in rows:
        row = {"id": str(r.id), "fields_json": r.fields_json}
        for col in r.__table__.columns:
            if col.name not in ("id", "fields_json", "tenant_id", "extraction_id"):
                val = getattr(r, col.name)
                if val is not None:
                    row[col.name] = str(val) if hasattr(val, "isoformat") else val
        result.append(row)
    return result


@router.get("/data/extractions")
def list_extractions(db: Session = Depends(get_db)):
    rows = db.query(Extraction).order_by(Extraction.created_at.desc()).all()
    return [
        {
            "id": str(e.id), "document_id": str(e.document_id),
            "category": e.category, "is_approved": e.is_approved,
            "fields_json": e.fields_json,
            "validation_errors": e.validation_errors,
            "approved_by": e.approved_by,
        }
        for e in rows
    ]



@router.get("/data/legal/contracts")
def list_legal_contracts(
    request: Request,
    tenant_id: uuid.UUID | None = None,
    search: str | None = None,
    scope_user_id: uuid.UUID | None = None,
    scope_role: str | None = None,
    limit: int | None = 50,
    offset: int | None = 0,
    db: Session = Depends(get_db),
):
    from src.api.pagination import clamp_limit, page_response, paginate_query
    from src.models.legal_trade import LegalTradeContract
    from src.services.document_scope import apply_tenant_filter, assert_document_access, build_document_scope

    scope = build_document_scope(db, scope_user_id, scope_role)
    q = db.query(LegalTradeContract)
    if tenant_id is not None:
        from src.services.document_scope import assert_scope_tenant_access
        assert_scope_tenant_access(scope, tenant_id)
        q = q.filter(LegalTradeContract.tenant_id == tenant_id)
    elif scope.is_administrator():
        pass
    elif scope.role == "project_manager" and scope.allowed_tenant_ids:
        q = q.filter(LegalTradeContract.tenant_id.in_(scope.allowed_tenant_ids))
    elif scope.home_tenant_id:
        q = q.filter(LegalTradeContract.tenant_id == scope.home_tenant_id)
    else:
        q = q.filter(False)
    if not scope.sees_all_tenant_documents():
        q = (
            q.join(Extraction, Extraction.id == LegalTradeContract.extraction_id)
            .join(Document, Document.id == Extraction.document_id)
        )
        q = scope.apply_document_filter(q)
    q = q.filter(LegalTradeContract.status.notin_(["archived", "deleted"]))
    if search:
        like = f"%{search}%"
        q = q.filter(LegalTradeContract.contract_number.ilike(like))
    q = q.order_by(LegalTradeContract.created_at.desc())
    lim = clamp_limit(limit)
    off = max(offset or 0, 0)
    rows, total = paginate_query(q, lim, off)
    base = str(request.base_url).rstrip("/")
    result = []
    for r in rows:
        ext = db.query(Extraction).filter(Extraction.id == r.extraction_id).first()
        doc = db.query(Document).filter(Document.id == ext.document_id).first() if ext else None
        seller = next((p.name for p in r.parties if p.role == "seller"), None)
        buyer = next((p.name for p in r.parties if p.role == "buyer"), None)
        item = {
            "id": str(r.id),
            "contract_number": r.contract_number,
            "contract_date": str(r.contract_date) if r.contract_date else None,
            "operation_type": r.operation_type,
            "contract_subtype": r.contract_subtype,
            "tender_number": r.tender_number,
            "seller": seller,
            "buyer": buyer,
            "commodity_group": r.commodity_group,
            "total_amount": r.total_amount,
            "currency": r.currency,
            "incoterms": r.incoterms,
            "payment_method": r.payment_method,
            "valid_from": str(r.valid_from) if r.valid_from else None,
            "valid_until": str(r.valid_until) if r.valid_until else None,
            "status": r.status,
            "line_count": len(r.lines),
            "created_at": str(r.created_at),
        }
        if doc:
            item.update(document_file_meta(doc, base))
        result.append(item)
    return page_response(result, total, lim, off)


@router.get("/data/legal/contracts/{contract_id}")
def get_legal_contract(
    contract_id: uuid.UUID,
    request: Request,
    scope_user_id: uuid.UUID | None = None,
    scope_role: str | None = None,
    db: Session = Depends(get_db),
):
    from src.models.legal_trade import LegalTradeContract
    from src.services.document_scope import assert_document_access, build_document_scope

    c = db.query(LegalTradeContract).filter(LegalTradeContract.id == contract_id).first()
    if not c:
        raise HTTPException(404, "Contract not found")
    scope = build_document_scope(db, scope_user_id, scope_role)
    if not scope.sees_all_tenant_documents():
        ext = db.query(Extraction).filter(Extraction.id == c.extraction_id).first()
        doc = db.query(Document).filter(Document.id == ext.document_id).first() if ext else None
        if not doc:
            raise HTTPException(404, "Contract not found")
        assert_document_access(db, doc, scope)
    from src.services.extraction_datasets import compute_completeness, get_dataset_for_extraction
    fields_json = c.fields_json or {}
    dataset_id = get_dataset_for_extraction("legal", fields_json) or "legal_trade_contract"
    return {
        "id": str(c.id),
        "extraction_id": str(c.extraction_id),
        "doc_type": fields_json.get("doc_type"),
        "contract_number": c.contract_number,
        "contract_date": str(c.contract_date) if c.contract_date else None,
        "operation_type": c.operation_type,
        "contract_subtype": c.contract_subtype,
        "tender_number": c.tender_number,
        "commodity_group": c.commodity_group,
        "total_amount": c.total_amount,
        "currency": c.currency,
        "incoterms": c.incoterms,
        "payment_method": c.payment_method,
        "valid_from": str(c.valid_from) if c.valid_from else None,
        "valid_until": str(c.valid_until) if c.valid_until else None,
        "admin": (c.fields_json or {}).get("admin"),
        "financial": (c.fields_json or {}).get("financial"),
        "lifecycle": (c.fields_json or {}).get("lifecycle"),
        "legal_compliance": (c.fields_json or {}).get("legal_compliance"),
        "completeness": compute_completeness(fields_json, dataset_id),
        "parties": [
            {**({"role": p.role, "name": p.name, "bin": p.bin, "country": p.country,
                  "address": p.address, "vendor_number": p.vendor_number, "contact_email": p.contact_email,
                  "counterparty_id": str(p.counterparty_id) if p.counterparty_id else None}),
             **(p.requisites_json or {})}
            for p in c.parties
        ],
        "lines": [
            {"line_no": l.line_no, "commodity": l.commodity, "grade_class": l.grade_class,
             "quantity": l.quantity, "unit": l.unit, "unit_price": l.unit_price, "line_amount": l.line_amount}
            for l in c.lines
        ],
        "deadlines": [
            {"deadline_type": d.deadline_type, "due_date": str(d.due_date) if d.due_date else None,
             "due_date_end": str(d.due_date_end) if d.due_date_end else None, "description": d.description}
            for d in c.deadlines
        ],
        "conditions": [
            {"condition_type": x.condition_type, "text": x.text, "value": x.value}
            for x in c.conditions
        ],
        "payment_terms": [
            {"tranche_no": pt.tranche_no, "amount_pct": pt.amount_pct, "amount_value": pt.amount_value,
             "days_after_event": pt.days_after_event, "trigger_event": pt.trigger_event}
            for pt in c.payment_terms
        ],
        **(
            document_file_meta(doc, str(request.base_url).rstrip("/"))
            if (doc := (
                db.query(Document)
                .filter(Document.id == ext.document_id)
                .first()
                if (ext := db.query(Extraction).filter(Extraction.id == c.extraction_id).first())
                else None
            ))
            else {}
        ),
    }


@router.get("/datasets")
def list_extraction_datasets():
    from src.services.extraction_datasets import list_datasets
    return list_datasets()


@router.get("/datasets/{dataset_id}")
def get_extraction_dataset(dataset_id: str):
    from src.services.extraction_datasets import load_dataset
    try:
        return load_dataset(dataset_id)
    except FileNotFoundError:
        raise HTTPException(404, f"Dataset not found: {dataset_id}")


@router.post("/datasets/{dataset_id}/completeness")
def dataset_completeness(dataset_id: str, body: dict):
    from src.services.extraction_datasets import compute_completeness, load_dataset
    try:
        load_dataset(dataset_id)
    except FileNotFoundError:
        raise HTTPException(404, f"Dataset not found: {dataset_id}")
    fields = body.get("fields_json") or body
    return compute_completeness(fields, dataset_id)


@router.get("/extractions/{extraction_id}/completeness")
def extraction_completeness(extraction_id: uuid.UUID, db: Session = Depends(get_db)):
    from src.services.extraction_datasets import compute_completeness, get_dataset_for_extraction
    extraction = db.query(Extraction).filter(Extraction.id == extraction_id).first()
    if not extraction:
        raise HTTPException(404, "Extraction not found")
    dataset_id = get_dataset_for_extraction(extraction.category, extraction.fields_json or {})
    if not dataset_id:
        raise HTTPException(404, f"No dataset for category: {extraction.category}")
    return compute_completeness(extraction.fields_json or {}, dataset_id)




@router.get("/counterparties")
def list_counterparties(
    tenant_id: uuid.UUID | None = None,
    search: str | None = None,
    limit: int | None = 50,
    offset: int | None = 0,
    db: Session = Depends(get_db),
):
    from src.api.pagination import clamp_limit, page_response, paginate_query
    from src.models.counterparty import Counterparty, CounterpartySource
    from src.services.counterparty_profile import counterparty_signatory_name
    q = db.query(Counterparty)
    if tenant_id:
        q = q.filter(Counterparty.tenant_id == tenant_id)
    if search:
        like = f"%{search}%"
        q = q.filter(
            (Counterparty.legal_name.ilike(like))
            | (Counterparty.short_name.ilike(like))
            | (Counterparty.bin.ilike(like))
        )
    q = q.order_by(Counterparty.legal_name)
    lim = clamp_limit(limit)
    off = max(offset or 0, 0)
    rows, total = paginate_query(q, lim, off)
    result = []
    for cp in rows:
        source_count = db.query(CounterpartySource).filter(CounterpartySource.counterparty_id == cp.id).count()
        signatory_name = counterparty_signatory_name(cp.fields_json)
        result.append({
            "id": str(cp.id),
            "tenant_id": str(cp.tenant_id),
            "legal_name": cp.legal_name,
            "bin": cp.bin,
            "country": cp.country,
            "contact_email": cp.contact_email,
            "bank_account": cp.bank_account,
            "signatory_name": signatory_name,
            "source_count": source_count,
            "updated_at": str(cp.updated_at) if cp.updated_at else None,
        })
    return page_response(result, total, lim, off)




@router.post("/counterparties", response_model=CounterpartyResponse)
def create_counterparty(
    tenant_id: uuid.UUID,
    data: CounterpartyCreate,
    db: Session = Depends(get_db),
):
    from src.agents.counterparty_loader import upsert_counterparty
    from src.agents.counterparty_mapper import _nested
    from src.models.counterparty import Counterparty
    from src.models.orm import AuditEvent, Tenant

    tenant = db.query(Tenant).filter(Tenant.id == tenant_id).first()
    if not tenant:
        raise HTTPException(404, "Tenant not found")

    if data.bin:
        existing = db.query(Counterparty).filter(
            Counterparty.tenant_id == tenant_id,
            Counterparty.bin == data.bin,
        ).first()
        if existing:
            raise HTTPException(409, f"Counterparty with BIN {data.bin} already exists")

    flat = data.model_dump(exclude_none=True)
    if data.signatory_name:
        flat["signatory_name"] = data.signatory_name
    profile = _nested(flat)
    cp_id = upsert_counterparty(
        db,
        tenant_id,
        profile,
        {"source_category": "manual"},
    )
    db.add(AuditEvent(
        entity_type="counterparty",
        entity_id=cp_id,
        action="create",
        actor="user",
        diff_json={"legal_name": data.legal_name, "bin": data.bin},
    ))
    db.commit()
    cp = db.query(Counterparty).filter(Counterparty.id == cp_id).first()
    return cp


@router.put("/counterparties/{counterparty_id}", response_model=CounterpartyResponse)
def update_counterparty(
    counterparty_id: uuid.UUID,
    data: CounterpartyCreate,
    db: Session = Depends(get_db),
):
    from src.agents.counterparty_loader import update_counterparty_manual
    from src.agents.counterparty_mapper import _nested
    from src.models.counterparty import Counterparty
    from src.models.orm import AuditEvent

    cp = db.query(Counterparty).filter(Counterparty.id == counterparty_id).first()
    if not cp:
        raise HTTPException(404, "Counterparty not found")

    if data.bin:
        clash = db.query(Counterparty).filter(
            Counterparty.tenant_id == cp.tenant_id,
            Counterparty.bin == data.bin,
            Counterparty.id != counterparty_id,
        ).first()
        if clash:
            raise HTTPException(409, f"Counterparty with BIN {data.bin} already exists")

    flat = data.model_dump(exclude_none=True)
    if data.signatory_name:
        flat["signatory_name"] = data.signatory_name
    profile = _nested(flat)
    try:
        updated = update_counterparty_manual(db, counterparty_id, profile)
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc

    db.add(AuditEvent(
        entity_type="counterparty",
        entity_id=updated.id,
        action="edit",
        actor="user",
        diff_json={"legal_name": data.legal_name, "bin": data.bin},
    ))
    db.commit()
    db.refresh(updated)
    return updated


@router.delete("/counterparties/{counterparty_id}")
def remove_counterparty(counterparty_id: uuid.UUID, db: Session = Depends(get_db)):
    from src.services.entity_lifecycle import delete_counterparty
    return delete_counterparty(db, counterparty_id)


@router.post("/counterparties/backfill")
def backfill_counterparties(db: Session = Depends(get_db)):
    from scripts.backfill_counterparties import backfill
    stats = backfill(db)
    return {"status": "ok", **stats}


@router.get("/counterparties/{counterparty_id}")
def get_counterparty(counterparty_id: uuid.UUID, db: Session = Depends(get_db)):
    from src.models.counterparty import Counterparty, CounterpartySource
    from src.models.legal_trade import LegalContractParty, LegalTradeContract
    from src.services.counterparty_profile import counterparty_signatory_name
    cp = db.query(Counterparty).filter(Counterparty.id == counterparty_id).first()
    if not cp:
        raise HTTPException(404, "Counterparty not found")
    sources = db.query(CounterpartySource).filter(CounterpartySource.counterparty_id == cp.id).order_by(
        CounterpartySource.observed_at.desc()
    ).all()
    party_links = db.query(LegalContractParty).filter(LegalContractParty.counterparty_id == cp.id).all()
    contracts = []
    for link in party_links:
        contract = db.query(LegalTradeContract).filter(LegalTradeContract.id == link.contract_id).first()
        if contract:
            contracts.append({
                "contract_id": str(contract.id),
                "contract_number": contract.contract_number,
                "role": link.role,
            })
    return {
        "id": str(cp.id),
        "tenant_id": str(cp.tenant_id),
        "legal_name": cp.legal_name,
        "short_name": cp.short_name,
        "entity_type": cp.entity_type,
        "bin": cp.bin,
        "iin": cp.iin,
        "country": cp.country,
        "contact_email": cp.contact_email,
        "contact_phone": cp.contact_phone,
        "legal_address": cp.legal_address,
        "bank_account": cp.bank_account,
        "bank_name": cp.bank_name,
        "swift": cp.swift,
        "vendor_number": cp.vendor_number,
        "signatory_name": counterparty_signatory_name(cp.fields_json),
        "fields_json": cp.fields_json,
        "sources": [
            {
                "id": str(s.id),
                "document_id": str(s.document_id) if s.document_id else None,
                "extraction_id": str(s.extraction_id) if s.extraction_id else None,
                "source_category": s.source_category,
                "source_role": s.source_role,
                "observed_at": str(s.observed_at),
            }
            for s in sources
        ],
        "linked_contracts": contracts,
    }

@router.get("/audit/events")
def list_audit_events(
    entity_type: str | None = None,
    entity_id: uuid.UUID | None = None,
    action: str | None = None,
    limit: int | None = 50,
    offset: int | None = 0,
    db: Session = Depends(get_db),
):
    from src.api.pagination import clamp_limit, page_response, paginate_query
    from src.models.orm import AuditEvent
    q = db.query(AuditEvent)
    if entity_type:
        q = q.filter(AuditEvent.entity_type == entity_type)
    if entity_id is not None:
        q = q.filter(AuditEvent.entity_id == entity_id)
    if action:
        q = q.filter(AuditEvent.action == action)
    q = q.order_by(AuditEvent.created_at.desc())
    lim = clamp_limit(limit)
    off = max(offset or 0, 0)
    rows, total = paginate_query(q, lim, off)
    items = [
        {
            "id": str(e.id),
            "entity_type": e.entity_type,
            "entity_id": str(e.entity_id),
            "actor": e.actor,
            "action": e.action,
            "diff_json": e.diff_json,
            "created_at": str(e.created_at),
        }
        for e in rows
    ]
    return page_response(items, total, lim, off)






@router.get("/legal/constructors")
def list_legal_constructors():
    from src.services.contract_constructors import list_constructors
    return {"items": list_constructors()}


@router.get("/legal/constructors/{constructor_id}")
def get_legal_constructor(constructor_id: str):
    from src.services.contract_constructors import get_constructor
    spec = get_constructor(constructor_id)
    if not spec:
        raise HTTPException(404, "Constructor not found")
    return spec


@router.post("/legal/constructors/{constructor_id}/preview")
def preview_legal_constructor(constructor_id: str, body: dict, db: Session = Depends(get_db)):
    from fastapi.responses import Response
    from src.services.contract_constructors import (
        answers_to_document_fields,
        get_constructor,
        validate_answers,
    )
    from src.services.docx_render import build_preview_docx_bytes

    spec = get_constructor(constructor_id)
    if not spec:
        raise HTTPException(404, "Constructor not found")
    raw_answers = body.get("answers") or {}
    parties_fields = body.get("parties_fields") or {}
    errors = validate_answers(spec, raw_answers)
    if errors:
        raise HTTPException(400, "; ".join(errors))
    fields = answers_to_document_fields(spec, raw_answers, parties_fields)
    tenant_id = body.get("tenant_id")
    template_id = body.get("template_id") or spec.get("template_id")
    doc_type = str(spec.get("doc_type") or "")
    try:
        file_bytes, filename = build_preview_docx_bytes(
            db,
            doc_type=doc_type,
            fields=fields,
            tenant_id=tenant_id,
            template_id=template_id,
        )
    except Exception as exc:
        raise HTTPException(500, f"Could not render constructor preview: {exc}") from exc
    safe = (filename or "preview.docx").replace('"', '')
    return Response(
        content=file_bytes,
        media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        headers=content_disposition_header(safe),
    )


@router.post("/legal/constructors/{constructor_id}/create", response_model=DocumentUploadResponse)
def create_from_legal_constructor(constructor_id: str, body: dict, db: Session = Depends(get_db)):
    from src.agents.orchestrator import Orchestrator
    from src.services.contract_constructors import (
        answers_to_document_fields,
        get_constructor,
        validate_answers,
    )

    spec = get_constructor(constructor_id)
    if not spec:
        raise HTTPException(404, "Constructor not found")
    tenant_raw = body.get("tenant_id")
    if not tenant_raw:
        raise HTTPException(400, "tenant_id is required")
    try:
        tenant_id = uuid.UUID(str(tenant_raw))
    except ValueError as exc:
        raise HTTPException(400, "Invalid tenant_id") from exc
    tenant = db.query(Tenant).filter(Tenant.id == tenant_id).first()
    if not tenant:
        raise HTTPException(404, "Tenant not found")
    raw_answers = body.get("answers") or {}
    parties_fields = body.get("parties_fields") or {}
    errors = validate_answers(spec, raw_answers)
    if errors:
        raise HTTPException(400, "; ".join(errors))
    fields = answers_to_document_fields(spec, raw_answers, parties_fields)
    doc_type = str(spec.get("doc_type") or "")
    template_id = body.get("template_id") or spec.get("template_id")
    try:
        orchestrator = Orchestrator(db)
        doc = orchestrator.process_generated(
            tenant_id,
            doc_type,
            fields,
            filename=body.get("filename"),
            output_format=body.get("output_format") or "docx",
            template_id=template_id,
            uploaded_by=body.get("uploaded_by"),
            save_as_draft=bool(body.get("save_as_draft")),
            created_by_user_id=body.get("created_by_user_id"),
        )
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    return DocumentUploadResponse(
        id=doc.id,
        filename=doc.filename,
        status=doc.status,
        message="Document created from constructor",
    )


@router.get("/legal/templates")
def list_legal_templates(tenant_id: uuid.UUID | None = None, db: Session = Depends(get_db)):
    from src.services.legal_templates import list_templates
    return {"items": list_templates(db, tenant_id)}


@router.get("/legal/templates/{template_id}")
def get_legal_template(template_id: str, tenant_id: uuid.UUID | None = None, db: Session = Depends(get_db)):
    from src.services.legal_templates import get_template
    tpl = get_template(db, template_id, tenant_id)
    if not tpl:
        raise HTTPException(404, "Template not found")
    return tpl


@router.post("/legal/templates")
def create_legal_template(
    data: LegalTemplateCreate,
    db: Session = Depends(get_db),
    scope_user_id: uuid.UUID | None = None,
    scope_role: str | None = None,
):
    _legal_template_write_guard(db, data.tenant_id, scope_user_id, scope_role)
    from src.services.legal_templates import create_template
    tenant = db.query(Tenant).filter(Tenant.id == data.tenant_id).first()
    if not tenant:
        raise HTTPException(404, "Tenant not found")
    try:
        tpl = create_template(
            db,
            data.tenant_id,
            title=data.title,
            doc_type=data.doc_type,
            body_template=data.body_template,
            description=data.description,
            dataset_id=data.dataset_id,
            template_format=data.template_format,
        )
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    db.commit()
    return tpl


@router.put("/legal/templates/{template_id}")
def update_legal_template(
    template_id: uuid.UUID,
    data: LegalTemplateUpdate,
    tenant_id: uuid.UUID,
    db: Session = Depends(get_db),
    scope_user_id: uuid.UUID | None = None,
    scope_role: str | None = None,
):
    _legal_template_write_guard(db, tenant_id, scope_user_id, scope_role)
    from src.services.legal_templates import update_template
    try:
        tpl = update_template(
            db,
            template_id,
            tenant_id,
            title=data.title,
            doc_type=data.doc_type,
            body_template=data.body_template,
            description=data.description,
            dataset_id=data.dataset_id,
        )
    except ValueError as exc:
        raise HTTPException(404, str(exc)) from exc
    db.commit()
    return tpl


@router.delete("/legal/templates/{template_id}")
def delete_legal_template(
    template_id: uuid.UUID,
    tenant_id: uuid.UUID,
    db: Session = Depends(get_db),
    scope_user_id: uuid.UUID | None = None,
    scope_role: str | None = None,
):
    _legal_template_write_guard(db, tenant_id, scope_user_id, scope_role)
    from src.services.legal_templates import delete_template
    try:
        delete_template(db, template_id, tenant_id)
    except ValueError as exc:
        raise HTTPException(404, str(exc)) from exc
    db.commit()
    return {"ok": True}



@router.post("/legal/templates/docx")
async def create_legal_template_docx(
    tenant_id: uuid.UUID = Form(...),
    title: str = Form(...),
    doc_type: str = Form(...),
    file: UploadFile = File(...),
    description: str | None = Form(None),
    db: Session = Depends(get_db),
    scope_user_id: uuid.UUID | None = None,
    scope_role: str | None = None,
):
    _legal_template_write_guard(db, tenant_id, scope_user_id, scope_role)
    from src.services.legal_templates import create_template_with_docx

    tenant = db.query(Tenant).filter(Tenant.id == tenant_id).first()
    if not tenant:
        raise HTTPException(404, "Tenant not found")
    file_data = await file.read()
    filename = file.filename or "template.docx"
    try:
        tpl = create_template_with_docx(
            db,
            tenant_id,
            title=title,
            doc_type=doc_type,
            file_data=file_data,
            filename=filename,
            description=description,
        )
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    db.commit()
    return tpl


@router.post("/legal/templates/docx/blank")
def create_blank_legal_template_docx(
    tenant_id: uuid.UUID = Form(...),
    title: str = Form(...),
    doc_type: str = Form(...),
    description: str | None = Form(None),
    starter: bool = Form(True),
    db: Session = Depends(get_db),
    scope_user_id: uuid.UUID | None = None,
    scope_role: str | None = None,
):
    _legal_template_write_guard(db, tenant_id, scope_user_id, scope_role)
    from src.services.legal_templates import create_template_with_docx, make_starter_docx

    tenant = db.query(Tenant).filter(Tenant.id == tenant_id).first()
    if not tenant:
        raise HTTPException(404, "Tenant not found")
    if starter:
        file_data = make_starter_docx(doc_type)
    else:
        from docx import Document
        import io

        buffer = io.BytesIO()
        Document().save(buffer)
        file_data = buffer.getvalue()
    filename = f"{doc_type.replace('_', '-')}-template.docx"
    try:
        tpl = create_template_with_docx(
            db,
            tenant_id,
            title=title,
            doc_type=doc_type,
            file_data=file_data,
            filename=filename,
            description=description,
        )
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    db.commit()
    return tpl


@router.get("/legal/templates/{template_id}/docx-analysis")
def legal_template_docx_analysis(
    template_id: str,
    tenant_id: uuid.UUID,
    db: Session = Depends(get_db),
):
    from src.services.legal_templates import (
        docx_template_compliance,
        extract_docx_placeholder_keys,
        get_template,
        get_template_docx_bytes,
        resolve_template_dataset_id,
    )

    tpl = get_template(db, template_id, tenant_id)
    if not tpl or tpl.get("template_format") != "docx":
        raise HTTPException(404, "Word template not found")
    data = get_template_docx_bytes(db, template_id, tenant_id)
    if not data:
        raise HTTPException(404, "Template file not found")
    keys = extract_docx_placeholder_keys(data)
    body_text = tpl.get("body_template") or ""
    dataset_id = resolve_template_dataset_id(tpl)
    compliance = docx_template_compliance(
        body_text=body_text,
        placeholder_keys=keys,
        dataset_id=dataset_id,
    )
    return {
        "placeholders": keys,
        "compliance": compliance,
        "updated_at": tpl.get("updated_at"),
    }


@router.get("/legal/templates/{template_id}/placeholders/scan")
def scan_template_placeholders_endpoint(
    template_id: str,
    tenant_id: uuid.UUID,
    use_llm: bool = True,
    db: Session = Depends(get_db),
):
    from src.agents.placeholder_agent import scan_template_placeholders
    from src.services.legal_templates import get_template, get_template_docx_bytes

    from src.services.legal_templates import get_template, get_template_docx_bytes, resolve_template_dataset_id

    tpl = get_template(db, template_id, tenant_id)
    if not tpl or tpl.get("template_format") != "docx":
        raise HTTPException(404, "Word template not found")
    data = get_template_docx_bytes(db, template_id, tenant_id)
    if not data:
        raise HTTPException(404, "Template file not found")
    return scan_template_placeholders(
        data,
        dataset_id=resolve_template_dataset_id(tpl),
        use_llm=use_llm,
    )


@router.post("/legal/templates/{template_id}/placeholders/apply")
def apply_template_placeholders(
    template_id: str,
    tenant_id: uuid.UUID,
    body: dict | None = None,
    db: Session = Depends(get_db),
    scope_user_id: uuid.UUID | None = None,
    scope_role: str | None = None,
):
    _legal_template_write_guard(db, tenant_id, scope_user_id, scope_role)
    from src.agents.placeholder_agent import run_placeholder_agent
    from src.services.legal_templates import get_template, get_template_docx_bytes, resolve_template_dataset_id, upload_template_docx

    tpl = get_template(db, template_id, tenant_id)
    if not tpl or tpl.get("template_format") != "docx":
        raise HTTPException(404, "Word template not found")
    if tpl.get("is_builtin"):
        raise HTTPException(400, "Built-in templates cannot be modified")

    data = get_template_docx_bytes(db, template_id, tenant_id)
    if not data:
        raise HTTPException(404, "Template file not found")

    payload = body or {}
    mode = payload.get("mode", "paths")
    paths = payload.get("paths")
    if isinstance(paths, str):
        paths = [paths]
    replacements = payload.get("replacements")
    texts = payload.get("texts")
    if isinstance(texts, str):
        texts = [texts]
    highlight_existing = bool(payload.get("highlight_existing", True))
    replace_blanks = bool(payload.get("replace_blanks", False))
    allow_cloud = bool(payload.get("allow_cloud", False))
    use_llm = bool(payload.get("use_llm", True))

    try:
        tid = uuid.UUID(template_id)
    except ValueError as exc:
        raise HTTPException(404, "Template not found") from exc

    updated, report = run_placeholder_agent(
        data,
        dataset_id=resolve_template_dataset_id(tpl),
        mode=mode,
        paths=paths,
        replacements=replacements,
        texts=texts,
        highlight_existing=highlight_existing,
        replace_blanks=replace_blanks,
        allow_cloud=allow_cloud,
        use_llm=use_llm,
    )

    if mode == "scan":
        return {"template": tpl, "report": report, "changed": False}

    if (
        not report.get("inserted")
        and not report.get("highlighted")
        and not report.get("highlighted_texts")
    ):
        return {"template": tpl, "report": report, "changed": False}

    tpl = upload_template_docx(
        db,
        tid,
        tenant_id,
        updated,
        tpl.get("docx_filename") or "template.docx",
    )
    db.commit()
    return {"template": tpl, "report": report, "changed": True}


@router.post("/legal/templates/{template_id}/docx")
async def upload_legal_template_docx(
    template_id: uuid.UUID,
    tenant_id: uuid.UUID = Form(...),
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    scope_user_id: uuid.UUID | None = None,
    scope_role: str | None = None,
):
    _legal_template_write_guard(db, tenant_id, scope_user_id, scope_role)
    from src.services.legal_templates import upload_template_docx

    file_data = await file.read()
    filename = file.filename or "template.docx"
    try:
        tpl = upload_template_docx(db, template_id, tenant_id, file_data, filename)
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    db.commit()
    return tpl


@router.get("/legal/templates/{template_id}/docx")
def download_legal_template_docx(
    template_id: str,
    tenant_id: uuid.UUID | None = None,
    db: Session = Depends(get_db),
):
    from fastapi.responses import Response
    from src.services.legal_templates import get_template, get_template_docx_bytes

    tpl = get_template(db, template_id, tenant_id)
    if not tpl or tpl.get("template_format") != "docx":
        raise HTTPException(404, "Word template not found")
    data = get_template_docx_bytes(db, template_id, tenant_id)
    if not data:
        raise HTTPException(404, "Word template file missing")
    filename = tpl.get("docx_filename") or "template.docx"
    return Response(
        content=data,
        media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        headers={
            **content_disposition_header(filename),
            "Cache-Control": "no-store, no-cache, must-revalidate",
            "Pragma": "no-cache",
        },
    )



@router.get("/data/legal/contracts/pipeline")
def list_contract_pipeline_endpoint(
    tenant_id: uuid.UUID | None = None,
    search: str | None = None,
    scope_user_id: uuid.UUID | None = None,
    scope_role: str | None = None,
    limit: int | None = 50,
    offset: int | None = 0,
    db: Session = Depends(get_db),
):
    from src.api.pagination import clamp_limit, page_response
    from src.services.contract_pipeline import list_contract_pipeline
    from src.services.document_scope import build_document_scope

    scope = build_document_scope(db, scope_user_id, scope_role)
    lim = clamp_limit(limit)
    off = max(offset or 0, 0)
    items, total = list_contract_pipeline(db, tenant_id, search, lim, off, scope=scope)
    return page_response(items, total, lim, off)


@router.get("/data/legal/contracts/expiring")
def list_expiring_contracts(days: int = 30, limit: int = 50, db: Session = Depends(get_db)):
    from src.services.contract_lifecycle import list_expiring_contracts
    return {"items": list_expiring_contracts(db, days, limit)}


@router.get("/approvals/pending")
def list_pending_approvals(
    tenant_id: uuid.UUID | None = None,
    role: str | None = None,
    db: Session = Depends(get_db),
):
    from src.services.approval_engine import get_pending_tasks
    return {"items": get_pending_tasks(db, tenant_id, role=role)}


@router.post("/approvals/tasks/{task_id}")
def complete_approval_task(
    task_id: uuid.UUID,
    body: dict,
    db: Session = Depends(get_db),
):
    from src.services.approval_engine import complete_task
    try:
        result = complete_task(
            db,
            task_id,
            body.get("actor", "reviewer"),
            body.get("action", "approved"),
            body.get("comment"),
        )
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    db.commit()
    return result


@router.get("/documents/{document_id}/approval-sheet")
def get_approval_sheet(document_id: uuid.UUID, db: Session = Depends(get_db)):
    from src.services.approval_engine import approval_sheet
    return {"entries": approval_sheet(db, document_id)}


@router.post("/documents/{document_id}/legal-risk-check")
def legal_risk_check(document_id: uuid.UUID, db: Session = Depends(get_db)):
    from src.services.legal_risk_check import run_legal_risk_check
    extraction = (
        db.query(Extraction)
        .filter(Extraction.document_id == document_id)
        .order_by(Extraction.created_at.desc())
        .first()
    )
    if not extraction:
        raise HTTPException(404, "Extraction not found")
    report = run_legal_risk_check(db, document_id, extraction.fields_json or {}, extraction.ocr_text)
    db.commit()
    return report


@router.post("/documents/{document_id}/convert-pdf")
def convert_document_pdf(document_id: uuid.UUID, db: Session = Depends(get_db)):
    from src.agents.orchestrator import Orchestrator
    from src.services.docx_preview import is_docx_file
    from src.services.document_files import read_document_bytes

    doc = db.query(Document).filter(Document.id == document_id).first()
    if not doc:
        raise HTTPException(404, "Document not found")
    if not is_docx_file(doc.mime_type, doc.filename):
        raise HTTPException(400, "Only Word documents can be converted to final PDF")
    orchestrator = Orchestrator(db)
    if not orchestrator.generate_final_pdf(doc):
        raise HTTPException(503, "PDF conversion unavailable (install LibreOffice)")
    db.commit()
    db.refresh(doc)
    return {
        "filename": doc.final_pdf_filename,
        "mime_type": "application/pdf",
        "has_final_pdf": True,
    }


@router.get("/legal/templates/{template_id}/docx-preview")
def preview_legal_template_docx(
    template_id: str,
    tenant_id: uuid.UUID | None = None,
    db: Session = Depends(get_db),
):
    from src.services.docx_preview import docx_to_html
    from src.services.legal_templates import get_template, get_template_docx_bytes

    tpl = get_template(db, template_id, tenant_id)
    if not tpl:
        raise HTTPException(404, "Template not found")
    if tpl.get("template_format") != "docx":
        raise HTTPException(400, "Template is not a Word file")
    data = get_template_docx_bytes(db, template_id, tenant_id)
    if not data:
        raise HTTPException(404, "Word template file missing")
    try:
        html_body = docx_to_html(data)
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    return {
        "html": html_body,
        "filename": tpl.get("docx_filename") or "template.docx",
        "format": "docx",
    }


@router.get("/legal/templates/{template_id}/word-preview.pdf")
def preview_legal_template_word_pdf(
    template_id: str,
    tenant_id: uuid.UUID | None = None,
    db: Session = Depends(get_db),
):
    from fastapi.responses import Response
    from src.services.docx_preview import docx_to_pdf_preview
    from src.services.legal_templates import get_template, get_template_docx_bytes

    tpl = get_template(db, template_id, tenant_id)
    if not tpl:
        raise HTTPException(404, "Template not found")
    if tpl.get("template_format") != "docx":
        raise HTTPException(400, "Template is not a Word file")
    data = get_template_docx_bytes(db, template_id, tenant_id)
    if not data:
        raise HTTPException(404, "Word template file missing")

    pdf_bytes = docx_to_pdf_preview(data)
    if not pdf_bytes:
        raise HTTPException(503, "PDF preview requires LibreOffice (soffice)")
    filename = (tpl.get("docx_filename") or "template.docx").replace(".docx", ".pdf").replace('"', "")
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers=content_disposition_header(filename),
    )




@router.post("/documents/onlyoffice-draft")
def create_onlyoffice_draft(body: dict, db: Session = Depends(get_db)):
    """Render filled contract DOCX and store a short-lived draft for OnlyOffice preview."""
    from src.services.docx_render import build_preview_docx_bytes
    from src.services.onlyoffice import onlyoffice_available
    from src.services.onlyoffice_drafts import content_key_for_bytes, store_draft

    if not onlyoffice_available():
        raise HTTPException(503, "OnlyOffice Document Server is not configured")

    document_id = body.get("document_id")
    fields_json = body.get("fields_json") or {}

    if document_id:
        from src.models.orm import Document, Extraction
        from src.services.legal_templates import resolve_template_id_for_doc_type

        try:
            did = uuid.UUID(str(document_id))
        except ValueError as exc:
            raise HTTPException(400, "Invalid document_id") from exc
        doc = db.query(Document).filter(Document.id == did).first()
        if not doc:
            raise HTTPException(404, "Document not found")
        extraction = (
            db.query(Extraction)
            .filter(Extraction.document_id == did)
            .order_by(Extraction.created_at.desc())
            .first()
        )
        merged_fields = dict(extraction.fields_json if extraction else {})
        merged_fields.update(fields_json)
        doc_type = str(body.get("doc_type") or merged_fields.get("doc_type") or "")
        if not doc_type:
            admin = merged_fields.get("admin")
            if isinstance(admin, dict):
                doc_type = str(admin.get("document_type") or "")
        if not doc_type:
            raise HTTPException(400, "doc_type is required")
        tenant_id = doc.tenant_id
        template_id = body.get("template_id") or merged_fields.get("_template_id")
        template_id = resolve_template_id_for_doc_type(
            db,
            tenant_id,
            doc_type,
            str(template_id) if template_id else None,
        )
        if not template_id:
            raise HTTPException(404, "Word template not found for document type")
        fields_json = merged_fields
    else:
        doc_type = body.get("doc_type")
        template_id = body.get("template_id")
        tenant_raw = body.get("tenant_id")
        if not doc_type or not template_id or not tenant_raw:
            raise HTTPException(400, "doc_type, template_id and tenant_id are required (or document_id)")
        try:
            tenant_id = uuid.UUID(str(tenant_raw))
        except ValueError as exc:
            raise HTTPException(400, "Invalid tenant_id") from exc

    try:
        file_bytes, filename = build_preview_docx_bytes(
            db,
            doc_type=doc_type,
            fields=fields_json,
            tenant_id=tenant_id,
            template_id=str(template_id) if template_id else None,
        )
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    except Exception as exc:
        raise HTTPException(500, f"Could not render contract preview: {exc}") from exc

    content_key = content_key_for_bytes(file_bytes)
    draft_id = store_draft(data=file_bytes, filename=filename, content_key=content_key)
    return {"draftId": draft_id, "contentKey": content_key, "filename": filename}


@router.get("/documents/onlyoffice-draft/{draft_id}/docx")
def get_onlyoffice_draft_docx(draft_id: str):
    from fastapi.responses import Response

    from src.services.docx_preview import DOCX_MIME
    from src.services.onlyoffice_drafts import get_draft

    entry = get_draft(draft_id)
    if not entry:
        raise HTTPException(404, "Draft not found or expired")
    return Response(
        content=entry.data,
        media_type=DOCX_MIME,
        headers=content_disposition_header("contract-draft.docx"),
    )


@router.get("/documents/onlyoffice-draft/{draft_id}/onlyoffice-config")
def onlyoffice_draft_config(draft_id: str, user_name: str = "Юрист", user_id: str | None = None):
    from src.services.onlyoffice import build_draft_editor_config, content_document_key, onlyoffice_available
    from src.services.onlyoffice_drafts import get_draft, set_draft_session_key

    if not onlyoffice_available():
        raise HTTPException(503, "OnlyOffice Document Server is not configured")
    entry = get_draft(draft_id)
    if not entry:
        raise HTTPException(404, "Draft not found or expired")
    session_key = content_document_key(entry.data, draft_id)
    set_draft_session_key(draft_id, session_key)
    return build_draft_editor_config(
        draft_id=draft_id,
        filename=entry.filename,
        content_key=session_key,
        user_id=user_id or draft_id,
        user_name=user_name,
        mode="edit",
    )


@router.post("/documents/onlyoffice-draft/{draft_id}/onlyoffice-callback")
async def onlyoffice_draft_callback(draft_id: str, request: Request):
    from src.services.onlyoffice import download_edited_document, should_save_callback
    from src.services.onlyoffice_drafts import update_draft

    try:
        body = await request.json()
    except Exception:
        return {"error": 1}
    status = body.get("status")
    if not should_save_callback(status):
        return {"error": 0}
    download_url = body.get("url")
    if not download_url:
        return {"error": 1}
    try:
        file_data = await download_edited_document(download_url)
        update_draft(
            draft_id,
            data=file_data,
            filename=body.get("filename"),
            callback_key=body.get("key"),
        )
    except Exception:
        logging.getLogger(__name__).exception("OnlyOffice draft callback failed for %s", draft_id)
        return {"error": 1}
    return {"error": 0}






@router.post("/documents/{document_id}/sync-fields-from-word", response_model=SaveDocumentDraftResponse)
def sync_fields_from_word(
    document_id: uuid.UUID,
    db: Session = Depends(get_db),
):
    from src.agents.orchestrator import Orchestrator
    from src.models.schemas import SaveDocumentDraftResponse

    orchestrator = Orchestrator(db)
    try:
        result = orchestrator.sync_fields_from_word_document(document_id)
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    return SaveDocumentDraftResponse.model_validate(result)

@router.post("/documents/{document_id}/refresh-docx")
def refresh_document_docx_from_fields(
    document_id: uuid.UUID,
    body: dict | None = None,
    db: Session = Depends(get_db),
):
    from src.agents.orchestrator import Orchestrator
    from src.models.orm import Document
    from src.services.docx_preview import is_docx_file

    doc = db.query(Document).filter(Document.id == document_id).first()
    if not doc:
        raise HTTPException(404, "Document not found")
    if not is_docx_file(doc.mime_type, doc.filename):
        raise HTTPException(400, "Document is not a Word file")

    orchestrator = Orchestrator(db)
    try:
        content_key = orchestrator.refresh_document_docx_from_fields(
            document_id,
            (body or {}).get("fields_json"),
        )
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    db.refresh(doc)
    from src.services.document_files import read_document_bytes
    from src.services.onlyoffice_document_sessions import reset_session_key

    try:
        refreshed_bytes, _ = read_document_bytes(doc)
        content_key = reset_session_key(str(document_id), refreshed_bytes)
    except FileNotFoundError:
        pass
    return {"contentKey": content_key, "checksum": doc.checksum, "filename": doc.filename}


@router.get("/documents/{document_id}/onlyoffice-config")
def document_onlyoffice_config(
    document_id: uuid.UUID,
    user_name: str = "Юрист",
    user_id: str | None = None,
    mode: str | None = None,
    db: Session = Depends(get_db),
):
    from src.models.orm import Document
    from src.services.docx_preview import is_docx_file
    from src.services.onlyoffice import build_document_editor_config, onlyoffice_available

    if not onlyoffice_available():
        raise HTTPException(503, "OnlyOffice Document Server is not configured")
    doc = db.query(Document).filter(Document.id == document_id).first()
    if not doc:
        raise HTTPException(404, "Document not found")
    if not is_docx_file(doc.mime_type, doc.filename):
        raise HTTPException(400, "Document is not a Word file")
    from src.models.enums import DocumentStatus

    finalized = {DocumentStatus.APPROVED, DocumentStatus.LOADED}
    if doc.status == DocumentStatus.REJECTED:
        raise HTTPException(400, "Document cannot be opened in OnlyOffice")
    editor_mode = "view" if doc.status in finalized else "edit"
    if mode in {"view", "edit"}:
        editor_mode = mode
    if editor_mode == "edit" and doc.status in finalized:
        raise HTTPException(400, "Document cannot be edited in OnlyOffice")
    from src.services.document_files import read_document_bytes
    from src.services.onlyoffice_document_sessions import get_or_create_session_key

    try:
        file_bytes, _ = read_document_bytes(doc)
    except FileNotFoundError:
        file_bytes = b""
    markup_review = editor_mode == "view" and doc.status not in finalized
    if doc.status not in finalized:
        content_key = get_or_create_session_key(str(document_id), file_bytes)
        effective_mode = "edit" if editor_mode == "edit" else "view"
    else:
        content_key = (doc.checksum or str(document_id))[:32]
        effective_mode = editor_mode
    return build_document_editor_config(
        document_id=str(document_id),
        filename=doc.filename or "document.docx",
        content_key=content_key,
        user_id=user_id or str(document_id),
        user_name=user_name,
        mode=effective_mode,
        review_only=markup_review,
    )


@router.post("/documents/{document_id}/onlyoffice-callback")
async def document_onlyoffice_callback(
    document_id: uuid.UUID,
    request: Request,
    db: Session = Depends(get_db),
):
    from src.agents.orchestrator import Orchestrator
    from src.services.onlyoffice import download_edited_document, should_save_callback

    try:
        body = await request.json()
    except Exception:
        return {"error": 1}
    status = body.get("status")
    if not should_save_callback(status):
        return {"error": 0}
    download_url = body.get("url")
    if not download_url:
        return {"error": 1}
    from src.services.onlyoffice_document_sessions import get_session_key, is_valid_callback_key

    callback_key = body.get("key")
    if not is_valid_callback_key(str(document_id), callback_key):
        logging.getLogger(__name__).info(
            "Ignoring stale OnlyOffice callback for document %s (session %s, callback %s)",
            document_id,
            get_session_key(str(document_id)),
            callback_key,
        )
        return {"error": 0}
    try:
        file_data = await download_edited_document(download_url)
        orchestrator = Orchestrator(db)
        orchestrator.apply_onlyoffice_document_file(document_id, file_data, body.get("filename"))
        from src.models.orm import Document
        from src.services.docx_preview import is_docx_file
        doc = db.query(Document).filter(Document.id == document_id).first()
        if doc and doc.category == "legal" and is_docx_file(doc.mime_type, doc.filename):
            try:
                orchestrator.sync_fields_from_word_document(document_id)
            except Exception:
                logging.getLogger(__name__).exception(
                    "Word→fields sync failed for %s", document_id,
                )
    except Exception:
        logging.getLogger(__name__).exception("OnlyOffice document callback failed for %s", document_id)
        return {"error": 1}
    return {"error": 0}

@router.get("/onlyoffice/status")
def onlyoffice_status():
    from src.services.onlyoffice import onlyoffice_available
    from src.config import settings
    return {
        "enabled": onlyoffice_available(),
        "documentServerUrl": settings.onlyoffice_document_server_url.rstrip("/") if onlyoffice_available() else None,
    }


@router.get("/legal/templates/{template_id}/onlyoffice-config")
def legal_template_onlyoffice_config(
    template_id: str,
    tenant_id: uuid.UUID,
    user_name: str = "Юрист",
    db: Session = Depends(get_db),
    scope_user_id: uuid.UUID | None = None,
    scope_role: str | None = None,
):
    _legal_template_write_guard(db, tenant_id, scope_user_id, scope_role)
    from src.services.legal_templates import (
        get_template,
        get_template_docx_bytes,
        set_template_onlyoffice_session_key,
    )
    from src.services.onlyoffice import build_template_editor_config, content_document_key, onlyoffice_available

    if not onlyoffice_available():
        raise HTTPException(503, "OnlyOffice Document Server is not configured")
    tpl = get_template(db, template_id, tenant_id)
    if not tpl or tpl.get("template_format") != "docx":
        raise HTTPException(404, "Word template not found")
    if tpl.get("is_builtin"):
        raise HTTPException(400, "Built-in templates cannot be edited in OnlyOffice")
    try:
        tid = uuid.UUID(template_id)
    except ValueError as exc:
        raise HTTPException(404, "Template not found") from exc
    docx_bytes = get_template_docx_bytes(db, template_id, tenant_id) or b""
    content_key = content_document_key(docx_bytes, template_id)
    set_template_onlyoffice_session_key(db, tid, tenant_id, content_key)
    db.commit()
    return build_template_editor_config(
        template_id=template_id,
        tenant_id=tenant_id,
        filename=tpl.get("docx_filename") or "template.docx",
        content_key=content_key,
        user_name=user_name,
    )


@router.post("/legal/templates/{template_id}/onlyoffice-callback")
async def legal_template_onlyoffice_callback(
    template_id: str,
    tenant_id: uuid.UUID,
    request: Request,
    db: Session = Depends(get_db),
):
    from src.services.legal_templates import get_template
    from src.services.onlyoffice import (
        apply_callback_file_to_template,
        download_edited_document,
        should_save_callback,
    )

    try:
        tid = uuid.UUID(template_id)
    except ValueError:
        return {"error": 1}

    tpl = get_template(db, template_id, tenant_id)
    if not tpl or tpl.get("template_format") != "docx":
        return {"error": 1}

    body = await request.json()
    status = body.get("status")
    if not should_save_callback(status):
        return {"error": 0}

    download_url = body.get("url")
    if not download_url:
        return {"error": 1}

    try:
        file_data = await download_edited_document(download_url)
        saved = apply_callback_file_to_template(
            db,
            tid,
            tenant_id,
            file_data,
            tpl.get("docx_filename") or "template.docx",
            callback_key=body.get("key"),
        )
        if saved:
            db.commit()
    except Exception:
        db.rollback()
        logging.getLogger(__name__).exception(
            "OnlyOffice template callback failed for %s", template_id,
        )
        return {"error": 1}

    return {"error": 0}

@router.get("/legal/templates/{template_id}/compliance")
def template_compliance(template_id: str, db: Session = Depends(get_db)):
    from src.services.legal_templates import get_template, resolve_template_dataset_id
    from src.services.template_compliance import template_compliance_report
    tpl = get_template(db, template_id)
    if not tpl:
        raise HTTPException(404, "Template not found")
    dataset_id = resolve_template_dataset_id(tpl)
    body = tpl.get("body_template", "")
    return template_compliance_report(body, dataset_id)


@router.post("/contracts/{contract_id}/dispatch")
def dispatch_contract(
    contract_id: uuid.UUID,
    body: dict,
    db: Session = Depends(get_db),
):
    from src.models.legal_trade import LegalTradeContract
    from src.services.contract_dispatch import dispatch_to_counterparty
    c = db.query(LegalTradeContract).filter(LegalTradeContract.id == contract_id).first()
    if not c:
        raise HTTPException(404, "Contract not found")
    from src.models.orm import Extraction
    ext = db.query(Extraction).filter(Extraction.id == c.extraction_id).first()
    if not ext:
        raise HTTPException(404, "Extraction not found")
    result = dispatch_to_counterparty(
        db,
        ext.document_id,
        channel=body.get("channel", "email"),
        recipient=body.get("recipient"),
        contract_id=contract_id,
        notes=body.get("notes"),
    )
    db.commit()
    return result


@router.get("/contracts/{contract_id}/documents")
def list_contract_documents(contract_id: uuid.UUID, db: Session = Depends(get_db)):
    from src.models.contract_workflow import ContractDocumentLink
    links = db.query(ContractDocumentLink).filter(ContractDocumentLink.contract_id == contract_id).all()
    return {
        "items": [
            {
                "id": str(l.id),
                "document_id": str(l.document_id),
                "link_type": l.link_type,
                "title": l.title,
            }
            for l in links
        ]
    }


@router.post("/contracts/{contract_id}/documents")
def link_contract_document(contract_id: uuid.UUID, body: dict, db: Session = Depends(get_db)):
    from src.models.contract_workflow import ContractDocumentLink
    link = ContractDocumentLink(
        contract_id=contract_id,
        document_id=uuid.UUID(body["document_id"]),
        link_type=body.get("link_type", "attachment"),
        title=body.get("title"),
    )
    db.add(link)
    db.commit()
    return {"id": str(link.id)}





@router.delete("/documents/{document_id}")
def delete_document(document_id: uuid.UUID, db: Session = Depends(get_db)):
    from src.services.entity_lifecycle import soft_delete_document
    return soft_delete_document(db, document_id)


@router.post("/documents/{document_id}/sign")
def sign_document_stub(document_id: uuid.UUID, body: dict, db: Session = Depends(get_db)):
    from src.services.signature_provider import get_signature_provider
    doc = db.query(Document).filter(Document.id == document_id).first()
    if not doc:
        raise HTTPException(404, "Document not found")
    provider = get_signature_provider(body.get("provider", "stub"))
    result = provider.sign_document(document_id, body.get("signer", "director"), body.get("comment"))
    return {"ok": result.ok, "provider": result.provider, "signature_id": result.signature_id, "message": result.message}


@router.patch("/data/legal/contracts/{contract_id}")
def patch_legal_contract(contract_id: uuid.UUID, body: dict, db: Session = Depends(get_db)):
    from src.services.entity_lifecycle import patch_contract_metadata
    return patch_contract_metadata(db, contract_id, body)


@router.delete("/data/legal/contracts/{contract_id}")
def delete_legal_contract(
    contract_id: uuid.UUID,
    archive: bool = False,
    db: Session = Depends(get_db),
):
    from src.services.entity_lifecycle import archive_or_delete_contract
    return archive_or_delete_contract(db, contract_id, archive=archive)


@router.get("/data/legal/contracts/dispatched")
def list_dispatched_contracts(limit: int = 50, db: Session = Depends(get_db)):
    from src.models.contract_workflow import ContractDispatchLog
    from src.models.legal_trade import LegalTradeContract
    logs = db.query(ContractDispatchLog).order_by(ContractDispatchLog.dispatched_at.desc()).limit(limit).all()
    items = []
    for log in logs:
        c = db.query(LegalTradeContract).filter(LegalTradeContract.id == log.contract_id).first() if log.contract_id else None
        items.append({
            "dispatch_id": str(log.id),
            "contract_id": str(log.contract_id) if log.contract_id else None,
            "contract_number": c.contract_number if c else None,
            "document_id": str(log.document_id),
            "channel": log.channel,
            "recipient": log.recipient,
            "status": log.status,
            "dispatched_at": str(log.dispatched_at),
        })
    return {"items": items}

@router.get("/health")
def health():
    return {"status": "ok"}


@router.post("/export/aibuh/{document_id}")
async def export_to_aibuh(document_id: uuid.UUID, db: Session = Depends(get_db)):
    from src.agents.aibuh_export import aibuh_exporter

    extraction = (
        db.query(Extraction)
        .filter(Extraction.document_id == document_id, Extraction.is_approved.is_(True))
        .order_by(Extraction.created_at.desc())
        .first()
    )
    if not extraction:
        raise HTTPException(404, "No approved extraction found")
    result = aibuh_exporter.map_to_1c(extraction.category, extraction.fields_json)
    return result


@router.post("/schemas/custom")
def create_custom_schema(
    tenant_id: uuid.UUID,
    schema_name: str,
    fields: list[dict],
    description: str | None = None,
    db: Session = Depends(get_db),
):
    from src.services.schema_registry import register_custom_schema

    entry = register_custom_schema(db, tenant_id, schema_name, fields, description)
    db.commit()
    return {"id": entry.id, "schema_name": entry.schema_name, "schema_json": entry.schema_json}
