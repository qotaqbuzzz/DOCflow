"""Watch-folder ingestion — process files dropped into data/inbox/."""
import hashlib
import logging
import mimetypes
import shutil
import uuid
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path

from sqlalchemy.orm import Session

from src.agents.orchestrator import Orchestrator
from src.config import settings
from src.models.database import SessionLocal
from src.models.orm import Document, Tenant

logger = logging.getLogger(__name__)

SUPPORTED_EXTENSIONS = {
    ".pdf", ".png", ".jpg", ".jpeg", ".tiff", ".tif", ".webp",
    ".doc", ".docx", ".xls", ".xlsx",
}


@dataclass
class IngestResult:
    filename: str
    status: str  # processed, skipped, failed
    document_id: str | None = None
    message: str = ""


def _inbox_paths() -> tuple[Path, Path, Path]:
    inbox = Path(settings.inbox_dir)
    processed = inbox / "processed"
    failed = inbox / "failed"
    inbox.mkdir(parents=True, exist_ok=True)
    processed.mkdir(parents=True, exist_ok=True)
    failed.mkdir(parents=True, exist_ok=True)
    return inbox, processed, failed


def _guess_mime(path: Path) -> str:
    mime, _ = mimetypes.guess_type(path.name)
    return mime or "application/octet-stream"


def _resolve_tenant(db: Session, parent_folder: str | None) -> Tenant | None:
    if parent_folder and len(parent_folder) == 12 and parent_folder.isdigit():
        tenant = db.query(Tenant).filter(Tenant.bin == parent_folder).first()
        if tenant:
            return tenant
    return db.query(Tenant).filter(Tenant.bin == settings.default_tenant_bin).first()


def _is_duplicate(db: Session, tenant_id: uuid.UUID, checksum: str) -> bool:
    return db.query(Document).filter(
        Document.tenant_id == tenant_id,
        Document.checksum == checksum,
    ).first() is not None


def _iter_inbox_files(inbox: Path) -> list[tuple[Path, str | None]]:
    """Yield (file_path, tenant_bin_hint) from inbox root and tenant subfolders."""
    files: list[tuple[Path, str | None]] = []

    for path in sorted(inbox.iterdir()):
        if path.name.startswith(".") or path.name in ("processed", "failed"):
            continue
        if path.is_file() and path.suffix.lower() in SUPPORTED_EXTENSIONS:
            files.append((path, None))
        elif path.is_dir() and path.name.isdigit() and len(path.name) == 12:
            for child in sorted(path.iterdir()):
                if child.is_file() and child.suffix.lower() in SUPPORTED_EXTENSIONS:
                    files.append((child, path.name))

    return files


def _archive(path: Path, dest_dir: Path) -> Path:
    ts = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
    dest = dest_dir / f"{ts}_{path.name}"
    shutil.move(str(path), str(dest))
    return dest


def ingest_file(db: Session, file_path: Path, tenant_bin_hint: str | None = None) -> IngestResult:
    filename = file_path.name
    if file_path.suffix.lower() not in SUPPORTED_EXTENSIONS:
        return IngestResult(filename=filename, status="skipped", message="Unsupported file type")

    tenant = _resolve_tenant(db, tenant_bin_hint)
    if not tenant:
        return IngestResult(filename=filename, status="failed", message="No tenant found")

    file_data = file_path.read_bytes()
    checksum = hashlib.sha256(file_data).hexdigest()

    if _is_duplicate(db, tenant.id, checksum):
        return IngestResult(filename=filename, status="skipped", message="Duplicate document")

    mime_type = _guess_mime(file_path)
    try:
        orchestrator = Orchestrator(db)
        doc = orchestrator.process_upload(tenant.id, file_data, filename, mime_type)
        return IngestResult(
            filename=filename, status="processed",
            document_id=str(doc.id), message=doc.status,
        )
    except Exception as exc:
        logger.exception("Failed to ingest %s", filename)
        return IngestResult(filename=filename, status="failed", message=str(exc))


def scan_inbox() -> list[IngestResult]:
    inbox, processed_dir, failed_dir = _inbox_paths()
    results: list[IngestResult] = []

    for file_path, tenant_hint in _iter_inbox_files(inbox):
        db = SessionLocal()
        try:
            result = ingest_file(db, file_path, tenant_hint)
            results.append(result)
            if result.status == "processed":
                _archive(file_path, processed_dir)
            elif result.status == "failed":
                _archive(file_path, failed_dir)
            elif result.status == "skipped" and "Duplicate" in result.message:
                _archive(file_path, processed_dir)
        finally:
            db.close()

    return results


def inbox_status() -> dict:
    inbox, processed_dir, failed_dir = _inbox_paths()
    pending = _iter_inbox_files(inbox)
    return {
        "inbox_dir": str(inbox.resolve()),
        "pending_count": len(pending),
        "pending_files": [f[0].name for f in pending],
        "processed_dir": str(processed_dir.resolve()),
        "failed_dir": str(failed_dir.resolve()),
        "supported_extensions": sorted(SUPPORTED_EXTENSIONS),
        "tenant_subfolders": "Drop into inbox/{12-digit-BIN}/ for multi-tenant",
    }
