"""Scan contract .docx text and map concrete values to dataset field placeholders."""
from __future__ import annotations

import json
import logging
import re
from dataclasses import asdict, dataclass
from typing import Any

from src.config import settings
from src.services.docx_text_match import (
    extract_docx_plain_text,
    is_boilerplate_span,
    locate_text_in_docx,
    normalize_ws,
)
from src.services.docxtpl_context import field_path_to_docxtpl_key, placeholder_keys_for_path
from src.services.extraction_datasets import load_dataset
from src.services.legal_templates import extract_docx_placeholder_keys

logger = logging.getLogger(__name__)

_RU_MONTHS = (
    r"января|февраля|марта|апреля|мая|июня|июля|августа|сентября|"
    r"октября|ноября|декабря"
)
_INCOTERMS = frozenset(
    "EXW FCA FAS FOB CFR CIF CPT CIP DAP DPU DDP DAT".split(),
)
_BIN_RE = re.compile(r"^\d{12}$")
_IBAN_RE = re.compile(r"^KZ[\d\sA-Z]{16,}", re.IGNORECASE)
_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
_VAT_RE = re.compile(r"^\d{1,2}\s*%$")
_AMOUNT_RE = re.compile(
    r"^(?:USD|EUR|KZT|US\$|\$|₸)?\s*[\d\s]+(?:[,.]\d{1,2})?(?:\s*(?:USD|EUR|KZT|тенге))?$",
    re.IGNORECASE,
)
_LABEL_NOISE = re.compile(
    r"^(?:бин|bin|email|e-mail|e\s*mail|тел\.?|iban|р/?\s*с\.?|"
    r"индекс|банковские\s+реквизиты|юридический\s+адрес|адрес)[\s.:]*$",
    re.IGNORECASE,
)
_DOC_KIND_BLOCK = re.compile(
    r"^договор\s+(?:купли|поставки|оказания|аренды|подряда|услуг)",
    re.IGNORECASE,
)


@dataclass
class PlaceholderSuggestion:
    path: str
    label: str
    key: str
    find: str
    resolved_find: str
    context: str
    status: str  # match | missing_text | already | invalid
    source: str  # rules | llm | manual
    confidence: float

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


def build_field_catalog(dataset_id: str) -> list[dict[str, str]]:
    try:
        spec = load_dataset(dataset_id)
    except FileNotFoundError:
        return []
    catalog: list[dict[str, str]] = []
    for section in spec.get("sections", []):
        for field in section.get("fields", []):
            path = field.get("path")
            if not path or str(path).startswith("_"):
                continue
            catalog.append({
                "path": path,
                "label": field.get("label") or path,
                "key": field_path_to_docxtpl_key(path, label=field.get("label"), dataset_id=dataset_id),
                "priority": field.get("priority") or "optional",
            })
    return catalog


def _labels_map(dataset_id: str) -> dict[str, str]:
    return {item["path"]: item["label"] for item in build_field_catalog(dataset_id)}


def _label_variants(label: str) -> set[str]:
    base = normalize_ws(label).lower()
    variants = {base}
    if ":" in base:
        variants.add(base.rstrip(":").strip())
    return variants


