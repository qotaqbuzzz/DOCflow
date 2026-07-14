"""Convert PDF, Office, and image files to canonical page images."""
import io
import subprocess
import tempfile
from dataclasses import dataclass
from pathlib import Path

from PIL import Image, UnidentifiedImageError
from pypdf import PdfReader
from pypdf.errors import PdfReadError

IMAGE_TYPES = {"image/png", "image/jpeg", "image/jpg", "image/tiff", "image/tif", "image/webp"}
OFFICE_TYPES = {
    "application/msword",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/vnd.ms-excel",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
}


@dataclass
class NormalizedDocument:
    pages: list[bytes]
    embedded_text: str
    page_count: int


def normalize_document(file_data: bytes, mime_type: str, filename: str) -> NormalizedDocument:
    if mime_type == "application/pdf" or filename.lower().endswith(".pdf"):
        return _normalize_pdf(file_data)
    if mime_type in IMAGE_TYPES or _is_image(filename):
        return _normalize_image(file_data)
    if _is_docx(mime_type, filename):
        return _normalize_docx(file_data)
    if mime_type in OFFICE_TYPES or _is_office(filename):
        return _normalize_office(file_data, filename)
    raise ValueError(f"Unsupported file type: {mime_type}")


def _is_image(filename: str) -> bool:
    return Path(filename).suffix.lower() in {".png", ".jpg", ".jpeg", ".tiff", ".tif", ".webp"}


def _is_office(filename: str) -> bool:
    return Path(filename).suffix.lower() in {".doc", ".docx", ".xls", ".xlsx"}


def _is_docx(mime_type: str, filename: str) -> bool:
    return (
        mime_type == "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        or filename.lower().endswith(".docx")
    )


def _normalize_pdf(data: bytes) -> NormalizedDocument:
    try:
        reader = PdfReader(io.BytesIO(data))
    except PdfReadError as exc:
        raise ValueError("Invalid or corrupted PDF file") from exc
    num_pdf_pages = len(reader.pages)
    page_texts = [page.extract_text() or "" for page in reader.pages]
    embedded_text = "\n\n--- PAGE BREAK ---\n\n".join(page_texts)

    pages: list[bytes] = []
    try:
        from pdf2image import convert_from_bytes
        images = convert_from_bytes(data, dpi=200)
        for img in images:
            buf = io.BytesIO()
            img.save(buf, format="PNG")
            pages.append(buf.getvalue())
    except Exception:
        pass

    if not pages and num_pdf_pages > 0:
        pages = [_blank_page() for _ in range(num_pdf_pages)]
    elif not pages:
        pages = [_blank_page()]

    page_count = max(len(pages), num_pdf_pages, 1)
    return NormalizedDocument(pages=pages, embedded_text=embedded_text, page_count=page_count)


def _normalize_image(data: bytes) -> NormalizedDocument:
    try:
        img = Image.open(io.BytesIO(data))
    except UnidentifiedImageError as exc:
        raise ValueError("Invalid or unreadable image file") from exc
    img = img.convert("RGB")
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return NormalizedDocument(pages=[buf.getvalue()], embedded_text="", page_count=1)


def _normalize_docx(data: bytes) -> NormalizedDocument:
    from src.services.docx_preview import docx_to_text

    embedded_text = docx_to_text(data)
    return NormalizedDocument(pages=[_blank_page()], embedded_text=embedded_text, page_count=1)


def _normalize_office(data: bytes, filename: str) -> NormalizedDocument:
    with tempfile.TemporaryDirectory() as tmpdir:
        input_path = Path(tmpdir) / filename
        input_path.write_bytes(data)
        try:
            subprocess.run(
                ["libreoffice", "--headless", "--convert-to", "pdf", "--outdir", tmpdir, str(input_path)],
                check=True, capture_output=True, timeout=60,
            )
        except FileNotFoundError as exc:
            raise ValueError(
                "Office conversion requires LibreOffice. Install it "
                "(brew install --cask libreoffice) or upload PDF/.docx instead."
            ) from exc
        except subprocess.CalledProcessError as exc:
            raise ValueError(f"Failed to convert office document: {filename}") from exc
        pdf_path = input_path.with_suffix(".pdf")
        if pdf_path.exists():
            return _normalize_pdf(pdf_path.read_bytes())
    raise ValueError(f"Failed to convert office document: {filename}")


def _blank_page() -> bytes:
    img = Image.new("RGB", (800, 1100), color="white")
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()
