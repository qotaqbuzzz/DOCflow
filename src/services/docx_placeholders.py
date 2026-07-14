"""Insert and highlight docxtpl placeholders in Word (.docx) files."""
from __future__ import annotations

import io
import re
from dataclasses import dataclass
from typing import Iterable

from src.services.docxtpl_context import (
    field_path_to_docxtpl_key,
    field_path_to_docxtpl_key_en,
    placeholder_keys_for_path,
)
from src.services.docx_text_match import locate_text_in_docx
from src.services.legal_templates import extract_docx_placeholder_keys

_PLACEHOLDER = re.compile(r"\{\{\s*([^}]+?)\s*\}\}")
_BLANK = re.compile(r"_{3,}")
_QUOTED_BLANK = re.compile(r"«\s*_+\s*»")
_EMPTY_BOX_MIN = 12
_EMPTY_BOX_MAX = 22
_EMPTY_BOX_CHAR = "▯"
_EMPTY_BOX_FILL_COLOR = "EEEEEE"
_EMPTY_BOX_BORDER_COLOR = "999999"
_EMPTY_BOX_NBSP_WIDTH = 14


def _box_run_rpr(*, filled: bool = False) -> str:
    border = (
        '<w:bdr w:val="solid" w:sz="4" w:space="1" '
        f'w:color="{_EMPTY_BOX_BORDER_COLOR}"/>'
    )
    if filled:
        return (
            "<w:rPr>"
            '<w:shd w:val="clear" w:color="auto" w:fill="F7F7F7"/>'
            f"{border}"
            "</w:rPr>"
        )
    return (
        "<w:rPr>"
        f'<w:shd w:val="clear" w:color="auto" w:fill="{_EMPTY_BOX_FILL_COLOR}"/>'
        '<w:bdr w:val="dashed" w:sz="6" w:space="1" '
        f'w:color="{_EMPTY_BOX_BORDER_COLOR}"/>'
        '<w:color w:val="808080"/>'
        "</w:rPr>"
    )


def _empty_sdt_pr(safe_alias: str, safe_tag: str) -> str:
    return (
        "<w:rPr>"
        f'<w:shd w:val="clear" w:color="auto" w:fill="{_EMPTY_BOX_FILL_COLOR}"/>'
        '<w:bdr w:val="dashed" w:sz="6" w:space="1" '
        f'w:color="{_EMPTY_BOX_BORDER_COLOR}"/>'
        "</w:rPr>"
        f'<w:alias w:val="{safe_alias}"/>'
        f'<w:tag w:val="{safe_tag}"/>'
        "<w:showingPlcHdr/>"
        "<w:text/>"
    )


def empty_placeholder_box(key: str | None = None) -> str:
    """Visible empty fill-in box for unfilled Word placeholders."""
    width = _EMPTY_BOX_MIN
    if key:
        width = max(_EMPTY_BOX_MIN, min(_EMPTY_BOX_MAX, len(key.strip()) + 4))
    return _EMPTY_BOX_CHAR * width


def replace_placeholders_with_boxes(text: str) -> str:
    """Turn ``{{ key }}`` tokens into empty box characters."""
    return _PLACEHOLDER.sub(lambda m: empty_placeholder_box(m.group(1).strip()), text)


_OPF_PLACEHOLDER_KEY_RE = re.compile(r"^ОПФ_", re.IGNORECASE)


def is_opf_placeholder_key(key: str) -> bool:
    return bool(_OPF_PLACEHOLDER_KEY_RE.match((key or "").strip()))


def _sdt_tag_value(sdt_element) -> str:
    from docx.oxml.ns import qn

    for tag_name in ("tag", "alias"):
        el = sdt_element.find(f".//{{http://schemas.openxmlformats.org/wordprocessingml/2006/main}}{tag_name}")
        if el is not None and el.get(qn("w:val")):
            return str(el.get(qn("w:val")))
    return ""


def _strip_opf_placeholder_text(text: str) -> str:
    def repl(match: re.Match[str]) -> str:
        return "" if is_opf_placeholder_key(match.group(1).strip()) else match.group(0)

    cleaned = _PLACEHOLDER.sub(repl, text)
    cleaned = re.sub(r"[ \t]{2,}", " ", cleaned)
    cleaned = re.sub(r" *\n *", "\n", cleaned)
    return cleaned


