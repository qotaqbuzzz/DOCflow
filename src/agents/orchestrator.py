"""Agent orchestrator — drives the document processing state machine."""
import hashlib
import re
import uuid
from datetime import datetime, timezone

from sqlalchemy.orm import Session

from src.config import settings
from src.agents.classifier import classify_document
from src.agents.extractors import get_extractor
from src.agents.loader import load_approved_record
from src.agents.validator import validate_extraction
from src.models.enums import AuditAction, DocumentStatus, JobStatus
from src.models.orm import AuditEvent, Document, Extraction, ExtractionJob, Tenant
from src.models.schemas import ReviewAction
from src.pipeline.normalizer import normalize_document
from src.pipeline.ocr import ocr_pages
from src.services.storage import storage

_MIN_TEXT_FOR_CLASSIFY = 50


def _meaningful_text(text: str) -> str:
    cleaned = re.sub(r"--- PAGE BREAK ---", " ", text or "")
    return re.sub(r"\s+", " ", cleaned).strip()




def _tenant_allow_cloud(tenant) -> bool:
    if settings.allow_cloud_llm and settings.llm_api_key:
        return True
    return bool(tenant and tenant.allow_cloud_llm)

class Orchestrator:
    def __init__(self, db: Session):
        self.db = db

    def stage_upload(
        self,
        tenant_id: uuid.UUID,
        file_data: bytes,
        filename: str,
        mime_type: str,
        expected_category: str | None = None,
        uploaded_by: str | None = None,
        created_by_user_id: uuid.UUID | None = None,
        hint_doc_type: str | None = None,
    ) -> Document:
        """Store raw file and return immediately; call complete_upload to OCR/extract."""
        from src.services.document_scope import stamp_document_creator

        checksum = hashlib.sha256(file_data).hexdigest()
        doc = Document(
            tenant_id=tenant_id, filename=filename, mime_type=mime_type,
            status=DocumentStatus.PROCESSING, raw_uri="", checksum=checksum,
            category=expected_category,
        )
        stamp_document_creator(doc, created_by_name=uploaded_by, created_by_user_id=created_by_user_id)
        self.db.add(doc)
        self.db.flush()

        raw_uri, _ = storage.upload_file(
            file_data, str(tenant_id), filename, mime_type, doc_id=str(doc.id),
        )
        doc.raw_uri = raw_uri
        upload_diff = {"filename": filename}
        if uploaded_by:
            upload_diff["uploaded_by"] = uploaded_by
        if created_by_user_id:
            upload_diff["created_by_user_id"] = str(created_by_user_id)
        if hint_doc_type:
            upload_diff["hint_doc_type"] = hint_doc_type
        self._audit("document", doc.id, AuditAction.UPLOAD, upload_diff, actor=uploaded_by or "system")
        self.db.commit()
        return doc

    def complete_upload(self, document_id: uuid.UUID) -> Document:
        from src.services.document_files import read_document_bytes

        doc = self.db.query(Document).filter(Document.id == document_id).first()
        if not doc:
            raise ValueError("Document not found")

        file_data, mime_type = read_document_bytes(doc)
        normalized = normalize_document(file_data, mime_type or doc.mime_type, doc.filename)
        page_uris = []
        for i, page_data in enumerate(normalized.pages):
            uri = storage.upload_page(page_data, str(doc.tenant_id), str(doc.id), i + 1)
            page_uris.append(uri)

        doc.page_count = normalized.page_count
        doc.page_uris = page_uris
        doc.embedded_text = normalized.embedded_text
        doc.status = DocumentStatus.CLASSIFYING
        self.db.commit()

        preset_category = doc.category
        hint_doc_type = self._upload_hint_doc_type(doc.id)
        self.run_pipeline(doc.id, force_category=preset_category, force_doc_type=hint_doc_type)
        self.db.refresh(doc)
        return doc

    def process_upload(
        self,
        tenant_id: uuid.UUID,
        file_data: bytes,
        filename: str,
        mime_type: str,
        expected_category: str | None = None,
        uploaded_by: str | None = None,
        created_by_user_id: uuid.UUID | None = None,
        hint_doc_type: str | None = None,
    ) -> Document:
        doc = self.stage_upload(
            tenant_id, file_data, filename, mime_type, expected_category,
            uploaded_by=uploaded_by, created_by_user_id=created_by_user_id,
            hint_doc_type=hint_doc_type,
        )
        return self.complete_upload(doc.id)

    def process_generated(
        self,
        tenant_id: uuid.UUID,
        doc_type: str,
        fields_json: dict,
        filename: str | None = None,
        output_format: str | None = "docx",
        template_id: str | None = None,
        uploaded_by: str | None = None,
        onlyoffice_draft_id: str | None = None,
        save_as_draft: bool = False,
        created_by_user_id: uuid.UUID | None = None,
    ) -> Document:
        """Create a document from user-filled fields and generated file content."""
        from src.services.document_scope import stamp_document_creator
        from src.agents.doc_type_specs import DOC_TYPE_SPECS, DOC_TYPE_TO_DATASET
        from src.services.document_generator import default_filename, render_document_text
        from src.services.docx_generator import DOCX_MIME, ensure_docx_filename, text_to_docx_bytes
        from src.services.template_renderer import render_docx_bytes
        from src.services.pdf_converter import docx_to_pdf_bytes
        from src.services.contract_constants import TRADE_DOC_TYPES
        from src.services.legal_templates import get_template_body, get_template_docx_bytes

        category = next((s.category for s in DOC_TYPE_SPECS if s.doc_type == doc_type), None)
        if not category:
            raise ValueError(f"Unknown doc_type: {doc_type}")

        from src.services.contract_id import ensure_contract_id_in_fields

        merged = ensure_contract_id_in_fields(self.db, tenant_id, doc_type, dict(fields_json))
        merged["doc_type"] = doc_type
        merged["_generated"] = True
        if template_id:
            merged["_template_id"] = str(template_id)
            existing_dataset = fields_json.get("_dataset_id")
            if isinstance(existing_dataset, str) and existing_dataset.strip():
                merged["_dataset_id"] = existing_dataset
            else:
                from src.services.legal_templates import get_template, resolve_template_dataset_id

                tpl = get_template(self.db, template_id, tenant_id)
                if tpl:
                    merged["_dataset_id"] = resolve_template_dataset_id(tpl)
                else:
                    dataset_id = DOC_TYPE_TO_DATASET.get(doc_type)
                    if dataset_id:
                        merged["_dataset_id"] = dataset_id
        else:
            dataset_id = DOC_TYPE_TO_DATASET.get(doc_type)
            if dataset_id:
                merged["_dataset_id"] = dataset_id
            elif isinstance(fields_json.get("_dataset_id"), str) and fields_json["_dataset_id"].strip():
                merged["_dataset_id"] = fields_json["_dataset_id"]

        merged["_tenant_id"] = str(tenant_id)
        custom_text = get_template_body(self.db, template_id, doc_type, merged)
        text = custom_text if custom_text is not None else render_document_text(doc_type, merged)
        fmt = (output_format or "docx").lower()
        use_docx = fmt in ("docx", "docx_then_pdf", "pdf")

        if use_docx:
            draft_bytes = None
            if onlyoffice_draft_id:
                from src.services.onlyoffice_drafts import get_draft

                draft_entry = get_draft(str(onlyoffice_draft_id))
                if draft_entry:
                    draft_bytes = draft_entry.data
                    if not filename and draft_entry.filename:
                        filename = draft_entry.filename
            tpl_docx = get_template_docx_bytes(self.db, template_id, tenant_id) if template_id else None
            file_bytes = (
                draft_bytes
                if draft_bytes is not None
                else render_docx_bytes(doc_type, merged, body_text=text, template_docx_bytes=tpl_docx)
            )
            if fmt == "pdf" or fmt == "docx_then_pdf":
                pdf_bytes = docx_to_pdf_bytes(file_bytes)
                if pdf_bytes:
                    file_bytes = pdf_bytes
                    name = (filename or default_filename(doc_type, merged, extension="pdf")).replace(".docx", ".pdf")
                    mime_type = "application/pdf"
                else:
                    name = ensure_docx_filename(filename or default_filename(doc_type, merged))
                    mime_type = DOCX_MIME
            else:
                name = ensure_docx_filename(filename or default_filename(doc_type, merged))
                mime_type = DOCX_MIME
            checksum = hashlib.sha256(file_bytes).hexdigest()
        else:
            file_bytes = text.encode("utf-8")
            name = filename or default_filename(doc_type, merged, extension="txt")
            mime_type = "text/plain"
            checksum = hashlib.sha256(file_bytes).hexdigest()

        doc = Document(
            tenant_id=tenant_id,
            filename=name,
            mime_type=mime_type,
            status=DocumentStatus.UPLOADED,
            raw_uri="",
            checksum=checksum,
            page_count=1,
            page_uris=[],
            embedded_text=text,
            category=category,
            classification_confidence=1.0,
        )
        stamp_document_creator(doc, created_by_name=uploaded_by, created_by_user_id=created_by_user_id)
        self.db.add(doc)
        self.db.flush()

        if use_docx:
            raw_uri, _ = storage.upload_file(
                file_bytes, str(tenant_id), name, mime_type, doc_id=str(doc.id),
            )
            doc.raw_uri = raw_uri
        else:
            doc.raw_uri = f"inline://{name}"
        gen_diff = {"filename": name, "generated": True}
        if uploaded_by:
            gen_diff["uploaded_by"] = uploaded_by
        if created_by_user_id:
            gen_diff["created_by_user_id"] = str(created_by_user_id)
        self._audit("document", doc.id, AuditAction.UPLOAD, gen_diff, actor=uploaded_by or "system")

        doc.status = DocumentStatus.VALIDATING
        self.db.commit()

        job = ExtractionJob(
            document_id=doc.id,
            agent=f"generator_{doc_type}",
            status=JobStatus.COMPLETED,
            started_at=datetime.now(timezone.utc),
            completed_at=datetime.now(timezone.utc),
        )
        self.db.add(job)
        self.db.flush()

        validation = validate_extraction(self.db, tenant_id, category, merged)
        all_errors = validation.errors + validation.warnings
        extraction = Extraction(
            document_id=doc.id,
            job_id=job.id,
            category=category,
            fields_json=merged,
            confidence_json={k: 1.0 for k in merged if not str(k).startswith("_")},
            validation_errors=all_errors,
            ocr_text=text,
        )
        self.db.add(extraction)
        self.db.flush()
        self._audit("extraction", extraction.id, AuditAction.EXTRACT, {"category": category, "generated": True})

        if save_as_draft:
            doc.status = DocumentStatus.DRAFT
            self.db.commit()
            if extraction.category == "legal":
                from src.agents.legal_loader import sync_legal_trade_draft
                from src.services.contract_constants import TRADE_DOC_TYPES, prepare_legal_trade_fields

                fields_out = dict(merged)
                if doc_type in TRADE_DOC_TYPES:
                    fields_out = prepare_legal_trade_fields(fields_out)
                    extraction.fields_json = fields_out
                    self.db.flush()
                sync_legal_trade_draft(self.db, tenant_id, extraction.id, fields_out)
            self.db.commit()
        elif category == "legal" and doc_type in TRADE_DOC_TYPES:
            from src.services.approval_engine import start_approval
            doc.status = DocumentStatus.PENDING_APPROVAL
            self.db.commit()
            start_approval(self.db, doc.id, tenant_id)
            self.db.commit()
        else:
            doc.status = DocumentStatus.DRAFT
            self.db.commit()
        return doc

    def _upload_hint_doc_type(self, document_id: uuid.UUID) -> str | None:
        event = (
            self.db.query(AuditEvent)
            .filter(
                AuditEvent.entity_type == "document",
                AuditEvent.entity_id == document_id,
                AuditEvent.action == AuditAction.UPLOAD,
            )
            .order_by(AuditEvent.created_at.desc())
            .first()
        )
        if not event or not event.diff_json:
            return None
        hint = event.diff_json.get("hint_doc_type")
        return str(hint) if hint else None

    def run_pipeline(self, document_id: uuid.UUID, force_category: str | None = None, force_doc_type: str | None = None):
        doc = self.db.query(Document).filter(Document.id == document_id).first()
        if not doc:
            return
        tenant = self.db.query(Tenant).filter(Tenant.id == doc.tenant_id).first()
        allow_cloud = _tenant_allow_cloud(tenant)

        # Stage 2: Classify (OCR first when the file has no embedded text)
        doc.status = DocumentStatus.CLASSIFYING
        self.db.commit()
        pages = self._load_pages(doc)
        text = self._resolve_pipeline_text(doc, pages)
        if force_category:
            from src.models.schemas import ClassificationResult
            classification = ClassificationResult(
                category=force_category,
                confidence=1.0,
                language=doc.language or "ru",
                doc_type=force_doc_type,
            )
        else:
            classification = classify_document(text, doc.filename, allow_cloud)
        doc.category = classification.category
        doc.classification_confidence = classification.confidence
        doc.language = classification.language
        self._audit("document", doc.id, AuditAction.CLASSIFY, classification.model_dump())

        if classification.confidence < 0.3 or classification.category == "unknown":
            if len(_meaningful_text(text)) < 20:
                doc.status = DocumentStatus.DRAFT
                self.db.commit()
                return
            self._store_unclassified_extraction(doc, text)
            return

        # Stage 3: Extract
        doc.status = DocumentStatus.EXTRACTING
        self.db.commit()
        job = ExtractionJob(
            document_id=doc.id, agent=f"extractor_{classification.category}",
            status=JobStatus.RUNNING, started_at=datetime.now(timezone.utc),
        )
        self.db.add(job)
        self.db.flush()
        extractor = get_extractor(classification.category)
        if not extractor:
            doc.status = DocumentStatus.DRAFT
            job.status = JobStatus.FAILED
            job.error_message = f"No extractor for {classification.category}"
            self.db.commit()
            return

        extract_kwargs = {
            "pages": pages,
            "embedded_text": doc.embedded_text or "",
            "allow_cloud": allow_cloud,
            "filename": doc.filename,
            "doc_type": classification.doc_type,
        }
        fields, confidence, ocr_text, _ = extractor.extract(**extract_kwargs)
        if force_doc_type:
            fields = dict(fields or {})
            fields["doc_type"] = force_doc_type
        from src.services.extraction_datasets import enrich_extraction_fields_with_agent
        fields = enrich_extraction_fields_with_agent(
            classification.category, fields, ocr_text, doc.filename, classification.doc_type,
            allow_cloud=allow_cloud,
        )
        from src.services.document_executor import apply_executor_to_fields, resolve_document_executor
        fields = apply_executor_to_fields(fields, resolve_document_executor(self.db, doc.id))
        job.status = JobStatus.COMPLETED
        job.completed_at = datetime.now(timezone.utc)

        # Stage 4: Validate
        doc.status = DocumentStatus.VALIDATING
        validation = validate_extraction(self.db, doc.tenant_id, classification.category, fields)
        all_errors = validation.errors + validation.warnings

        extraction = Extraction(
            document_id=doc.id, job_id=job.id,
            category=classification.category, fields_json=fields,
            confidence_json=confidence, validation_errors=all_errors,
            ocr_text=ocr_text,
        )
        self.db.add(extraction)
        self.db.flush()
        self._audit("extraction", extraction.id, AuditAction.EXTRACT, {"category": classification.category})

        if validation.is_valid and validation.warnings == []:
            doc.status = DocumentStatus.DRAFT
        else:
            doc.status = DocumentStatus.DRAFT

        self.db.commit()

    def handle_review(self, document_id: uuid.UUID, action: ReviewAction) -> Document:
        doc = self.db.query(Document).filter(Document.id == document_id).first()
        if not doc:
            raise ValueError("Document not found")

        extraction = (
            self.db.query(Extraction)
            .filter(Extraction.document_id == document_id)
            .order_by(Extraction.created_at.desc())
            .first()
        )
        if not extraction:
            raise ValueError("No extraction found")

        if action.action == "approve":
            fields_to_check = action.fields_json or extraction.fields_json or {}
            from src.services.document_kinds import validate_parent_contract_binding
            parent_err = validate_parent_contract_binding(fields_to_check)
            if parent_err:
                raise ValueError(parent_err)
            from src.services.extraction_datasets import compute_completeness, get_dataset_for_extraction
            dataset_id = get_dataset_for_extraction(extraction.category, fields_to_check)
            if dataset_id:
                report = compute_completeness(fields_to_check, dataset_id)
                if not report.get("is_complete"):
                    missing = ", ".join(m["label"] for m in report.get("missing_required", []))
                    raise ValueError(f"Заполните обязательные поля: {missing}")
            if action.fields_json:
                extraction.fields_json = action.fields_json
                validation = validate_extraction(
                    self.db, doc.tenant_id, extraction.category, action.fields_json,
                )
                extraction.validation_errors = validation.errors + validation.warnings
            extraction.is_approved = True
            extraction.approved_by = action.actor
            extraction.approved_at = datetime.now(timezone.utc)
            doc.status = DocumentStatus.APPROVED
            self._audit("document", doc.id, AuditAction.APPROVE, {"actor": action.actor})
            self.db.flush()
            self.generate_final_pdf(doc)
            self.db.commit()
            self._load_to_production(doc, extraction)

        elif action.action == "reject":
            doc.status = DocumentStatus.REJECTED
            self._audit("document", doc.id, AuditAction.REJECT, {"reason": action.reason})

        elif action.action == "reclassify":
            doc.category = action.new_category
            doc.status = DocumentStatus.CLASSIFYING
            self._audit("document", doc.id, AuditAction.RECLASSIFY, {"new_category": action.new_category})
            self.db.commit()
            self.run_pipeline(doc.id, force_category=action.new_category)
            return doc

        elif action.action == "edit":
            if action.fields_json:
                extraction.fields_json = action.fields_json
                validation = validate_extraction(
                    self.db, doc.tenant_id, extraction.category, action.fields_json,
                )
                extraction.validation_errors = validation.errors + validation.warnings
                if doc.status not in {
                    DocumentStatus.APPROVED,
                    DocumentStatus.LOADED,
                    DocumentStatus.REJECTED,
                }:
                    doc.status = DocumentStatus.DRAFT
                fields = action.fields_json
                if extraction.category == "legal":
                    from src.services.contract_constants import TRADE_DOC_TYPES
                    if fields.get("doc_type") in TRADE_DOC_TYPES:
                        from src.agents.legal_loader import sync_legal_trade_draft
                        sync_legal_trade_draft(self.db, doc.tenant_id, extraction.id, fields)
            self._audit("extraction", extraction.id, AuditAction.EDIT, action.fields_json)

        self.db.commit()
        return doc


    def save_document_draft(
        self,
        document_id: uuid.UUID,
        fields_json: dict,
        actor: str = "user",
        onlyoffice_draft_id: str | None = None,
        preserve_word: bool = False,
    ) -> dict:
        """Persist field values and keep document (and contract) in draft status."""
        doc = self.db.query(Document).filter(Document.id == document_id).first()
        if not doc:
            raise ValueError("Document not found")
        if doc.status in {DocumentStatus.APPROVED, DocumentStatus.LOADED, DocumentStatus.REJECTED}:
            raise ValueError("Документ нельзя редактировать в текущем статусе")

        from src.services.document_kinds import validate_parent_contract_binding
        parent_err = validate_parent_contract_binding(fields_json)
        if parent_err:
            raise ValueError(parent_err)

        extraction = (
            self.db.query(Extraction)
            .filter(Extraction.document_id == document_id)
            .order_by(Extraction.created_at.desc())
            .first()
        )
        category = doc.category or fields_json.get("category") or "legal"
        if isinstance(category, str):
            category = str(category)
        if not extraction:
            extraction = Extraction(
                document_id=doc.id,
                category=category,
                fields_json=fields_json,
                confidence_json={},
                validation_errors=[],
            )
            self.db.add(extraction)
            self.db.flush()

        if extraction.category == "legal":
            from src.services.contract_constants import prepare_legal_trade_fields
            from src.services.company_profile import apply_company_as_seller
            fields_json = prepare_legal_trade_fields(fields_json)
            fields_json = apply_company_as_seller(self.db, doc.tenant_id, fields_json)
            if not fields_json.get("_template_id"):
                doc_type_hint = fields_json.get("doc_type")
                if isinstance(doc_type_hint, str) and doc_type_hint.strip():
                    from src.services.legal_templates import resolve_template_id_for_doc_type

                    resolved_template = resolve_template_id_for_doc_type(
                        self.db, doc.tenant_id, doc_type_hint.strip(),
                    )
                    if resolved_template:
                        fields_json["_template_id"] = resolved_template
        from src.services.document_executor import apply_executor_to_fields, resolve_document_executor
        executor = actor if actor and actor not in {"system", "user", "reviewer"} else resolve_document_executor(self.db, document_id)
        fields_json = apply_executor_to_fields(fields_json, executor)
        extraction.fields_json = fields_json
        validation = validate_extraction(self.db, doc.tenant_id, extraction.category, fields_json)
        extraction.validation_errors = validation.errors + validation.warnings
        doc.status = DocumentStatus.DRAFT

        contract_id = None
        contract_status = None
        if extraction.category == "legal":
            from src.agents.legal_loader import sync_legal_trade_draft
            contract_id = sync_legal_trade_draft(self.db, doc.tenant_id, extraction.id, fields_json)
            contract_status = "draft"

        self._audit("extraction", extraction.id, AuditAction.EDIT, {"actor": actor, "draft": True})

        from src.services.docx_preview import is_docx_file

        if onlyoffice_draft_id and is_docx_file(doc.mime_type, doc.filename):
            from src.services.onlyoffice_drafts import get_draft

            entry = get_draft(str(onlyoffice_draft_id))
            if entry:
                self.apply_onlyoffice_document_file(document_id, entry.data, entry.filename)
                preserve_word = True
        elif not preserve_word and extraction.category == "legal" and is_docx_file(doc.mime_type, doc.filename):
            try:
                self.refresh_document_docx_from_fields(document_id, fields_json)
            except ValueError:
                pass

        self.db.commit()
        self.db.refresh(extraction)
        self.db.refresh(doc)

        return {
            "document_id": doc.id,
            "status": doc.status,
            "extraction_id": extraction.id,
            "fields_json": extraction.fields_json or {},
            "contract_id": uuid.UUID(contract_id) if contract_id else None,
            "contract_status": contract_status,
        }

    _PROCESSING_STATUSES = frozenset({
        DocumentStatus.PROCESSING,
        DocumentStatus.UPLOADED,
        DocumentStatus.CLASSIFYING,
        DocumentStatus.EXTRACTING,
        DocumentStatus.VALIDATING,
    })

    def reopen_document_for_edit(self, document_id: uuid.UUID, actor: str = "user") -> dict:
        doc = self.db.query(Document).filter(Document.id == document_id).first()
        if not doc:
            raise ValueError("Document not found")
        if doc.status in self._PROCESSING_STATUSES:
            raise ValueError("Документ обрабатывается — дождитесь завершения")

        if doc.status in {DocumentStatus.DRAFT, DocumentStatus.NEEDS_REVIEW, DocumentStatus.PENDING_APPROVAL}:
            extraction = (
                self.db.query(Extraction)
                .filter(Extraction.document_id == document_id)
                .order_by(Extraction.created_at.desc())
                .first()
            )
            return {
                "document_id": doc.id,
                "status": doc.status,
                "extraction_id": extraction.id if extraction else None,
                "contract_id": None,
                "contract_status": None,
            }

        if doc.status not in {DocumentStatus.LOADED, DocumentStatus.APPROVED, DocumentStatus.REJECTED}:
            raise ValueError("Документ нельзя открыть для редактирования в текущем статусе")

        doc.status = DocumentStatus.DRAFT
        extraction = (
            self.db.query(Extraction)
            .filter(Extraction.document_id == document_id)
            .order_by(Extraction.created_at.desc())
            .first()
        )
        contract_id = None
        contract_status = None
        if extraction and extraction.category == "legal":
            from src.agents.legal_loader import sync_legal_trade_draft
            fields = dict(extraction.fields_json or {})
            contract_id = sync_legal_trade_draft(self.db, doc.tenant_id, extraction.id, fields)
            contract_status = "draft"

        self._audit("document", doc.id, AuditAction.EDIT, {"reopen": True, "actor": actor})
        self.db.commit()
        self.db.refresh(doc)

        return {
            "document_id": doc.id,
            "status": doc.status,
            "extraction_id": extraction.id if extraction else None,
            "contract_id": uuid.UUID(contract_id) if contract_id else None,
            "contract_status": contract_status,
        }

    def refresh_document_docx_from_fields(
        self,
        document_id: uuid.UUID,
        fields_json: dict | None = None,
    ) -> str:
        """Regenerate stored DOCX from template + fields; keep draft status. Returns content key."""
        from src.services.docx_generator import DOCX_MIME, ensure_docx_filename
        from src.services.docx_render import build_preview_docx_bytes
        from src.services.docx_preview import is_docx_file
        from src.services.legal_templates import resolve_template_id_for_doc_type

        doc = self.db.query(Document).filter(Document.id == document_id).first()
        if not doc:
            raise ValueError("Document not found")
        if not is_docx_file(doc.mime_type, doc.filename):
            raise ValueError("Document is not a Word file")

        extraction = (
            self.db.query(Extraction)
            .filter(Extraction.document_id == document_id)
            .order_by(Extraction.created_at.desc())
            .first()
        )
        fields = dict(fields_json or (extraction.fields_json if extraction else {}) or {})
        doc_type = str(fields.get("doc_type") or fields.get("admin", {}).get("document_type") or "")
        if not doc_type:
            raise ValueError("doc_type is missing in fields")

        preferred = fields.get("_template_id")
        template_id = resolve_template_id_for_doc_type(
            self.db,
            doc.tenant_id,
            doc_type,
            str(preferred) if preferred else None,
        )
        file_bytes, filename = build_preview_docx_bytes(
            self.db,
            doc_type=doc_type,
            fields=fields,
            tenant_id=doc.tenant_id,
            template_id=template_id,
        )
        name = ensure_docx_filename(filename or doc.filename or f"{doc_type}.docx")
        checksum = hashlib.sha256(file_bytes).hexdigest()
        raw_uri, _ = storage.upload_file(
            file_bytes, str(doc.tenant_id), name, DOCX_MIME, doc_id=str(doc.id),
        )
        doc.filename = name
        doc.mime_type = DOCX_MIME
        doc.checksum = checksum
        doc.raw_uri = raw_uri
        self.db.commit()
        from src.services.onlyoffice_document_sessions import reset_session_key

        reset_session_key(str(document_id), file_bytes)
        return checksum[:32]


    def generate_final_pdf(self, doc: Document) -> bool:
        """Render and store final PDF from Word without overwriting raw_uri."""
        from src.services.docx_preview import is_docx_file
        from src.services.document_files import read_document_bytes, store_document_final_pdf
        from src.services.pdf_converter import docx_to_pdf_bytes

        if not is_docx_file(doc.mime_type, doc.filename):
            return False
        try:
            docx_bytes, _ = read_document_bytes(doc)
        except FileNotFoundError:
            return False
        pdf_bytes = docx_to_pdf_bytes(docx_bytes)
        if not pdf_bytes:
            return False
        checksum = store_document_final_pdf(doc, pdf_bytes)
        self._audit(
            "document",
            doc.id,
            AuditAction.EDIT,
            {"finalize_pdf": True, "checksum": checksum},
        )
        self.db.flush()
        return True


    def sync_fields_from_word_document(self, document_id: uuid.UUID) -> dict:
        """Import field values edited inside Word content controls back into extraction."""
        from src.services.docx_preview import is_docx_file
        from src.services.document_files import read_document_bytes
        from src.services.docx_placeholders import extract_fields_from_docx_bytes
        from src.services.extraction_datasets import get_dataset_for_extraction

        doc = self.db.query(Document).filter(Document.id == document_id).first()
        if not doc:
            raise ValueError("Document not found")
        if not is_docx_file(doc.mime_type, doc.filename):
            raise ValueError("Document is not a Word file")

        extraction = (
            self.db.query(Extraction)
            .filter(Extraction.document_id == document_id)
            .order_by(Extraction.created_at.desc())
            .first()
        )
        if not extraction:
            raise ValueError("Extraction not found")

        docx_bytes, _ = read_document_bytes(doc)
        base_fields = dict(extraction.fields_json or {})
        dataset_id = get_dataset_for_extraction(extraction.category, base_fields)
        merged = extract_fields_from_docx_bytes(docx_bytes, base_fields, dataset_id)

        if extraction.category == "legal":
            from src.services.contract_constants import prepare_legal_trade_fields
            from src.services.company_profile import apply_company_as_seller
            merged = prepare_legal_trade_fields(merged)
            merged = apply_company_as_seller(self.db, doc.tenant_id, merged)

        from src.services.document_executor import apply_executor_to_fields, resolve_document_executor
        executor = resolve_document_executor(self.db, document_id)
        merged = apply_executor_to_fields(merged, executor)
        extraction.fields_json = merged
        validation = validate_extraction(self.db, doc.tenant_id, extraction.category, merged)
        extraction.validation_errors = validation.errors + validation.warnings

        contract_id = None
        contract_status = None
        if extraction.category == "legal":
            from src.agents.legal_loader import sync_legal_trade_draft
            contract_id = sync_legal_trade_draft(self.db, doc.tenant_id, extraction.id, merged)
            contract_status = "draft"

        self._audit("extraction", extraction.id, AuditAction.EDIT, {"sync_from_word": True})
        self.db.commit()
        self.db.refresh(extraction)

        return {
            "document_id": doc.id,
            "status": doc.status,
            "extraction_id": extraction.id,
            "fields_json": extraction.fields_json or {},
            "contract_id": uuid.UUID(contract_id) if contract_id else None,
            "contract_status": contract_status,
        }

    def apply_onlyoffice_document_file(
        self,
        document_id: uuid.UUID,
        file_data: bytes,
        filename: str | None = None,
    ) -> str:
        from src.services.docx_preview import is_docx_file

        doc = self.db.query(Document).filter(Document.id == document_id).first()
        if not doc:
            raise ValueError("Document not found")
        if doc.status in {DocumentStatus.APPROVED, DocumentStatus.LOADED, DocumentStatus.REJECTED}:
            raise ValueError("Document cannot be edited in current status")
        name = filename or doc.filename or "document.docx"
        mime = doc.mime_type if is_docx_file(doc.mime_type, name) else "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        checksum = hashlib.sha256(file_data).hexdigest()
        try:
            import io
            import re
            import zipfile

            with zipfile.ZipFile(io.BytesIO(file_data)) as zf:
                doc_xml = zf.read("word/document.xml").decode("utf-8", errors="replace")
            revision_ins = len(re.findall(r"<w:ins ", doc_xml))
            revision_del = len(re.findall(r"<w:del ", doc_xml))
        except Exception:
            revision_ins = revision_del = -1
        raw_uri, _ = storage.upload_file(
            file_data, str(doc.tenant_id), name, mime, doc_id=str(doc.id),
        )
        doc.filename = name
        doc.mime_type = mime
        doc.checksum = checksum
        doc.raw_uri = raw_uri
        if doc.status not in self._PROCESSING_STATUSES:
            doc.status = DocumentStatus.DRAFT
        self._audit("document", doc.id, AuditAction.EDIT, {"onlyoffice": True, "filename": name, "revision_ins": revision_ins, "revision_del": revision_del})
        self.db.commit()
        return checksum[:32]

    def replace_document_file(
        self,
        document_id: uuid.UUID,
        file_data: bytes,
        filename: str,
        mime_type: str,
        uploaded_by: str | None = None,
    ) -> Document:
        doc = self.db.query(Document).filter(Document.id == document_id).first()
        if not doc:
            raise ValueError("Document not found")
        if doc.status in self._PROCESSING_STATUSES:
            raise ValueError("Документ обрабатывается — дождитесь завершения")

        checksum = hashlib.sha256(file_data).hexdigest()
        raw_uri, _ = storage.upload_file(
            file_data, str(doc.tenant_id), filename, mime_type, doc_id=str(doc.id),
        )
        doc.filename = filename
        doc.mime_type = mime_type
        doc.checksum = checksum
        doc.raw_uri = raw_uri
        doc.page_uris = []
        doc.page_count = 0
        doc.embedded_text = None
        doc.status = DocumentStatus.PROCESSING

        upload_diff: dict = {"filename": filename, "replaced": True}
        if uploaded_by:
            upload_diff["uploaded_by"] = uploaded_by
        self._audit("document", doc.id, AuditAction.UPLOAD, upload_diff, actor=uploaded_by or "system")
        self.db.commit()
        return doc

    def _load_to_production(self, doc: Document, extraction: Extraction):

        record_id = load_approved_record(
            self.db, doc.tenant_id, extraction.category,
            extraction.id, extraction.fields_json,
        )
        from src.services.contract_constants import TRADE_DOC_TYPES
        fields = extraction.fields_json or {}
        if extraction.category == "legal" and fields.get("doc_type") in TRADE_DOC_TYPES:
            from src.services.contract_lifecycle import seed_control_points_from_deadlines
            seed_control_points_from_deadlines(self.db, uuid.UUID(str(record_id)), fields)
        doc.status = DocumentStatus.LOADED
        self._audit("document", doc.id, AuditAction.LOAD, {"record_id": record_id})
        self.db.commit()

    def _load_pages(self, doc: Document) -> list[bytes]:
        pages = []
        for uri in (doc.page_uris or []):
            key = uri.split(f"{storage.bucket}/", 1)[-1] if storage.bucket in uri else uri
            pages.append(storage.download(key))
        return pages

    def _resolve_pipeline_text(self, doc: Document, pages: list[bytes]) -> str:
        text = doc.embedded_text or ""
        if len(_meaningful_text(text)) >= _MIN_TEXT_FOR_CLASSIFY or not pages:
            return text
        ocr_text, _ = ocr_pages(pages, max_pages=settings.ocr_max_pages)
        if _meaningful_text(ocr_text):
            doc.embedded_text = ocr_text
            self.db.flush()
            return ocr_text
        return text

    def _store_unclassified_extraction(self, doc: Document, text: str) -> None:
        job = ExtractionJob(
            document_id=doc.id,
            agent="classifier_unknown",
            status=JobStatus.COMPLETED,
            started_at=datetime.now(timezone.utc),
            completed_at=datetime.now(timezone.utc),
        )
        self.db.add(job)
        self.db.flush()
        from src.services.extraction_datasets import enrich_extraction_fields_with_agent
        fields = enrich_extraction_fields_with_agent(
            "custom", {"doc_type": "unknown"}, text, doc.filename, allow_cloud=False,
        )
        category = doc.category or "custom"
        if fields.get("doc_type") and fields.get("doc_type") != "unknown":
            from src.agents.doc_type_specs import DOC_TYPE_SPECS
            for spec in DOC_TYPE_SPECS:
                if spec.doc_type == fields["doc_type"]:
                    category = spec.category
                    break
        doc.category = category
        extraction = Extraction(
            document_id=doc.id,
            job_id=job.id,
            category=category,
            fields_json=fields,
            confidence_json={},
            validation_errors=[{"code": "unclassified", "message": "Document could not be classified automatically"}],
            ocr_text=text,
        )
        self.db.add(extraction)
        doc.status = DocumentStatus.DRAFT
        self.db.flush()
        self._audit("extraction", extraction.id, AuditAction.EXTRACT, {"category": category, "unclassified": True})
        self.db.commit()

    def _audit(self, entity_type: str, entity_id, action: str, diff: dict | None = None, actor: str = "system"):
        self.db.add(AuditEvent(
            entity_type=entity_type, entity_id=entity_id,
            action=action, actor=actor, diff_json=diff,
        ))
