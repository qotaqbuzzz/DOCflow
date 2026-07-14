import uuid
from datetime import datetime
from typing import Any

from pydantic import BaseModel, Field, field_validator


class TenantCreate(BaseModel):
    bin: str = Field(min_length=12, max_length=12)
    name: str
    industry: str | None = None
    allow_cloud_llm: bool = False


class TenantResponse(BaseModel):
    id: uuid.UUID
    bin: str
    name: str
    industry: str | None
    allow_cloud_llm: bool
    created_at: datetime

    model_config = {"from_attributes": True}


class UserCreate(BaseModel):
    full_name: str = Field(min_length=1, max_length=255)
    email: str | None = None
    role: str = "manager"


class UserResponse(BaseModel):
    id: uuid.UUID
    tenant_id: uuid.UUID
    full_name: str
    email: str | None
    role: str
    is_active: bool
    created_at: datetime
    tenant_ids: list[uuid.UUID] | None = None

    model_config = {"from_attributes": True}


class UserUpdate(BaseModel):
    full_name: str | None = None
    email: str | None = None
    role: str | None = None
    is_active: bool | None = None
    tenant_ids: list[uuid.UUID] | None = None



class CompanyProfileUpdate(BaseModel):
    legal_name: str | None = None
    short_name: str | None = None
    bin: str | None = None
    iin: str | None = None
    kbe: str | None = None
    entity_type: str | None = None
    industry: str | None = None
    country: str | None = None
    legal_address: str | None = None
    actual_address: str | None = None
    contact_email: str | None = None
    contact_phone: str | None = None
    website: str | None = None
    director_name: str | None = None
    director_basis: str | None = None
    accountant_name: str | None = None
    bank_name: str | None = None
    bank_account: str | None = None
    bic: str | None = None
    swift: str | None = None
    notes: str | None = None


class DocumentUploadResponse(BaseModel):
    id: uuid.UUID
    filename: str
    status: str
    message: str = "Document uploaded and queued for processing"


class IngestTextDocumentRequest(BaseModel):
    tenant_id: uuid.UUID
    filename: str
    text: str
    category: str | None = None
    doc_type: str | None = None
    uploaded_by: str | None = None
    created_by_user_id: uuid.UUID | None = None


class GenerateDocumentRequest(BaseModel):
    tenant_id: uuid.UUID
    doc_type: str
    fields_json: dict[str, Any] = Field(default_factory=dict)
    filename: str | None = None
    task_id: str | None = None
    output_format: str | None = "docx"
    template_id: str | None = None
    uploaded_by: str | None = None
    onlyoffice_draft_id: str | None = None
    created_by_user_id: uuid.UUID | None = None
    save_as_draft: bool = False


class DocumentResponse(BaseModel):
    id: uuid.UUID
    tenant_id: uuid.UUID
    filename: str
    mime_type: str
    category: str | None
    status: str
    page_count: int
    classification_confidence: float | None
    language: str | None
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}


class ExtractionResponse(BaseModel):
    id: uuid.UUID
    document_id: uuid.UUID
    category: str
    fields_json: dict[str, Any]
    confidence_json: dict[str, float]
    validation_errors: list[dict[str, Any]]
    is_approved: bool
    ocr_text: str | None
    dataset_id: str | None = None

    model_config = {"from_attributes": True}

    @field_validator("validation_errors", mode="before")
    @classmethod
    def normalize_validation_errors(cls, value: Any) -> list[dict[str, Any]]:
        if not value:
            return []
        normalized: list[dict[str, Any]] = []
        for item in value:
            if isinstance(item, str):
                normalized.append({"message": item})
            elif isinstance(item, dict):
                normalized.append(item)
            else:
                normalized.append({"message": str(item)})
        return normalized


class ReviewQueueItem(BaseModel):
    document: DocumentResponse
    extraction: ExtractionResponse
    completeness: dict[str, Any] | None = None
    party_completeness: list[dict[str, Any]] | None = None


class SaveDocumentDraftRequest(BaseModel):
    fields_json: dict[str, Any]
    actor: str = "user"
    onlyoffice_draft_id: str | None = None
    preserve_word: bool = False


class SaveDocumentDraftResponse(BaseModel):
    document_id: uuid.UUID
    status: str
    extraction_id: uuid.UUID
    fields_json: dict[str, Any]
    contract_id: uuid.UUID | None = None
    contract_status: str | None = None


class ReopenDocumentRequest(BaseModel):
    actor: str = "user"


class ReopenDocumentResponse(BaseModel):
    document_id: uuid.UUID
    status: str
    extraction_id: uuid.UUID | None = None
    contract_id: uuid.UUID | None = None
    contract_status: str | None = None


class ReviewAction(BaseModel):
    action: str  # approve, reject, reclassify, edit
    actor: str = "reviewer"
    fields_json: dict[str, Any] | None = None
    new_category: str | None = None
    reason: str | None = None


class ClassificationResult(BaseModel):
    category: str
    confidence: float
    suggested_schema_id: str | None = None
    language: str = "ru"
    doc_type: str | None = None
    doc_type_confidence: float = 0.0


class ValidationResult(BaseModel):
    is_valid: bool
    errors: list[dict[str, Any]] = Field(default_factory=list)
    warnings: list[dict[str, Any]] = Field(default_factory=list)


class CustomSchemaCreate(BaseModel):
    schema_name: str
    description: str | None = None
    fields: list[dict[str, Any]]


class CounterpartyCreate(BaseModel):
    legal_name: str = Field(min_length=1)
    bin: str | None = Field(default=None, pattern=r"^\d{12}$")
    country: str | None = None
    entity_type: str | None = None
    contact_email: str | None = None
    contact_phone: str | None = None
    legal_address: str | None = None
    bank_account: str | None = None
    bank_name: str | None = None
    signatory_name: str | None = None


class CounterpartyResponse(BaseModel):
    id: uuid.UUID
    tenant_id: uuid.UUID
    legal_name: str | None
    bin: str | None
    country: str | None
    contact_email: str | None
    entity_type: str | None

    model_config = {"from_attributes": True}


class CommentCreate(BaseModel):
    body: str = Field(min_length=1, max_length=4000)
    author: str = "user"


class CommentResponse(BaseModel):
    id: uuid.UUID
    document_id: uuid.UUID
    tenant_id: uuid.UUID
    author: str
    body: str
    created_at: datetime

    model_config = {"from_attributes": True}

class LegalTemplateCreate(BaseModel):
    tenant_id: uuid.UUID
    title: str = Field(min_length=1, max_length=255)
    doc_type: str
    body_template: str = ""
    template_format: str = "text"
    description: str | None = None
    dataset_id: str | None = None


class LegalTemplateUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=255)
    doc_type: str | None = None
    body_template: str | None = None
    template_format: str | None = None
    description: str | None = None
    dataset_id: str | None = None

