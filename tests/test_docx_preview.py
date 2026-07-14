"""Tests for docx HTML preview and generation."""
import io
import zipfile

from src.services.docx_generator import ensure_docx_filename, text_to_docx_bytes
from src.services.docx_preview import docx_to_html, docx_to_text, is_docx_file


def _minimal_docx_xml(paragraphs: list[str]) -> bytes:
    body = "".join(f"<w:p><w:r><w:t>{text}</w:t></w:r></w:p>" for text in paragraphs)
    xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
        f"<w:body>{body}</w:body></w:document>"
    )
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as archive:
        archive.writestr("word/document.xml", xml)
    return buf.getvalue()


def test_is_docx_file():
    assert is_docx_file(
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "report.docx",
    )
    assert not is_docx_file("application/pdf", "report.pdf")


def test_docx_to_html_paragraphs():
    data = _minimal_docx_xml(["Hello", "World"])
    html = docx_to_html(data)
    assert "<p>Hello</p>" in html
    assert "<p>World</p>" in html


def test_docx_to_text_paragraphs():
    data = _minimal_docx_xml(["Hello", "World"])
    text = docx_to_text(data)
    assert "Hello" in text
    assert "World" in text


def test_text_to_docx_bytes_produces_valid_docx():
    data = text_to_docx_bytes("Hello\nWorld")
    assert data[:2] == b"PK"
    html = docx_to_html(data)
    assert "<p>Hello</p>" in html
    assert "<p>World</p>" in html


def test_ensure_docx_filename():
    assert ensure_docx_filename("contract.txt") == "contract.docx"
    assert ensure_docx_filename("contract.docx") == "contract.docx"
    assert ensure_docx_filename("supply_contract_GEN") == "supply_contract_GEN.docx"
