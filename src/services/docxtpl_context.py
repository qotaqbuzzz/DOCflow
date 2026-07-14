"""Build docxtpl render context from contract field payloads."""
from __future__ import annotations

import re
from typing import Any

from src.services.extraction_datasets import load_dataset, resolve_field_path, normalize_extraction_parties

_PARTY_PATH = re.compile(r"^parties\[role=(\w+)\]\.(.+)$")
_SLUG_CLEAN = re.compile(r"[^\w\s]", re.UNICODE)
_DATASET_RU_KEYS: dict[str, dict[str, str]] = {}
_DATASET_FIELD_DEFS: dict[str, dict[str, dict]] = {}


def _slug_ru(label: str) -> str:
    text = (label or "").strip().lower().replace("ё", "е")
    text = _SLUG_CLEAN.sub(" ", text)
    text = re.sub(r"\s+", "_", text.strip())
    return text or "поле"


def field_path_to_docxtpl_key_en(path: str) -> str:
    """Legacy English flat key (admin_contract_id, party_seller_legal_name)."""
    match = _PARTY_PATH.match(path)
    if match:
        role, rest = match.group(1), match.group(2)
        return f"party_{role}_{rest.replace('.', '_')}"
    return path.replace(".", "_")


def _dataset_field_defs(dataset_id: str) -> dict[str, dict]:
    if dataset_id in _DATASET_FIELD_DEFS:
        return _DATASET_FIELD_DEFS[dataset_id]
    try:
        spec = load_dataset(dataset_id)
    except FileNotFoundError:
        return {}
    fields: dict[str, dict] = {}
    for section in spec.get("sections", []):
        for field in section.get("fields", []):
            path = field.get("path")
            if path:
                fields[path] = field
    _DATASET_FIELD_DEFS[dataset_id] = fields
    return fields


def ru_keys_for_dataset(dataset_id: str) -> dict[str, str]:
    if dataset_id in _DATASET_RU_KEYS:
        return _DATASET_RU_KEYS[dataset_id]
    try:
        spec = load_dataset(dataset_id)
    except FileNotFoundError:
        return {}
    mapping: dict[str, str] = {}
    used: set[str] = set()
    for section in spec.get("sections", []):
        for field in section.get("fields", []):
            path = field.get("path")
            if not path:
                continue
            explicit = (field.get("placeholder") or "").strip()
            base = explicit if explicit else _slug_ru(field.get("label") or path)
            key = base
            suffix = 2
            while key in used:
                key = f"{base}_{suffix}"
                suffix += 1
            used.add(key)
            mapping[path] = key
    _DATASET_RU_KEYS[dataset_id] = mapping
    return mapping


def field_path_to_docxtpl_key(
    path: str,
    *,
    label: str | None = None,
    dataset_id: str | None = "legal_trade_contract",
) -> str:
    """Russian docxtpl key from field label (номер_договора, покупатель, …)."""
    if dataset_id:
        keys = ru_keys_for_dataset(dataset_id)
        if path in keys:
            return keys[path]
    if label:
        return _slug_ru(label)
    return field_path_to_docxtpl_key_en(path)


def placeholder_keys_for_path(
    path: str,
    *,
    label: str | None = None,
    dataset_id: str | None = "legal_trade_contract",
) -> list[str]:
    """All keys that should resolve for a field (explicit + RU + EN legacy)."""
    keys: list[str] = []
    if dataset_id:
        field_def = _dataset_field_defs(dataset_id).get(path)
        if field_def:
            explicit = (field_def.get("placeholder") or "").strip()
            if explicit:
                keys.append(explicit)
            for alt in field_def.get("placeholder_alternates", []):
                alt_key = str(alt).strip()
                if alt_key and alt_key not in keys:
                    keys.append(alt_key)
    ru = field_path_to_docxtpl_key(path, label=label, dataset_id=dataset_id)
    if ru not in keys:
        keys.append(ru)
    en = field_path_to_docxtpl_key_en(path)
    if en not in keys:
        keys.append(en)
    return keys


def _set_bilingual(out: dict[str, Any], path: str, value: Any, dataset_id: str | None) -> None:
    for key in placeholder_keys_for_path(path, dataset_id=dataset_id):
        out[key] = value


def _ensure_parties_structure(fields: dict[str, Any]) -> dict[str, Any]:
    parties = fields.get("parties")
    if isinstance(parties, list) and parties:
        return fields
    built: list[dict[str, Any]] = []
    seller = fields.get("seller")
    buyer = fields.get("buyer")
    if seller:
        built.append({"role": "seller", "legal_name": seller, "name": seller})
    if buyer:
        built.append({"role": "buyer", "legal_name": buyer, "name": buyer})
    if not built:
        return fields
    merged = dict(fields)
    merged["parties"] = built
    return merged


def _legacy_party_aliases(out: dict[str, Any]) -> None:
    """Support placeholders copied from older UI or typed manually in Word."""
    for key, value in list(out.items()):
        if not key.startswith("party_"):
            continue
        parts = key.split("_", 2)
        if len(parts) != 3:
            continue
        _, role, rest = parts
        out.setdefault(key.replace("party_", "parties_role_", 1), value)
        out.setdefault(f"parties_{role}_{rest}", value)