def remove_opf_placeholders(docx_bytes: bytes) -> bytes:
    """Remove ``{{ ОПФ_* }}`` tokens and OPF content-control boxes from a document."""
    from docx import Document
    from docx.oxml.ns import qn

    doc = Document(io.BytesIO(docx_bytes))
    changed = False

    for paragraph in _iter_body_paragraphs(doc):
        element = paragraph._p
        for child in list(element):
            if child.tag != qn("w:sdt"):
                continue
            tag_val = _sdt_tag_value(child)
            if is_opf_placeholder_key(tag_val) or "опф" in tag_val.lower():
                element.remove(child)
                changed = True

        original = paragraph.text or ""
        cleaned = _strip_opf_placeholder_text(original)
        if cleaned == original:
            continue

        has_sdt = any(child.tag == qn("w:sdt") for child in element)
        if has_sdt:
            for run in paragraph.runs:
                if not run.text:
                    continue
                new_run_text = _strip_opf_placeholder_text(run.text)
                if new_run_text != run.text:
                    run.text = new_run_text
                    changed = True
        else:
            _clear_paragraph_content(paragraph)
            if cleaned.strip():
                paragraph.add_run(cleaned.strip())
            changed = True

    return _save_doc(doc) if changed else docx_bytes

# path -> regexes; group replaced with yellow {{ … }} token
_INLINE_PATH_PATTERNS: dict[str, list[re.Pattern[str]]] = {
    "admin.contract_id": [
        re.compile(r"(ДОГОВОР[^\n]{0,80}?№?\s*)(_+)", re.IGNORECASE),
        re.compile(r"(№\s*)(_+)", re.IGNORECASE),
    ],
    "admin.signing_date": [
        re.compile(r"(«\s*)(_+)(\s*»)"),
        re.compile(r"(г\.\s*)(_+)(\s*«)", re.IGNORECASE),
        re.compile(r"(«\s*)(_+)(\s*»)"),
    ],
    "parties[role=seller].legal_name": [
        re.compile(r"((?:Продавец|Исполнитель|Арендодатель)\s*[:：]\s*)(_+)", re.IGNORECASE),
    ],
    "parties[role=buyer].legal_name": [
        re.compile(
            r"((?:Покупатель|Заказчик|Арендатор|Контрагент)\s*[:：]\s*)(_+)",
            re.IGNORECASE,
        ),
    ],
    "parties[role=seller].signatory_name": [
        re.compile(r"(Продавец\s*[:：]\s*)(_+)", re.IGNORECASE),
        re.compile(r"(Исполнитель\s*[:：]\s*)(_+)", re.IGNORECASE),
    ],
    "parties[role=buyer].signatory_name": [
        re.compile(r"(Покупатель\s*[:：]\s*)(_+)", re.IGNORECASE),
        re.compile(r"(Заказчик\s*[:：]\s*)(_+)", re.IGNORECASE),
    ],
    "financial.total_contract_value": [
        re.compile(r"(Сумм[aа]\s*[:：]?\s*)(_+)", re.IGNORECASE),
        re.compile(r"(стоимость[^\n]{0,40}?)(_+)", re.IGNORECASE),
    ],
    "financial.currency": [
        re.compile(r"(валют[aа]\s*[:：]?\s*)(_+)", re.IGNORECASE),
    ],
    "lifecycle.expiration_date": [
        re.compile(r"(действует\s+до\s+)(_+)", re.IGNORECASE),
        re.compile(r"(срок\s+действия[^\n]{0,30}?)(_+)", re.IGNORECASE),
    ],
    "total_quantity": [
        re.compile(
            r"(Общее\s+количество[^\n]{0,80}?составляет\s+)([\d\s,\.]+)",
            re.IGNORECASE,
        ),
        re.compile(r"(составляет\s+)(_+)", re.IGNORECASE),
    ],
}

_HEADING_AFTER: dict[str, re.Pattern[str]] = {
    "financial.total_contract_value": re.compile(r"^\s*2[\.\)]\s*Стоимость", re.IGNORECASE),
    "financial.payment_terms_text": re.compile(r"^\s*2[\.\)]\s*.*(?:оплат|расч)", re.IGNORECASE),
}


@dataclass
class PlaceholderInsertResult:
    inserted: list[str]
    highlighted: list[str]
    skipped: list[str]
    inline: list[str]
    appended: list[str]


def path_to_placeholder_token(
    path: str,
    *,
    label: str | None = None,
    dataset_id: str | None = "legal_trade_contract",
) -> str:
    key = field_path_to_docxtpl_key(path, label=label, dataset_id=dataset_id)
    return f"{{{{ {key} }}}}"


def _yellow_run(paragraph, text: str):
    from docx.enum.text import WD_COLOR_INDEX

    run = paragraph.add_run(text)
    run.font.highlight_color = WD_COLOR_INDEX.YELLOW
    return run


