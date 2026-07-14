"""Shared parsing helpers for rule-based document extractors."""
import re

from src.validators.kz.dates import parse_kz_date


def find_bins(text: str) -> list[str]:
    return re.findall(r"\b(\d{12})\b", text)


def find_dates(text: str) -> list[str]:
    found: list[str] = []
    for m in re.finditer(r"\b(\d{2}\.\d{2}\.\d{4})\b", text):
        found.append(m.group(1))
    return found


def parse_amount(text: str) -> float | None:
    patterns = [
        r"(?:итого|всего|сумма|amount|total)[:\s]*([\d\s]+(?:[,.]\d{2})?)",
        r"([\d\s]+[,.]\d{2})\s*(?:тг|kzt|тенге)?",
    ]
    for pat in patterns:
        m = re.search(pat, text, re.I)
        if m:
            raw = m.group(1).replace(" ", "").replace(",", ".")
            try:
                return float(raw)
            except ValueError:
                continue
    return None


def parse_doc_number(text: str) -> str | None:
    for label in ("№", "no.", "номер", "number"):
        m = re.search(rf"{re.escape(label)}\s*([A-Za-zА-Яа-я0-9/\-]+)", text, re.I)
        if m:
            return m.group(1).strip()
    return None


def normalize_date(value: str | None) -> str | None:
    if not value:
        return None
    d = parse_kz_date(value)
    return d.isoformat() if d else value


_GENERIC_DOC_TYPES = frozenset({
    "accounting", "hr", "legal", "bank", "custom", "unknown",
})


def specific_doc_type(*candidates: str | None) -> str | None:
    """Return the first doc_type that is not a generic category label."""
    for candidate in candidates:
        if candidate and candidate not in _GENERIC_DOC_TYPES:
            return candidate
    return None


def merge_parsed(base: dict, parsed: dict) -> dict:
    if not parsed:
        return base
    for key, val in parsed.items():
        if key.startswith("_"):
            continue
        if val is not None and val != "" and not base.get(key):
            base[key] = val
    if parsed.get("_parsed_by"):
        base.setdefault("_parsed_by", parsed["_parsed_by"])
    if parsed.get("_dataset_id") and not base.get("_dataset_id"):
        base["_dataset_id"] = parsed["_dataset_id"]
    parsed_doc_type = specific_doc_type(parsed.get("doc_type"))
    if parsed_doc_type and not specific_doc_type(base.get("doc_type")):
        base["doc_type"] = parsed_doc_type
    return base

def _merge_dicts(base: dict, parsed: dict) -> dict:
    merged = dict(base)
    for key, val in parsed.items():
        if val is None or val == "":
            continue
        existing = merged.get(key)
        if isinstance(val, dict) and isinstance(existing, dict):
            merged[key] = _merge_dicts(existing, val)
        elif not _is_present(existing):
            merged[key] = val
    return merged


def _merge_party_lists(base: list, parsed: list) -> list:
    by_role: dict[str, dict] = {}
    for item in base + parsed:
        if not isinstance(item, dict) or not item.get("role"):
            continue
        role = str(item["role"])
        current = by_role.get(role, {})
        for key, val in item.items():
            if val is None or val == "":
                continue
            if not _is_present(current.get(key)):
                current[key] = val
        by_role[role] = current
    return list(by_role.values())


def _is_present(value) -> bool:
    if value is None:
        return False
    if isinstance(value, str):
        return bool(value.strip())
    if isinstance(value, (list, dict)):
        return len(value) > 0
    return True


def merge_parsed_deep(base: dict, parsed: dict) -> dict:
    if not parsed:
        return base
    for key, val in parsed.items():
        if key.startswith("_"):
            continue
        if val is None or val == "":
            continue
        existing = base.get(key)
        if key == "parties" and isinstance(val, list):
            base_parties = existing if isinstance(existing, list) else []
            base[key] = _merge_party_lists(base_parties, val)
        elif isinstance(val, dict) and isinstance(existing, dict):
            base[key] = _merge_dicts(existing, val)
        elif not _is_present(existing):
            base[key] = val
    if parsed.get("_parsed_by"):
        base["_parsed_by"] = parsed["_parsed_by"]
    parsed_doc_type = specific_doc_type(parsed.get("doc_type"))
    if parsed_doc_type:
        base["doc_type"] = parsed_doc_type
    return base

