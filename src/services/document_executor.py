"""Resolve and apply document executor (creator/uploader) to field cards."""
from sqlalchemy.orm import Session

from src.models.enums import AuditAction
from src.models.orm import AuditEvent

_GENERIC_ACTORS = frozenset({"system", "user", "reviewer"})


def resolve_document_executor(db: Session, document_id) -> str | None:
    """Return human name of user who uploaded or created the document."""
    event = (
        db.query(AuditEvent)
        .filter(
            AuditEvent.entity_type == "document",
            AuditEvent.entity_id == document_id,
            AuditEvent.action == AuditAction.UPLOAD,
        )
        .order_by(AuditEvent.created_at.asc())
        .first()
    )
    if not event:
        return None
    diff = event.diff_json or {}
    for key in ("uploaded_by", "executor", "created_by"):
        value = diff.get(key)
        if value and str(value).strip():
            return str(value).strip()
    actor = (event.actor or "").strip()
    if actor and actor not in _GENERIC_ACTORS:
        return actor
    return None


def apply_executor_to_fields(fields: dict | None, executor: str | None) -> dict:
    """Set admin.responsible_person (Исполнитель) when empty."""
    if not executor:
        return dict(fields or {})
    out = dict(fields or {})
    admin = dict(out["admin"]) if isinstance(out.get("admin"), dict) else {}
    if not str(admin.get("responsible_person") or "").strip():
        admin["responsible_person"] = executor
        out["admin"] = admin
    return out