def _iter_body_paragraphs(doc):
    """Body paragraphs only — skip appendix we added earlier."""
    for paragraph in doc.paragraphs:
        yield paragraph
    for table in doc.tables:
        for row in table.rows:
            for cell in row.cells:
                for paragraph in cell.paragraphs:
                    yield paragraph


def _clear_paragraph_runs(paragraph) -> None:
    for run in paragraph.runs:
        run.text = ""


def _clear_paragraph_content(paragraph) -> None:
    from docx.oxml.ns import qn

    element = paragraph._p
    for child in list(element):
        if child.tag != qn("w:pPr"):
            element.remove(child)


def _escape_xml(text: str) -> str:
    return (
        text.replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
        .replace('"', "&quot;")
    )


def _tag_label(tag: str) -> str:
    return tag.replace("_", " ").strip() or "поле"


def _inline_plain_text_sdt(tag: str, *, value: str | None = None):
    """Word plain-text content control (как «Элемент управления» / вставка поля)."""
    from docx.oxml import parse_xml

    label = _tag_label(tag)
    safe_alias = _escape_xml(label[:60])
    safe_tag = _escape_xml((tag or "поле")[:80])
    if value is not None and str(value).strip():
        inner = (
            "<w:r>"
            f"{_box_run_rpr(filled=True)}"
            f'<w:t xml:space="preserve">{_escape_xml(str(value))}</w:t>'
            "</w:r>"
        )
        sdt_pr = (
            f'<w:alias w:val="{safe_alias}"/>'
            f'<w:tag w:val="{safe_tag}"/>'
            "<w:text/>"
        )
    else:
        box_fill = "\u00a0" * _EMPTY_BOX_NBSP_WIDTH
        inner = (
            "<w:r>"
            f"{_box_run_rpr(filled=False)}"
            f'<w:t xml:space="preserve">{_escape_xml(box_fill)}</w:t>'
            "</w:r>"
        )
        sdt_pr = _empty_sdt_pr(safe_alias, safe_tag)
    return parse_xml(
        '<w:sdt xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
        f"<w:sdtPr>{sdt_pr}</w:sdtPr>"
        f"<w:sdtContent>{inner}</w:sdtContent>"
        "</w:sdt>"
    )


def _dedupe_segment_markers(
    markers: list[tuple[int, int, str, str]],
) -> list[tuple[int, int, str, str]]:
    if not markers:
        return []
    ordered = sorted(markers, key=lambda m: (m[0], -(m[1] - m[0])))
    chosen: list[tuple[int, int, str, str]] = []
    occupied: list[tuple[int, int]] = []
    for marker in ordered:
        start, end, kind, meta = marker
        if any(not (end <= occ_start or start >= occ_end) for occ_start, occ_end in occupied):
            continue
        chosen.append(marker)
        occupied.append((start, end))
    return sorted(chosen, key=lambda m: m[0])


def _segments_for_field_boxes(
    full: str,
    values: list[str],
    key_values: list[tuple[str, str]] | None = None,
) -> list[tuple[str, str, str]]:
    """Split paragraph into text / empty content-control / filled segments."""
    markers: list[tuple[int, int, str, str]] = []
    for match in _PLACEHOLDER.finditer(full):
        key = match.group(1).strip()
        if is_opf_placeholder_key(key):
            continue
        markers.append((match.start(), match.end(), "empty", key))
    if _EMPTY_BOX_CHAR in full:
        for match in re.finditer(rf"{re.escape(_EMPTY_BOX_CHAR)}+", full):
            markers.append((match.start(), match.end(), "empty", "поле"))
    for match in _BLANK.finditer(full):
        markers.append((match.start(), match.end(), "empty", "поле"))
    if key_values:
        for key, val in key_values:
            text_val = str(val).strip()
            if len(text_val) < 2:
                continue
            pos = 0
            while True:
                idx = full.find(text_val, pos)
                if idx < 0:
                    break
                markers.append((idx, idx + len(text_val), "filled", f"{key}\x00{text_val}"))
                pos = idx + max(len(text_val), 1)
    else:
        for val in values:
            pos = 0
            while True:
                idx = full.find(val, pos)
                if idx < 0:
                    break
                markers.append((idx, idx + len(val), "filled", val))
                pos = idx + max(len(val), 1)

    if not markers:
        return [(full, "text", "")] if full else []

    markers = _dedupe_segment_markers(markers)
    parts: list[tuple[str, str, str]] = []
    pos = 0
    for start, end, kind, meta in markers:
        if start > pos:
            parts.append((full[pos:start], "text", ""))
        parts.append((full[start:end], kind, meta))
        pos = end
    if pos < len(full):
        parts.append((full[pos:], "text", ""))
    return parts