def validate_find_for_path(
    path: str,
    find: str,
    *,
    labels: dict[str, str] | None = None,
) -> bool:
    """Reject label-only spans and values that do not match the field semantics."""
    find = (find or "").strip()
    if len(find) < 2:
        return False
    if find.endswith(":") or find.endswith("："):
        return False
    if _LABEL_NOISE.match(find):
        return False
    if is_boilerplate_span(find):
        return False

    lowered = normalize_ws(find).lower()
    if labels:
        label = labels.get(path, "")
        if lowered in _label_variants(label):
            return False
        for other_path, other_label in labels.items():
            if other_path != path and lowered in _label_variants(other_label):
                return False

    if path.endswith(".bin"):
        compact = re.sub(r"\s+", "", find)
        if compact.upper().startswith("KZ"):
            return False
        digits = re.sub(r"\D", "", find)
        return bool(_BIN_RE.match(digits))

    if path.endswith(".bank_account"):
        compact = find.replace(" ", "")
        return bool(_IBAN_RE.match(compact) or (len(re.sub(r"\D", "", find)) >= 16))

    if path.endswith(".contact_email"):
        return bool(_EMAIL_RE.match(find))

    if path.endswith(".bank_name"):
        return len(find) >= 6 and not _LABEL_NOISE.match(find)

    if path.endswith(".address"):
        if lowered.startswith("индекс") and len(find) < 24:
            return False
        return len(find) >= 8

    if path == "admin.document_kind":
        return not _DOC_KIND_BLOCK.match(lowered)

    if path == "financial.incoterms":
        token = re.sub(r"[^A-Za-z]", "", find).upper()
        return token in _INCOTERMS

    if path == "financial.currency":
        token = find.strip().upper()
        if token in {"KZT", "USD", "EUR", "RUB", "GBP", "CNY"}:
            return True
        return lowered not in {"тенге", "тенг", "доллар", "долларов", "евро", "рубль", "руб"}

    if path == "financial.vat_rate":
        return bool(_VAT_RE.match(find.replace(" ", "")))

    if path == "financial.total_contract_value":
        if len(find) > 48 or "(" in find:
            return False
        return bool(_AMOUNT_RE.match(find.replace("\u00a0", " ")))

    if path in ("total_quantity",) or path.endswith(".quantity"):
        cleaned = find.replace("\u00a0", " ").strip()
        if len(cleaned) > 24 or "(" in cleaned:
            return False
        return bool(re.search(r"\d", cleaned))

    if path.endswith(".signatory_name"):
        return 4 <= len(find) <= 80 and not find.isdigit()

    if path.endswith(".legal_name"):
        return len(find) >= 4 and any(ch.isalpha() for ch in find)

    return len(find) >= 3


def _add(
    out: list[tuple[str, str, str, float]],
    seen_paths: set[str],
    existing_keys: set[str],
    path: str,
    find: str | None,
    source: str,
    confidence: float,
    *,
    labels: dict[str, str] | None = None,
    dataset_id: str = "legal_trade_contract",
) -> None:
    if not find or len(find.strip()) < 2:
        return
    find = find.strip()
    if not validate_find_for_path(path, find, labels=labels):
        return
    key = field_path_to_docxtpl_key(path, dataset_id=dataset_id)
    if key in existing_keys or path in seen_paths:
        return
    seen_paths.add(path)
    out.append((path, find, source, confidence))


