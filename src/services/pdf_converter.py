"""Convert DOCX to PDF via LibreOffice headless when available."""
from __future__ import annotations

import shutil
import subprocess
import tempfile
from pathlib import Path


def docx_to_pdf_bytes(docx_bytes: bytes) -> bytes | None:
    soffice = shutil.which("soffice") or shutil.which("libreoffice")
    if not soffice:
        return None
    with tempfile.TemporaryDirectory() as tmp:
        tmp_path = Path(tmp)
        docx_path = tmp_path / "document.docx"
        docx_path.write_bytes(docx_bytes)
        try:
            subprocess.run(
                [soffice, "--headless", "--convert-to", "pdf", "--outdir", str(tmp_path), str(docx_path)],
                check=True,
                capture_output=True,
                timeout=120,
            )
        except (subprocess.SubprocessError, OSError):
            return None
        pdf_path = tmp_path / "document.pdf"
        return pdf_path.read_bytes() if pdf_path.is_file() else None