def _rewrite_paragraph_field_boxes(
    paragraph,
    full: str,
    values: list[str],
    key_values: list[tuple[str, str]] | None = None,
) -> bool:
    if not full:
        return False
    has_empty = bool(_PLACEHOLDER.search(full) or _BLANK.search(full) or _EMPTY_BOX_CHAR in full)
    has_filled = any(val in full for val in values)
    if not has_empty and not has_filled:
        return False

    segments = _segments_for_field_boxes(full, values, key_values)
    if not segments:
        return False

    _clear_paragraph_content(paragraph)
    for chunk, kind, meta in segments:
        if kind == "text":
            if chunk:
                paragraph.add_run(chunk)
        elif kind == "empty":
            paragraph._p.append(_inline_plain_text_sdt(meta))
        elif kind == "filled":
            if "\x00" in meta:
                key, value = meta.split("\x00", 1)
                paragraph._p.append(_inline_plain_text_sdt(key or "поле", value=value))
            else:
                paragraph._p.append(_inline_plain_text_sdt("поле", value=meta))
    return True


def _fill_paragraph_from_string(paragraph, text: str) -> None:
    """Rewrite paragraph; highlight {{ ... }} segments in yellow."""
    from docx.enum.text import WD_COLOR_INDEX

    _clear_paragraph_runs(paragraph)
    if not text:
        return

    parts: list[tuple[str, bool]] = []
    last = 0
    for match in _PLACEHOLDER.finditer(text):
        if match.start() > last:
            parts.append((text[last:match.start()], False))
        parts.append((match.group(0), True))
        last = match.end()
    if last < len(text):
        parts.append((text[last:], False))

    if not parts:
        paragraph.add_run(text)
        return

    for idx, (chunk, is_ph) in enumerate(parts):
        if not chunk:
            continue
        run = paragraph.add_run(chunk)
        if is_ph:
            run.font.highlight_color = WD_COLOR_INDEX.YELLOW


def _apply_regex_insert(text: str, pattern: re.Pattern[str], token: str) -> str | None:
    def repl(match: re.Match[str]) -> str:
        if match.lastindex and match.lastindex >= 2:
            return match.group(1) + token + (match.group(3) if match.lastindex >= 3 else "")
        return token

    new_text, count = pattern.subn(repl, text, count=1)
    return new_text if count else None


def _replace_first_blank(text: str, token: str) -> str | None:
    for pattern in (_QUOTED_BLANK, _BLANK):
        match = pattern.search(text)
        if match:
            return text[: match.start()] + token + text[match.end() :]
    if not text.strip():
        return token
    return None


def _insert_after_heading(doc, heading: re.Pattern[str], token: str) -> bool:
    paragraphs = list(doc.paragraphs)
    for idx, paragraph in enumerate(paragraphs):
        if not heading.search(paragraph.text or ""):
            continue
        for next_p in paragraphs[idx + 1 : idx + 4]:
            candidate = _replace_first_blank(next_p.text or "", token)
            if candidate is not None:
                _fill_paragraph_from_string(next_p, candidate)
                return True
            if not (next_p.text or "").strip():
                _fill_paragraph_from_string(next_p, token)
                return True
    return False


def _insert_path_inline(doc, path: str, *, dataset_id: str | None = "legal_trade_contract", label: str | None = None) -> bool:
    token = path_to_placeholder_token(path, label=label, dataset_id=dataset_id)

    for pattern in _INLINE_PATH_PATTERNS.get(path, []):
        for paragraph in _iter_body_paragraphs(doc):
            text = paragraph.text or ""
            new_text = _apply_regex_insert(text, pattern, token)
            if new_text and new_text != text:
                _fill_paragraph_from_string(paragraph, new_text)
                return True

    heading = _HEADING_AFTER.get(path)
    if heading and _insert_after_heading(doc, heading, token):
        return True

    return False


def _insert_next_blank(doc, path: str, *, dataset_id: str | None = "legal_trade_contract", label: str | None = None) -> bool:
    token = path_to_placeholder_token(path, label=label, dataset_id=dataset_id)
    for paragraph in _iter_body_paragraphs(doc):
        text = paragraph.text or ""
        new_text = _replace_first_blank(text, token)
        if new_text and new_text != text:
            _fill_paragraph_from_string(paragraph, new_text)
            return True
    return False