def scan_replacements_rules(
    text: str,
    *,
    existing_keys: set[str],
) -> list[tuple[str, str, str, float]]:
    """Rule-based: find example values in contract text to replace with placeholders."""
    if not text.strip():
        return []

    out: list[tuple[str, str, str, float]] = []
    seen: set[str] = set()

    contract_pat = re.compile(
        r"(?:ДОГОВОР|КОНТРАКТ|Contract)[^\n]{0,80}?№\s*([^\n,«»]+?)(?:\s+от|\s*$|\n)",
        re.IGNORECASE,
    )
    match = contract_pat.search(text)
    if match:
        value = match.group(1).strip()
        if len(value) >= 2 and not value.startswith("_"):
            _add(out, seen, existing_keys, "admin.contract_id", value, "rules", 0.92)

    quoted_date = re.search(
        rf"[«\"](\d{{1,2}})[»\"]\s+({_RU_MONTHS})\s+(\d{{4}})(?:\s+г\.?)?",
        text,
        re.IGNORECASE,
    )
    if quoted_date:
        _add(out, seen, existing_keys, "admin.signing_date", quoted_date.group(0).strip(), "rules", 0.9)

    dotted_after_ot = re.search(r"\bот\s+(\d{2}\.\d{2}\.\d{4})\b", text, re.IGNORECASE)
    if dotted_after_ot and "admin.signing_date" not in seen:
        _add(out, seen, existing_keys, "admin.signing_date", dotted_after_ot.group(1), "rules", 0.85)

    city_date = re.search(
        rf"(?:г\.\s*)?(?:Алматы|Астана|Нур-Султан)[^\n]{{0,40}}[«\"](\d{{1,2}})[»\"]\s+({_RU_MONTHS})\s+(\d{{4}})",
        text,
        re.IGNORECASE,
    )
    if city_date and "admin.signing_date" not in seen:
        _add(out, seen, existing_keys, "admin.signing_date", city_date.group(0).strip(), "rules", 0.88)

    for role, label_pat in (
        ("seller", r"Продавец|Исполнитель|Арендодатель|Supplier|Seller"),
        ("buyer", r"Покупатель|Заказчик|Арендатор|Buyer|Customer"),
    ):
        name_pat = re.compile(
            rf"(?:{label_pat})\s*[:：]\s*([^\n]{{3,120}}?)(?:\s*\n|\s*БИН|\s*BIN|\s*ИИН|$)",
            re.IGNORECASE,
        )
        name_match = name_pat.search(text)
        if name_match:
            name = name_match.group(1).strip().rstrip(",.;")
            if len(name) >= 3 and not name.startswith("_"):
                _add(out, seen, existing_keys, f"parties[role={role}].legal_name", name, "rules", 0.9)

        block_pat = re.compile(
            rf"(?:{label_pat})[^\n]{{0,160}}?(?:БИН|BIN)\s*[:.]?\s*(\d{{12}})",
            re.IGNORECASE | re.DOTALL,
        )
        block = block_pat.search(text)
        if block:
            _add(out, seen, existing_keys, f"parties[role={role}].bin", block.group(1), "rules", 0.88)

    amount = re.search(
        r"(?:Сумм[aа]|стоимость|Total|Contract value)[^\n]{0,40}[:.]?\s*"
        r"((?:USD|EUR|KZT|US\$|\$)?\s*[\d\s]+(?:[,.]\d{2})?(?:\s*\([^)]+\))?)",
        text,
        re.IGNORECASE,
    )
    if amount:
        val = amount.group(1).strip()
        if re.search(r"\d", val):
            _add(out, seen, existing_keys, "financial.total_contract_value", val, "rules", 0.85)

    currency = re.search(
        r"(?:валют[aа]|currency)\s*[:.]?\s*(KZT|USD|EUR|тенге|доллар)",
        text,
        re.IGNORECASE,
    )
    if currency:
        _add(out, seen, existing_keys, "financial.currency", currency.group(1), "rules", 0.8)

    exp = re.search(
        r"(?:действует\s+до|valid\s+until|срок\s+действия[^\n]{0,30}?)\s*(\d{2}\.\d{2}\.\d{4})",
        text,
        re.IGNORECASE,
    )
    if exp:
        _add(out, seen, existing_keys, "lifecycle.expiration_date", exp.group(1), "rules", 0.88)

    qty_total = re.search(
        r"Общее\s+количество[^\n]{0,80}?составляет\s+([\d\s,\.]+)",
        text,
        re.IGNORECASE,
    )
    if qty_total:
        val = qty_total.group(1).strip().rstrip(",.")
        if re.search(r"\d", val):
            _add(out, seen, existing_keys, "total_quantity", val, "rules", 0.9)

    qty_tons = re.search(
        r"([\d][\d\s,\.]{0,18})\s*(?:\([^)]{0,160}\)\s*)?метрических\s+тонн",
        text,
        re.IGNORECASE,
    )
    if qty_tons and "total_quantity" not in seen:
        _add(out, seen, existing_keys, "total_quantity", qty_tons.group(1).strip(), "rules", 0.86)

    return out