def enrich_from_dataset(out: dict[str, Any], fields: dict[str, Any], dataset_id: str | None) -> None:
    if not dataset_id:
        return
    try:
        spec = load_dataset(dataset_id)
    except FileNotFoundError:
        return
    for section in spec.get("sections", []):
        for field in section.get("fields", []):
            path = field["path"]
            paths = [path, *field.get("alternates", [])]
            value: Any = None
            for candidate in paths:
                if "." in candidate or "[" in candidate:
                    value = resolve_field_path(fields, candidate)
                else:
                    value = fields.get(candidate)
                if value is not None and value != "":
                    break
            if value is None or value == "":
                continue
            _set_bilingual(out, path, value, dataset_id)


def flatten_for_docxtpl(fields: dict[str, Any]) -> dict[str, Any]:
    """Flatten nested contract fields for docxtpl and register dataset aliases."""
    normalized = normalize_extraction_parties(_ensure_parties_structure(dict(fields or {})))
    out: dict[str, Any] = dict(normalized)

    dataset_id: str | None = None
    if normalized.get("doc_type"):
        from src.agents.doc_type_specs import DOC_TYPE_TO_DATASET

        dataset_id = DOC_TYPE_TO_DATASET.get(str(normalized["doc_type"]))
    if not dataset_id:
        raw = normalized.get("_dataset_id")
        dataset_id = raw if isinstance(raw, str) else None

    for key in ("admin", "financial", "lifecycle", "legal_compliance", "commodity", "delivery", "quality"):
        section = normalized.get(key)
        if isinstance(section, dict):
            for sk, sv in section.items():
                _set_bilingual(out, f"{key}.{sk}", sv, dataset_id if isinstance(dataset_id, str) else None)
                out[f"{key}_{sk}"] = sv

    for top_key in ("total_quantity",):
        if top_key in normalized and normalized[top_key] not in (None, ""):
            _set_bilingual(out, top_key, normalized[top_key], dataset_id if isinstance(dataset_id, str) else None)

    parties = normalized.get("parties")
    if isinstance(parties, list):
        for party in parties:
            if not isinstance(party, dict):
                continue
            role = party.get("role")
            if not role:
                continue
            for pk, pv in party.items():
                if pk == "role":
                    continue
                path = f"parties[role={role}].{pk}"
                _set_bilingual(out, path, pv, dataset_id if isinstance(dataset_id, str) else None)
                out[f"party_{role}_{pk}"] = pv

    if isinstance(normalized.get("content"), str) and normalized.get("content"):
        _set_bilingual(out, "content", normalized["content"], dataset_id if isinstance(dataset_id, str) else None)

    construct = normalized.get("construct")
    if isinstance(construct, dict):
        for ck, cv in construct.items():
            if cv is not None and cv != "":
                out[f"construct_{ck}"] = cv

    if isinstance(dataset_id, str):
        enrich_from_dataset(out, normalized, dataset_id)

    _legacy_party_aliases(out)
    return out


def context_without_empty_values(ctx: dict[str, Any]) -> dict[str, Any]:
    """Drop empty scalars so docxtpl leaves ``{{ key }}`` tokens in the document."""
    out: dict[str, Any] = {}
    for key, value in ctx.items():
        if value is None:
            continue
        if isinstance(value, str) and not value.strip():
            continue
        if isinstance(value, (list, dict)):
            out[key] = value
            continue
        out[key] = value
    return out


_SKIP_SCALAR_KEYS = frozenset({"doc_type", "contract_subtype", "document_kind"})


def scalar_key_values_for_highlight(ctx: dict[str, Any]) -> list[tuple[str, str]]:
    """Distinct (docxtpl_key, value) pairs for content-control tagging after render."""
    pairs: list[tuple[str, str]] = []
    seen: set[tuple[str, str]] = set()
    for key, value in ctx.items():
        if key.startswith("_") or key in _SKIP_SCALAR_KEYS:
            continue
        if isinstance(value, (list, dict)):
            continue
        if value is None:
            continue
        text = str(value).strip()
        if len(text) < 2:
            continue
        pair = (str(key), text)
        if pair in seen:
            continue
        seen.add(pair)
        pairs.append(pair)
    return sorted(pairs, key=lambda item: len(item[1]), reverse=True)


def build_docxtpl_key_to_path_map(dataset_id: str) -> dict[str, str]:
    """Invert RU/EN placeholder keys to dataset field paths."""
    mapping: dict[str, str] = {}
    for path, key in ru_keys_for_dataset(dataset_id).items():
        mapping[key] = path
        for alt in placeholder_keys_for_path(path, dataset_id=dataset_id):
            mapping.setdefault(alt, path)
    return mapping


def scalar_values_for_highlight(ctx: dict[str, Any]) -> list[str]:
    """Distinct non-empty scalar values to yellow-highlight after render."""
    values: list[str] = []
    seen: set[str] = set()
    for key, value in ctx.items():
        if key.startswith("_") or key in _SKIP_SCALAR_KEYS:
            continue
        if isinstance(value, (list, dict)):
            continue
        if value is None:
            continue
        text = str(value).strip()
        if len(text) < 2 or text in seen:
            continue
        seen.add(text)
        values.append(text)
    return sorted(values, key=len, reverse=True)