def replace_text_with_placeholders(
    docx_bytes: bytes,
    replacements: Iterable[tuple[str, str]],
    *,
    dataset_id: str | None = "legal_trade_contract",
    labels: dict[str, str] | None = None,
) -> tuple[bytes, list[str], list[str]]:
    """Replace concrete text spans in the document with yellow docxtpl placeholders."""
    from docx import Document

    items = sorted(replacements, key=lambda pair: len(pair[1]), reverse=True)
    if not items:
        return docx_bytes, [], []

    doc = Document(io.BytesIO(docx_bytes))
    existing = set(extract_docx_placeholder_keys(docx_bytes))
    inserted: list[str] = []
    failed: list[str] = []

    labels = labels or {}
    for path, find_text in items:
        keys = placeholder_keys_for_path(path, label=labels.get(path), dataset_id=dataset_id)
        if any(k in existing for k in keys) or not find_text:
            continue
        token = path_to_placeholder_token(path, label=labels.get(path), dataset_id=dataset_id)
        match = locate_text_in_docx(docx_bytes, find_text)
        needle = match.resolved_find if match.found else find_text
        replaced = False
        for paragraph in _iter_body_paragraphs(doc):
            text = paragraph.text or ""
            if needle not in text or token in text:
                continue
            new_text = text.replace(needle, token, 1)
            if new_text != text:
                _fill_paragraph_from_string(paragraph, new_text)
                inserted.append(keys[0])
                existing.update(keys)
                replaced = True
                docx_bytes = _save_doc(doc)
                break
        if not replaced:
            failed.append(keys[0])

    buffer = io.BytesIO()
    doc.save(buffer)
    return buffer.getvalue(), inserted, failed


def _save_doc(doc) -> bytes:
    buffer = io.BytesIO()
    doc.save(buffer)
    return buffer.getvalue()


_DEPRECATED_PLACEHOLDER_KEYS = frozenset({"content"})
_ORPHAN_STANDALONE_KEYS = frozenset({"вид_документа", "admin_document_kind"})
_PARTY_PATH = re.compile(r"^parties\[role=(\w+)\]\.(.+)$")


def build_legacy_placeholder_key_map(dataset_id: str = "legal_trade_contract") -> dict[str, str]:
    """Map legacy EN / dotted placeholder keys to canonical RU docxtpl keys."""
    from src.services.docx_placeholder_scanner import build_field_catalog

    mapping: dict[str, str] = {}
    for item in build_field_catalog(dataset_id):
        path = item["path"]
        label = item["label"]
        ru_key = field_path_to_docxtpl_key(path, label=label, dataset_id=dataset_id)
        candidates = set(placeholder_keys_for_path(path, label=label, dataset_id=dataset_id))
        candidates.add(field_path_to_docxtpl_key_en(path))
        candidates.add(path.replace(".", "_"))
        party_match = _PARTY_PATH.match(path)
        if party_match:
            role, rest = party_match.group(1), party_match.group(2).replace(".", "_")
            candidates.update(
                {
                    f"party_{role}_{rest}",
                    f"parties_{role}_{rest}",
                    f"parties_role_{role}_{rest}",
                }
            )
        for key in candidates:
            if key and key != ru_key:
                mapping[key] = ru_key
    for deprecated in _DEPRECATED_PLACEHOLDER_KEYS:
        mapping[deprecated] = ""
    for key in ("ОПФ_продавца", "ОПФ_покупателя", "опф_продавца", "опф_покупателя"):
        mapping[key] = ""
    return mapping


def normalize_docx_placeholder_keys(
    docx_bytes: bytes,
    *,
    dataset_id: str = "legal_trade_contract",
) -> tuple[bytes, list[str], list[str]]:
    """Rewrite legacy placeholder keys to RU keys and drop deprecated tokens."""
    from docx import Document

    key_map = build_legacy_placeholder_key_map(dataset_id)
    existing = set(extract_docx_placeholder_keys(docx_bytes))
    needs_rename = any(key in key_map for key in existing)
    needs_orphan_cleanup = any(
        key in existing or key.replace("_", " ") in existing
        for key in _ORPHAN_STANDALONE_KEYS
    )
    needs_opf_cleanup = any(is_opf_placeholder_key(key) for key in existing)
    if not needs_rename and not needs_orphan_cleanup and not needs_opf_cleanup:
        return docx_bytes, [], []

    doc = Document(io.BytesIO(docx_bytes))
    renamed: list[str] = []
    removed: list[str] = []

    if needs_rename:
        for paragraph in _iter_body_paragraphs(doc):
            text = paragraph.text or ""
            if not text.strip():
                continue
            new_text = text
            for match in _PLACEHOLDER.finditer(text):
                raw_key = match.group(1).strip().replace(".", "_").replace(" ", "_")
                target = key_map.get(raw_key)
                if target is None:
                    continue
                old_token = match.group(0)
                if target == "":
                    new_text = new_text.replace(old_token, "", 1)
                    removed.append(raw_key)
                else:
                    new_text = new_text.replace(old_token, f"{{{{ {target} }}}}", 1)
                    renamed.append(f"{raw_key}->{target}")
            cleaned = re.sub(r"\s{2,}", " ", new_text).strip()
            if cleaned == text.strip():
                continue
            if not cleaned:
                _clear_paragraph_runs(paragraph)
                continue
            if any(
                re.fullmatch(rf"\{{\{{\s*{re.escape(key)}\s*\}}\}}", cleaned, re.IGNORECASE)
                for key in _ORPHAN_STANDALONE_KEYS
            ):
                _clear_paragraph_runs(paragraph)
                removed.append(cleaned)
                continue
            _fill_paragraph_from_string(paragraph, cleaned)

    for paragraph in _iter_body_paragraphs(doc):
        text = (paragraph.text or "").strip()
        if not text:
            continue
        if any(
            re.fullmatch(rf"\{{\{{\s*{re.escape(key)}\s*\}}\}}", text, re.IGNORECASE)
            for key in _ORPHAN_STANDALONE_KEYS
        ):
            _clear_paragraph_runs(paragraph)
            removed.append(text)

    return _save_doc(doc), list(dict.fromkeys(renamed)), list(dict.fromkeys(removed))


