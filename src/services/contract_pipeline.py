"""Contract pipeline — in-progress legal documents."""
from sqlalchemy.orm import Session

from src.models.orm import Document, Extraction
from src.models.legal_trade import LegalTradeContract


PIPELINE_STATUSES = ("draft", "needs_review", "pending_approval", "processing", "uploaded", "classifying", "extracting", "validating")


def list_contract_pipeline(
    db: Session,
    tenant_id=None,
    search: str | None = None,
    limit: int = 50,
    offset: int = 0,
    scope=None,
):
    from src.api.pagination import paginate_query
    from src.services.document_scope import apply_tenant_filter

    q = db.query(Document).filter(
        Document.category == "legal",
        Document.status.in_(PIPELINE_STATUSES),
    )
    if scope is not None:
        q = apply_tenant_filter(q, scope, tenant_id)
    elif tenant_id:
        q = q.filter(Document.tenant_id == tenant_id)
    if scope is not None:
        q = scope.apply_document_filter(q)
    if search:
        q = q.filter(Document.filename.ilike(f"%{search}%"))
    contracted_doc_ids = (
        db.query(Extraction.document_id)
        .join(LegalTradeContract, LegalTradeContract.extraction_id == Extraction.id)
        .distinct()
    )
    q = q.filter(~Document.id.in_(contracted_doc_ids))
    q = q.order_by(Document.created_at.desc())
    rows, total = paginate_query(q, limit, offset)
    items = []
    for doc in rows:
        ext = db.query(Extraction).filter(Extraction.document_id == doc.id).order_by(Extraction.created_at.desc()).first()
        fields = ext.fields_json if ext else {}
        admin = fields.get("admin") if isinstance(fields.get("admin"), dict) else {}
        items.append({
            "id": str(doc.id),
            "document_id": str(doc.id),
            "filename": doc.filename,
            "status": doc.status,
            "contract_number": admin.get("contract_id") or fields.get("contract_number"),
            "contract_date": admin.get("signing_date") or fields.get("contract_date"),
            "created_at": str(doc.created_at),
        })
    return items, total
