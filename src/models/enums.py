from enum import StrEnum


class DocumentCategory(StrEnum):
    ACCOUNTING = "accounting"
    HR = "hr"
    LEGAL = "legal"
    BANK = "bank"
    CUSTOM = "custom"
    UNKNOWN = "unknown"


class DocumentStatus(StrEnum):
    UPLOADED = "uploaded"
    PROCESSING = "processing"
    CLASSIFYING = "classifying"
    EXTRACTING = "extracting"
    VALIDATING = "validating"
    NEEDS_REVIEW = "needs_review"
    DRAFT = "draft"
    PENDING_APPROVAL = "pending_approval"
    APPROVED = "approved"
    LOADED = "loaded"
    REJECTED = "rejected"
    DELETED = "deleted"


class JobStatus(StrEnum):
    PENDING = "pending"
    RUNNING = "running"
    COMPLETED = "completed"
    FAILED = "failed"


class AuditAction(StrEnum):
    UPLOAD = "upload"
    CLASSIFY = "classify"
    EXTRACT = "extract"
    VALIDATE = "validate"
    APPROVE = "approve"
    REJECT = "reject"
    RECLASSIFY = "reclassify"
    LOAD = "load"
    EDIT = "edit"
    COMMENT = "comment"
