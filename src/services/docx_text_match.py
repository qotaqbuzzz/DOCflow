"""Match and locate text spans inside Word (.docx) paragraphs."""
from __future__ import annotations

import io
import re
from dataclasses import dataclass

_PLACEHOLDER = re.compile(r"\{\{[^}]+\}\}")
_WS = re.compile(r"\s+")


def normalize_ws(text: str) -> str:
    return _WS.sub(" ", (text or "").replace("\u00a0", " ")).strip()


@dataclass
class DocxParagraph:
    index: int
    text: str
    location: str  # body | table


def extract_docx_paragraphs(data: bytes) -> list[DocxParagraph]:
    from docx import Document

    doc = Document(io.BytesIO(data))
    out: list[DocxParagraph] = []
    idx = 0
    for paragraph in doc.paragraphs:
        text = paragraph.text or ""
        if text.strip():
            out.append(DocxParagraph(index=idx, text=text, location="body"))
        idx += 1
    for table in doc.tables:
        for row in table.rows:
            for cell in row.cells:
                for paragraph in cell.paragraphs:
                    text = paragraph.text or ""
                    if text.strip():
                        out.append(DocxParagraph(index=idx, text=text, location="table"))
                    idx += 1
    return out


def extract_docx_plain_text(data: bytes) -> str:
    return "\n".join(p.text for p in extract_docx_paragraphs(data))


@dataclass
class TextMatch:
    found: bool
    resolved_find: str
    paragraph_index: int | None
    context: str


def _context(paragraph: str, start: int, end: int, radius: int = 48) -> str:
    left = max(0, start - radius)
    right = min(len(paragraph), end + radius)
    snippet = paragraph[left:right]
    inner_start = start - left
    inner_end = end - left
    if 0 <= inner_start < inner_end <= len(snippet):
        return f"{snippet[:inner_start]}⟪{snippet[inner_start:inner_end]}⟫{snippet[inner_end:]}"
    return snippet


def locate_text_in_docx(data: bytes, find_text: str) -> TextMatch:
    find_text = (find_text or "").strip()
    if not find_text:
        return TextMatch(False, "", None, "")

    paragraphs = extract_docx_paragraphs(data)
    joined = "\n".join(p.text for p in paragraphs)

    for exact in (find_text, find_text.replace("«", '"').replace("»", '"')):
        if exact in joined:
            for para in paragraphs:
                pos = para.text.find(exact)
                if pos >= 0:
                    return TextMatch(True, exact, para.index, _context(para.text, pos, pos + len(exact)))
            break

    norm_find = normalize_ws(find_text)
    for para in paragraphs:
        norm_para = normalize_ws(para.text)
        pos = norm_para.find(norm_find)
        if pos < 0:
            continue
        resolved = _slice_resolved(para.text, norm_find)
        if resolved:
            pos2 = para.text.find(resolved)
            if pos2 >= 0:
                return TextMatch(True, resolved, para.index, _context(para.text, pos2, pos2 + len(resolved)))

    return TextMatch(False, find_text, None, "")


def _slice_resolved(source: str, norm_find: str) -> str:
    """Best-effort map normalized find back to source substring."""
    if norm_find in source:
        return norm_find
    tokens = norm_find.split(" ")
    if not tokens:
        return ""
    pattern = r"\s*".join(re.escape(token) for token in tokens)
    match = re.search(pattern, source, re.IGNORECASE)
    return match.group(0).strip() if match else ""


def is_boilerplate_span(text: str) -> bool:
    lowered = normalize_ws(text).lower()
    if len(lowered) < 2:
        return True
    blocked = (
        "договор",
        "настоящ",
        "стороны",
        "согласились",
        "республик",
        "законодатель",
        "настоящий договор",
        "условия",
        "обязует",
    )
    if any(word in lowered for word in blocked) and len(lowered) > 40:
        return True
    if _PLACEHOLDER.search(text):
        return True
    return False
