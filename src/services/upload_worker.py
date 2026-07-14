"""Background upload pipeline — normalize, OCR, classify, extract."""
import logging
import uuid

from src.agents.orchestrator import Orchestrator
from src.models.database import SessionLocal
from src.models.enums import DocumentStatus
from src.models.orm import Document

logger = logging.getLogger(__name__)


def run_upload_pipeline(document_id: str) -> None:
    db = SessionLocal()
    try:
        orchestrator = Orchestrator(db)
        orchestrator.complete_upload(uuid.UUID(document_id))
    except ValueError as exc:
        logger.warning("Upload pipeline rejected %s: %s", document_id, exc)
        doc = db.query(Document).filter(Document.id == uuid.UUID(document_id)).first()
        if doc:
            doc.status = DocumentStatus.REJECTED
            db.commit()
    except Exception:
        logger.exception("Upload pipeline failed for %s", document_id)
        doc = db.query(Document).filter(Document.id == uuid.UUID(document_id)).first()
        if doc:
            doc.status = DocumentStatus.DRAFT
            db.commit()
    finally:
        db.close()