def _build_llm_prompt(text: str, catalog: list[dict[str, str]]) -> str:
    fields_json = json.dumps(
        [{"path": f["path"], "label": f["label"], "key": f["key"]} for f in catalog[:40]],
        ensure_ascii=False,
        indent=2,
    )
    return (
        "You are a legal contract template bot for Kazakhstan trade contracts.\n"
        "Read the contract text and identify concrete example values that should become "
        "docxtpl placeholders when creating a reusable Word template.\n\n"
        "Return ONLY valid JSON:\n"
        '{"replacements":[{"path":"admin.contract_id","find":"45/2024","confidence":0.95}]}\n\n'
        "Rules:\n"
        "- `path` must be one of the known field paths below.\n"
        "- `find` must be an EXACT substring copied from the contract text (same spelling/case).\n"
        "- Replace party names, BINs, dates, amounts, contract numbers — not boilerplate legal phrases.\n"
        "- One entry per path maximum; skip fields already obvious as template blanks (____).\n"
        "- Do not invent values; if unsure, omit the entry.\n"
        "- Prefer shorter precise spans (company name only, date only, number only).\n"
        "- Never return entire paragraphs or sentences with legal boilerplate.\n"
        "- BIN fields: exactly 12 digits (no spaces in IBAN, no bank account numbers).\n"
        "- bank_account: IBAN starting with KZ, not BIN.\n"
        "- incoterms: only standard codes (FCA, FOB, DAP, CPT, EXW, …), never location or product names.\n"
        "- currency: ISO code (KZT, USD, EUR) only — not the word «тенге».\n"
        "- Never use field labels as find (e.g. «БИН», «e-mail:», «Банковские реквизиты»).\n"
        "- document_kind: not the contract title line.\n\n"
        f"Known fields:\n{fields_json}\n\n"
        f"Contract text:\n{text[: settings.llm_max_input_chars]}"
    )


def scan_replacements_llm(
    text: str,
    catalog: list[dict[str, str]],
    *,
    existing_keys: set[str],
    allow_cloud: bool = False,
    labels: dict[str, str] | None = None,
    dataset_id: str = "legal_trade_contract",
) -> list[tuple[str, str, str, float]]:
    if not text.strip() or not catalog:
        return []

    from src.services.llm import llm_client

    use_cloud = allow_cloud and settings.allow_cloud_llm
    if not use_cloud and settings.llm_api_key:
        host = settings.llm_api_url.lower()
        if "localhost" not in host and "127.0.0.1" not in host:
            use_cloud = True

    prompt = _build_llm_prompt(text, catalog)
    try:
        raw = llm_client._call_llm(prompt, timeout=settings.llm_agent_timeout_seconds)
        parsed = llm_client._parse_response(raw, {"type": "object"})
    except Exception as exc:
        logger.warning("placeholder LLM scan failed: %s", exc)
        return []

    allowed_paths = {f["path"] for f in catalog}
    out: list[tuple[str, str, str, float]] = []
    seen: set[str] = set()
    for item in parsed.get("replacements") or []:
        if not isinstance(item, dict):
            continue
        path = item.get("path")
        find = item.get("find")
        confidence = float(item.get("confidence") or 0.7)
        if path not in allowed_paths or not isinstance(find, str):
            continue
        if find not in text and normalize_ws(find) not in normalize_ws(text):
            continue
        _add(out, seen, existing_keys, path, find, "llm", confidence, labels=labels, dataset_id=dataset_id)
    return out


def _enrich_suggestion(
    docx_bytes: bytes,
    path: str,
    find: str,
    label: str,
    source: str,
    confidence: float,
    existing_keys: set[str],
    dataset_id: str,
) -> PlaceholderSuggestion:
    key = field_path_to_docxtpl_key(path, label=label, dataset_id=dataset_id)
    if key in existing_keys:
        return PlaceholderSuggestion(
            path=path,
            label=label,
            key=key,
            find=find,
            resolved_find="",
            context="",
            status="already",
            source=source,
            confidence=confidence,
        )
    if is_boilerplate_span(find):
        return PlaceholderSuggestion(
            path=path,
            label=label,
            key=key,
            find=find,
            resolved_find="",
            context="",
            status="invalid",
            source=source,
            confidence=confidence,
        )
    if not validate_find_for_path(path, find, labels=_labels_map(dataset_id)):
        return PlaceholderSuggestion(
            path=path,
            label=label,
            key=key,
            find=find,
            resolved_find="",
            context="",
            status="invalid",
            source=source,
            confidence=confidence,
        )
    match = locate_text_in_docx(docx_bytes, find)
    return PlaceholderSuggestion(
        path=path,
        label=label,
        key=key,
        find=find,
        resolved_find=match.resolved_find if match.found else find,
        context=match.context,
        status="match" if match.found else "missing_text",
        source=source,
        confidence=confidence if match.found else min(confidence, 0.4),
    )


