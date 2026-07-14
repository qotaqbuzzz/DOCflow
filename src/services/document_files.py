"""Resolve stored document files for download and local open."""
from pathlib import Path

from src.config import settings
from src.models.orm import Document
from src.services.docx_preview import is_docx_file
from src.services.storage import storage


def storage_key_from_uri(raw_uri: str) -> str | None:
    if not raw_uri or raw_uri.startswith("inline://"):
        return None
    if raw_uri.startswith("local://"):
        prefix = f"local://{storage.bucket}/"
        if raw_uri.startswith(prefix):
            return raw_uri[len(prefix):]
        remainder = raw_uri.split("local://", 1)[-1]
        if remainder.startswith(f"{storage.bucket}/"):
            return remainder[len(storage.bucket) + 1:]
        return remainder
    if raw_uri.startswith("s3://"):
        parts = raw_uri.split("/", 3)
        return parts[3] if len(parts) > 3 else None
    return raw_uri


def local_file_path(doc: Document) -> str | None:
    key = storage_key_from_uri(doc.raw_uri)
    if not key or not settings.dev_mode:
        return None
    path = Path(settings.local_storage_dir) / key
    return str(path.resolve()) if path.is_file() else None


def document_file_meta(doc: Document, api_base: str = "") -> dict:
    key = storage_key_from_uri(doc.raw_uri)
    has_file = bool(key) or bool(doc.embedded_text)
    base = api_base.rstrip("/")
    file_url = f"{base}/api/v1/documents/{doc.id}/file" if has_file else None
    return {
        "document_id": str(doc.id),
        "filename": doc.filename,
        "mime_type": doc.mime_type,
        "page_count": doc.page_count,
        "file_url": file_url,
        "local_path": local_file_path(doc),
        **final_pdf_meta(doc, base),
    }


def _bytes_from_embedded(doc: Document) -> bytes:
    text = doc.embedded_text or ""
    mime = doc.mime_type or "application/octet-stream"
    if is_docx_file(mime, doc.filename):
        from src.services.docx_generator import text_to_docx_bytes

        return text_to_docx_bytes(text)
    return text.encode("utf-8")


def read_document_bytes(doc: Document) -> tuple[bytes, str]:
    mime = doc.mime_type or "application/octet-stream"
    key = storage_key_from_uri(doc.raw_uri)
    if key:
        try:
            return storage.download(key), mime
        except (FileNotFoundError, OSError):
            if doc.embedded_text:
                return _bytes_from_embedded(doc), mime
            raise FileNotFoundError("Stored file missing on disk") from None
    if doc.embedded_text:
        return _bytes_from_embedded(doc), mime
    raise FileNotFoundError("No file content for document")


def final_pdf_filename_for(doc: Document) -> str:
    if doc.final_pdf_filename:
        return doc.final_pdf_filename
    base = (doc.filename or "contract").rsplit(".", 1)[0]
    return f"{base}.pdf"


def final_pdf_meta(doc: Document, api_base: str = "") -> dict:
    has_final = bool(doc.final_pdf_uri)
    base = api_base.rstrip("/")
    return {
        "has_final_pdf": has_final,
        "final_pdf_filename": doc.final_pdf_filename if has_final else None,
        "final_pdf_url": f"{base}/api/v1/documents/{doc.id}/final.pdf" if has_final and base else None,
        "final_pdf_generated_at": str(doc.final_pdf_generated_at) if doc.final_pdf_generated_at else None,
    }


def read_final_pdf_bytes(doc: Document) -> tuple[bytes, str]:
    if not doc.final_pdf_uri:
        raise FileNotFoundError("Final PDF not generated")
    key = storage_key_from_uri(doc.final_pdf_uri)
    if not key:
        raise FileNotFoundError("Final PDF storage key missing")
    return storage.download(key), "application/pdf"


def store_document_final_pdf(doc: Document, pdf_bytes: bytes, filename: str | None = None) -> str:
    import hashlib

    name = filename or final_pdf_filename_for(doc)
    raw_uri, _ = storage.upload_final_file(
        pdf_bytes,
        str(doc.tenant_id),
        name,
        "application/pdf",
        str(doc.id),
    )
    doc.final_pdf_uri = raw_uri
    doc.final_pdf_checksum = hashlib.sha256(pdf_bytes).hexdigest()
    doc.final_pdf_filename = name
    from datetime import datetime, timezone

    doc.final_pdf_generated_at = datetime.now(timezone.utc)
    return doc.final_pdf_checksum