def insert_placeholders_inline(
    docx_bytes: bytes,
    items: Iterable[tuple[str, str | None]],
    *,
    dataset_id: str | None = "legal_trade_contract",
) -> tuple[bytes, list[str]]:
    """Insert yellow placeholders into contract body (blanks, labels, headings)."""
    from docx import Document

    doc = Document(io.BytesIO(docx_bytes))
    existing = set(extract_docx_placeholder_keys(docx_bytes))
    inserted: list[str] = []

    for path, label in items:
        keys = placeholder_keys_for_path(path, label=label, dataset_id=dataset_id)
        if any(k in existing for k in keys):
            continue
        if _insert_path_inline(doc, path, dataset_id=dataset_id, label=label) or _insert_next_blank(
            doc, path, dataset_id=dataset_id, label=label,
        ):
            inserted.append(keys[0])
            existing.update(keys)

    buffer = io.BytesIO()
    doc.save(buffer)
    return buffer.getvalue(), inserted


def _merge_spans(spans: list[tuple[int, int]]) -> list[tuple[int, int]]:
    if not spans:
        return []
    ordered = sorted(spans)
    merged: list[tuple[int, int]] = [ordered[0]]
    for start, end in ordered[1:]:
        last_start, last_end = merged[-1]
        if start <= last_end:
            merged[-1] = (last_start, max(last_end, end))
        else:
            merged.append((start, end))
    return merged


def _highlight_spans_in_paragraph(paragraph, full: str, spans: list[tuple[int, int]]) -> None:
    from docx.enum.text import WD_COLOR_INDEX

    _clear_paragraph_runs(paragraph)
    if not full:
        return
    if not spans:
        paragraph.add_run(full)
        return

    pos = 0
    for start, end in _merge_spans(spans):
        if pos < start:
            paragraph.add_run(full[pos:start])
        run = paragraph.add_run(full[start:end])
        run.font.highlight_color = WD_COLOR_INDEX.YELLOW
        pos = end
    if pos < len(full):
        paragraph.add_run(full[pos:])


def highlight_text_spans(docx_bytes: bytes, texts: Iterable[str]) -> tuple[bytes, list[str]]:
    """Apply yellow highlight to literal text spans without replacing them."""
    from docx import Document

    needles = sorted({t.strip() for t in texts if t and len(t.strip()) >= 2}, key=len, reverse=True)
    if not needles:
        return docx_bytes, []

    doc = Document(io.BytesIO(docx_bytes))
    highlighted: list[str] = []

    for paragraph in _iter_body_paragraphs(doc):
        full = paragraph.text or ""
        if not full:
            continue
        spans: list[tuple[int, int]] = []
        for needle in needles:
            start = 0
            while True:
                idx = full.find(needle, start)
                if idx == -1:
                    break
                spans.append((idx, idx + len(needle)))
                if needle not in highlighted:
                    highlighted.append(needle)
                start = idx + max(len(needle), 1)
        if spans:
            _highlight_spans_in_paragraph(paragraph, full, spans)

    buffer = io.BytesIO()
    doc.save(buffer)
    return buffer.getvalue(), highlighted