def build_placeholder_suggestions(
    docx_bytes: bytes,
    dataset_id: str,
    *,
    allow_cloud: bool = False,
    use_llm: bool = True,
) -> tuple[list[PlaceholderSuggestion], dict[str, Any]]:
    """Scan docx and return validated suggestions with match status per paragraph."""
    existing = set(extract_docx_placeholder_keys(docx_bytes))
    text = extract_docx_plain_text(docx_bytes)
    catalog = build_field_catalog(dataset_id)
    labels = _labels_map(dataset_id)

    labels = _labels_map(dataset_id)

    rules = scan_replacements_rules(text, existing_keys=existing)
    llm: list[tuple[str, str, str, float]] = []
    if use_llm and settings.use_llm_extraction:
        llm = scan_replacements_llm(
            text,
            catalog,
            existing_keys=existing | {field_path_to_docxtpl_key(p, dataset_id=dataset_id) for p, _, _, _ in rules},
            allow_cloud=allow_cloud,
            labels=labels,
            dataset_id=dataset_id,
        )

    merged: list[tuple[str, str, str, float]] = []
    seen_paths: set[str] = set()
    for source_list in (rules, llm):
        for path, find, source, confidence in source_list:
            if path in seen_paths:
                continue
            seen_paths.add(path)
            merged.append((path, find, source, confidence))

    merged.sort(key=lambda item: len(item[1]), reverse=True)
    suggestions = [
        _enrich_suggestion(
            docx_bytes,
            path,
            find,
            labels.get(path, path),
            source,
            confidence,
            existing,
            dataset_id,
        )
        for path, find, source, confidence in merged
    ]

    meta = {
        "rules_count": len(rules),
        "llm_count": len(llm),
        "total": len(suggestions),
        "matched": sum(1 for s in suggestions if s.status == "match"),
        "invalid": sum(1 for s in suggestions if s.status == "invalid"),
        "used_llm": bool(llm),
    }
    return suggestions, meta


def scan_docx_placeholders(
    text: str,
    dataset_id: str,
    *,
    existing_keys: set[str] | None = None,
    allow_cloud: bool = False,
    use_llm: bool = True,
) -> tuple[list[tuple[str, str]], dict[str, Any]]:
    """Legacy flat scan (text only). Prefer build_placeholder_suggestions with docx bytes."""
    existing = existing_keys or set()
    catalog = build_field_catalog(dataset_id)
    rules = scan_replacements_rules(text, existing_keys=existing)
    llm: list[tuple[str, str, str, float]] = []

    if use_llm and settings.use_llm_extraction:
        llm = scan_replacements_llm(
            text,
            catalog,
            existing_keys=existing | {field_path_to_docxtpl_key(p) for p, _, _, _ in rules},
            allow_cloud=allow_cloud,
        )

    merged: list[tuple[str, str]] = []
    seen_paths: set[str] = set()
    for source_list in (rules, llm):
        for path, find, _source, _conf in source_list:
            if path in seen_paths:
                continue
            seen_paths.add(path)
            merged.append((path, find))

    merged.sort(key=lambda item: len(item[1]), reverse=True)
    meta = {
        "rules_count": len(rules),
        "llm_count": len(llm),
        "total": len(merged),
        "used_llm": bool(llm),
    }
    return merged, meta
