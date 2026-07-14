"""Convert .docx files to simple HTML for in-app preview."""
from __future__ import annotations

import html
import io
import zipfile
from xml.etree import ElementTree as ET

W_NS = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"


def is_docx_file(mime_type: str | None, filename: str | None) -> bool:
    mime = (mime_type or "").lower()
    name = (filename or "").lower()
    return (
        mime == "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        or mime == "application/msword"
        or name.endswith(".docx")
        or name.endswith(".doc")
    )


def _paragraph_html(element: ET.Element) -> str:
    texts: list[str] = []
    for node in element.iter(f"{W_NS}t"):
        if node.text:
            texts.append(node.text)
    if not texts:
        return ""
    return f"<p>{html.escape(''.join(texts))}</p>"


def _table_html(element: ET.Element) -> str:
    rows: list[str] = []
    for row in element.iter(f"{W_NS}tr"):
        cells: list[str] = []
        for cell in row.findall(f"{W_NS}tc"):
            cell_texts: list[str] = []
            for node in cell.iter(f"{W_NS}t"):
                if node.text:
                    cell_texts.append(node.text)
            cells.append(f"<td>{html.escape(''.join(cell_texts))}</td>")
        if cells:
            rows.append(f"<tr>{''.join(cells)}</tr>")
    if not rows:
        return ""
    return f"<table>{''.join(rows)}</table>"


def docx_to_text(data: bytes) -> str:
    """Extract plain text from a .docx file without LibreOffice."""
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        try:
            xml_bytes = archive.read("word/document.xml")
        except KeyError as exc:
            raise ValueError("Invalid docx: missing word/document.xml") from exc

    root = ET.fromstring(xml_bytes)
    body = root.find(f"{W_NS}body")
    if body is None:
        raise ValueError("Invalid docx: missing document body")

    lines: list[str] = []
    for child in body:
        if child.tag == f"{W_NS}p":
            texts = [node.text for node in child.iter(f"{W_NS}t") if node.text]
            if texts:
                lines.append("".join(texts))
        elif child.tag == f"{W_NS}tbl":
            for row in child.iter(f"{W_NS}tr"):
                cells: list[str] = []
                for cell in row.findall(f"{W_NS}tc"):
                    cell_texts = [node.text for node in cell.iter(f"{W_NS}t") if node.text]
                    if cell_texts:
                        cells.append("".join(cell_texts))
                if cells:
                    lines.append("\t".join(cells))

    return "\n".join(lines)


def docx_to_html(data: bytes) -> str:
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        try:
            xml_bytes = archive.read("word/document.xml")
        except KeyError as exc:
            raise ValueError("Invalid docx: missing word/document.xml") from exc

    root = ET.fromstring(xml_bytes)
    body = root.find(f"{W_NS}body")
    if body is None:
        raise ValueError("Invalid docx: missing document body")

    blocks: list[str] = []
    for child in body:
        tag = child.tag
        if tag == f"{W_NS}p":
            block = _paragraph_html(child)
            if block:
                blocks.append(block)
        elif tag == f"{W_NS}tbl":
            block = _table_html(child)
            if block:
                blocks.append(block)

    if not blocks:
        return "<p><em>Empty document</em></p>"
    return "\n".join(blocks)


DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"


def docx_to_pdf_preview(data: bytes) -> bytes | None:
    """Convert DOCX to PDF for faithful print-layout preview when LibreOffice is available."""
    from src.services.pdf_converter import docx_to_pdf_bytes

    return docx_to_pdf_bytes(data)