def apply_field_highlight_boxes(
    docx_bytes: bytes,
    *,
    field_values: list[str] | None = None,
    field_key_values: list[tuple[str, str]] | None = None,
) -> bytes:
    """Replace empty placeholders with Word content controls; highlight filled values."""
    from docx import Document

    key_values = list(field_key_values or [])
    if not key_values and field_values:
        key_values = [("поле", v) for v in field_values]
    values = sorted(
        {str(v).strip() for _, v in key_values if v and len(str(v).strip()) >= 2},
        key=len,
        reverse=True,
    )
    doc = Document(io.BytesIO(docx_bytes))

    for paragraph in _iter_body_paragraphs(doc):
        full = paragraph.text or ""
        _rewrite_paragraph_field_boxes(paragraph, full, values, key_values or None)

    return _save_doc(doc)


def highlight_placeholder_runs(docx_bytes: bytes) -> tuple[bytes, list[str]]:
    """Apply yellow highlight to all {{ ... }} tokens in the document."""
    from docx import Document

    doc = Document(io.BytesIO(docx_bytes))
    highlighted: list[str] = []

    for paragraph in _iter_body_paragraphs(doc):
        full = paragraph.text or ""
        if not _PLACEHOLDER.search(full):
            continue
        for match in _PLACEHOLDER.finditer(full):
            highlighted.append(match.group(1).strip())
        _fill_paragraph_from_string(paragraph, full)

    buffer = io.BytesIO()
    doc.save(buffer)
    return buffer.getvalue(), highlighted


def insert_placeholder_lines(
    docx_bytes: bytes,
    items: Iterable[tuple[str, str | None]],
    *,
    section_title: str = "Плейсхолдеры автозаполнения",
    dataset_id: str | None = "legal_trade_contract",
) -> tuple[bytes, list[str]]:
    """Append labeled placeholder lines (fallback when inline insert fails)."""
    from docx import Document

    doc = Document(io.BytesIO(docx_bytes))
    existing = set(extract_docx_placeholder_keys(docx_bytes))
    inserted: list[str] = []

    doc.add_paragraph("")
    title = doc.add_paragraph(section_title)
    if title.runs:
        title.runs[0].bold = True

    for path, label in items:
        token = path_to_placeholder_token(path, label=label, dataset_id=dataset_id)
        keys = placeholder_keys_for_path(path, label=label, dataset_id=dataset_id)
        if any(k in existing for k in keys):
            continue
        paragraph = doc.add_paragraph()
        prefix = f"{label}: " if label else ""
        if prefix:
            paragraph.add_run(prefix)
        _yellow_run(paragraph, token)
        inserted.append(keys[0])
        existing.update(keys)

    buffer = io.BytesIO()
    doc.save(buffer)
    return buffer.getvalue(), inserted


def apply_placeholder_operations(
    docx_bytes: bytes,
    *,
    paths: list[str] | None = None,
    labels: dict[str, str] | None = None,
    highlight_existing: bool = True,
    inline: bool = True,
    append_fallback: bool = False,
    dataset_id: str | None = "legal_trade_contract",
) -> tuple[bytes, PlaceholderInsertResult]:
    labels = labels or {}
    data = docx_bytes
    result = PlaceholderInsertResult(inserted=[], highlighted=[], skipped=[], inline=[], appended=[])

    if highlight_existing:
        data, highlighted = highlight_placeholder_runs(data)
        result.highlighted = list(dict.fromkeys(highlighted))

    if paths:
        existing = set(extract_docx_placeholder_keys(data))
        to_insert: list[tuple[str, str | None]] = []
        for path in paths:
            keys = placeholder_keys_for_path(path, label=labels.get(path), dataset_id=dataset_id)
            if any(k in existing for k in keys):
                result.skipped.extend(keys)
                continue
            to_insert.append((path, labels.get(path)))

        if inline and to_insert:
            data, inline_keys = insert_placeholders_inline(data, to_insert, dataset_id=dataset_id)
            result.inline.extend(inline_keys)
            result.inserted.extend(inline_keys)
            to_insert = [
                (p, lbl)
                for p, lbl in to_insert
                if not any(k in inline_keys for k in placeholder_keys_for_path(p, label=lbl, dataset_id=dataset_id))
            ]

        if append_fallback and to_insert:
            data, appended = insert_placeholder_lines(data, to_insert, dataset_id=dataset_id)
            result.appended.extend(appended)
            result.inserted.extend(appended)

    if result.inserted or result.highlighted:
        return data, result
    return docx_bytes, result


def _sdt_plain_text(sdt_element) -> str:
    from docx.oxml.ns import qn

    parts: list[str] = []
    for node in sdt_element.iter(qn("w:t")):
        if node.text:
            parts.append(node.text)
    return "".join(parts)


def _normalize_sdt_text(text: str) -> str:
    cleaned = (text or "").replace("\u00a0", " ").replace(_EMPTY_BOX_CHAR, " ")
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    return cleaned


def _normalize_placeholder_key(key: str) -> str:
    text = (key or "").strip().lower().replace("ё", "е")
    text = re.sub(r"[^\w\s]", " ", text)
    return re.sub(r"\s+", "_", text.strip())


def _build_normalized_key_map(key_to_path: dict[str, str]) -> dict[str, str]:
    norm: dict[str, str] = {}
    for key, path in key_to_path.items():
        norm[key] = path
        norm[_normalize_placeholder_key(key)] = path
        norm[_tag_label(key)] = path
        norm[_normalize_placeholder_key(_tag_label(key))] = path
    return norm


def _resolve_path_for_sdt_key(
    tag: str,
    key_to_path: dict[str, str],
    norm_key_to_path: dict[str, str],
) -> str | None:
    for candidate in (tag, _normalize_placeholder_key(tag), _tag_label(tag)):
        if not candidate or candidate == "поле":
            continue
        path = key_to_path.get(candidate) or norm_key_to_path.get(_normalize_placeholder_key(candidate))
        if path:
            return path
    return None


def _scalar_paths_for_dataset(dataset_id: str) -> list[str]:
    from src.services.docx_placeholder_scanner import build_field_catalog

    return [item["path"] for item in build_field_catalog(dataset_id)]


def _path_position_in_doc(doc, base_fields: dict, path: str) -> int:
    parts: list[str] = []
    for paragraph in _iter_body_paragraphs(doc):
        text = paragraph.text or ""
        if text:
            parts.append(text)
    doc_text = "\n".join(parts)
    from src.services.extraction_datasets import resolve_field_path

    val = resolve_field_path(base_fields, path)
    if val is None:
        return 10**9
    needle = str(val).strip()
    if not needle:
        return 10**9
    idx = doc_text.find(needle)
    return idx if idx >= 0 else 10**9


def _assign_legacy_sdts(
    legacy_items: list[tuple[object, str]],
    *,
    base_fields: dict,
    result: dict,
    doc,
    dataset_id: str,
    assigned_paths: set[str],
) -> None:
    from src.services.extraction_datasets import assign_field_path, resolve_field_path

    if not legacy_items:
        return

    paths = _scalar_paths_for_dataset(dataset_id)
    pending_sdts: list[tuple[object, str]] = []

    for sdt, text in legacy_items:
        if not text:
            continue
        exact_matches = [
            path
            for path in paths
            if path not in assigned_paths
            and str(resolve_field_path(base_fields, path) or "").strip() == text
        ]
        if len(exact_matches) == 1:
            assign_field_path(result, exact_matches[0], text)
            assigned_paths.add(exact_matches[0])
            continue
        pending_sdts.append((sdt, text))

    if not pending_sdts:
        return

    remaining_paths = [path for path in paths if path not in assigned_paths]
    remaining_paths.sort(key=lambda path: _path_position_in_doc(doc, base_fields, path))
    for (_, text), path in zip(pending_sdts, remaining_paths):
        if not path or not text:
            continue
        assign_field_path(result, path, text)
        assigned_paths.add(path)


def _iter_sdt_elements(doc):
    from docx.oxml.ns import qn

    for paragraph in _iter_body_paragraphs(doc):
        for sdt in paragraph._p.iter(qn("w:sdt")):
            yield sdt


def extract_fields_from_docx_bytes(
    docx_bytes: bytes,
    base_fields: dict,
    dataset_id: str | None,
) -> dict:
    """Read content-control values from a rendered contract DOCX back into fields_json."""
    from docx import Document
    from src.services.docxtpl_context import build_docxtpl_key_to_path_map
    from src.services.extraction_datasets import assign_field_path

    result = dict(base_fields or {})
    if not dataset_id:
        return result

    key_to_path = build_docxtpl_key_to_path_map(dataset_id)
    norm_key_to_path = _build_normalized_key_map(key_to_path)
    doc = Document(io.BytesIO(docx_bytes))
    assigned_paths: set[str] = set()
    legacy_items: list[tuple[object, str]] = []

    for sdt in _iter_sdt_elements(doc):
        tag = _sdt_tag_value(sdt).strip()
        text_val = _normalize_sdt_text(_sdt_plain_text(sdt))
        if not text_val:
            continue
        path = _resolve_path_for_sdt_key(tag, key_to_path, norm_key_to_path)
        if path:
            assign_field_path(result, path, text_val)
            assigned_paths.add(path)
            continue
        if not tag or tag == "поле":
            legacy_items.append((sdt, text_val))

    _assign_legacy_sdts(
        legacy_items,
        base_fields=base_fields,
        result=result,
        doc=doc,
        dataset_id=dataset_id,
        assigned_paths=assigned_paths,
    )

    return result
