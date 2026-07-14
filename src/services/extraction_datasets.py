"""Load extraction dataset specs and compute field completeness."""
from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

from src.config import settings

_ARRAY_FILTER = re.compile(r"^(.+)\[(\w+)=([^\]]+)\](?:\.(.+))?$")


def _datasets_dir() -> Path:
    return Path(settings.schemas_dir).parent / "datasets"


def load_dataset(dataset_id: str) -> dict:
    path = _datasets_dir() / f"{dataset_id}.json"
    if not path.is_file():
        raise FileNotFoundError(f"Dataset not found: {dataset_id}")
    return json.loads(path.read_text())


def list_datasets() -> list[dict]:
    result = []
    for path in sorted(_datasets_dir().glob("*.json")):
        spec = json.loads(path.read_text())
        result.append({
            "dataset_id": spec["dataset_id"],
            "category": spec.get("category"),
            "title": spec.get("title"),
            "version": spec.get("version", 1),
            "section_count": len(spec.get("sections", [])),
            "field_count": sum(len(s.get("fields", [])) for s in spec.get("sections", [])),
        })
    return result


def _is_present(value: Any) -> bool:
    if value is None:
        return False
    if isinstance(value, str):
        return bool(value.strip())
    if isinstance(value, (list, dict)):
        return len(value) > 0
    if isinstance(value, bool):
        return True
    return True


def resolve_field_path(fields: dict, path: str) -> Any:
    m = _ARRAY_FILTER.match(path)
    if m:
        base_key, attr, attr_val, rest = m.group(1), m.group(2), m.group(3), m.group(4)
        items = fields.get(base_key)
        if not isinstance(items, list):
            return None
        for item in items:
            if isinstance(item, dict) and str(item.get(attr, "")).lower() == attr_val.lower():
                if rest:
                    return resolve_field_path(item, rest)
                return item
        return None

    parts = path.split(".")
    current: Any = fields
    for part in parts:
        if not isinstance(current, dict):
            return None
        current = current.get(part)
    return current



def assign_field_path(fields: dict, path: str, value: Any) -> None:
    """Set a nested field path (supports parties[role=x].field)."""
    m = _ARRAY_FILTER.match(path)
    if m:
        base_key, attr, attr_val, rest = m.group(1), m.group(2), m.group(3), m.group(4)
        items = fields.get(base_key)
        if not isinstance(items, list):
            items = []
            fields[base_key] = items
        found = None
        for item in items:
            if isinstance(item, dict) and str(item.get(attr, "")).lower() == attr_val.lower():
                found = item
                break
        if found is None:
            found = {attr: attr_val}
            items.append(found)
        if rest:
            assign_field_path(found, rest, value)
        else:
            found[attr] = attr_val
        return

    parts = path.split(".")
    current: Any = fields
    for part in parts[:-1]:
        if not isinstance(current, dict):
            return
        nxt = current.get(part)
        if not isinstance(nxt, dict):
            nxt = {}
            current[part] = nxt
        current = nxt
    if isinstance(current, dict) and parts:
        current[parts[-1]] = value

def _field_present(fields: dict, field_def: dict) -> bool:
    paths = [field_def["path"]] + field_def.get("alternates", [])
    for p in paths:
        val = resolve_field_path(fields, p) if ("." in p or "[" in p) else fields.get(p)
        if _is_present(val):
            return True
    return False




def normalize_doc_type(raw: str | None) -> str | None:
    """Map human-readable or legacy doc_type values to canonical slug."""
    if not raw or not isinstance(raw, str):
        return None
    value = raw.strip()
    if not value:
        return None
    from src.agents.doc_type_specs import DOC_TYPE_TO_DATASET
    if value in DOC_TYPE_TO_DATASET:
        return value
    slug = value.lower().replace(" ", "_").replace("-", "_")
    if slug in DOC_TYPE_TO_DATASET:
        return slug
    subtype = {"supply": "supply_contract", "service": "service_contract", "lease": "lease_contract"}
    if slug in subtype:
        return subtype[slug]
    return None

def _looks_like_trade_contract(fields: dict) -> bool:
    if fields.get("lines") or fields.get("commodity_group") or fields.get("tender_number"):
        return True
    financial = fields.get("financial")
    if isinstance(financial, dict) and any(
        financial.get(k) for k in ("incoterms", "total_contract_value", "payment_terms_text")
    ):
        return True
    lifecycle = fields.get("lifecycle")
    if isinstance(lifecycle, dict) and any(lifecycle.values()):
        return True
    legal = fields.get("legal_compliance")
    if isinstance(legal, dict) and any(legal.values()):
        return True
    return False


def normalize_extraction_parties(fields: dict) -> dict:
    parties = fields.get("parties")
    if not isinstance(parties, list):
        return fields
    for party in parties:
        if not isinstance(party, dict):
            continue
        if party.get("name") and not party.get("legal_name"):
            party["legal_name"] = party["name"]
        elif party.get("legal_name") and not party.get("name"):
            party["name"] = party["legal_name"]
    return fields



def get_dataset_for_extraction(category: str, fields: dict | None = None) -> str | None:
    """Resolve dataset_id from doc_type hint, _dataset_id, or category fallback."""
    from src.agents.doc_type_specs import DOC_TYPE_TO_DATASET

    fields = fields or {}
    for key in ("doc_type",):
        normalized = normalize_doc_type(fields.get(key) if isinstance(fields.get(key), str) else None)
        if normalized:
            mapped = DOC_TYPE_TO_DATASET.get(normalized)
            if mapped:
                return mapped
    admin = fields.get("admin")
    if isinstance(admin, dict):
        normalized = normalize_doc_type(admin.get("document_type") if isinstance(admin.get("document_type"), str) else None)
        if normalized:
            mapped = DOC_TYPE_TO_DATASET.get(normalized)
            if mapped:
                return mapped
    subtype = fields.get("contract_subtype")
    if isinstance(subtype, str):
        normalized = normalize_doc_type(subtype)
        if normalized:
            mapped = DOC_TYPE_TO_DATASET.get(normalized)
            if mapped:
                return mapped
    if fields.get("_template_id"):
        bound = fields.get("_dataset_id")
        if isinstance(bound, str) and bound.strip():
            try:
                load_dataset(bound)
                return bound
            except FileNotFoundError:
                pass
    dataset_id = fields.get("_dataset_id")
    if isinstance(dataset_id, str) and dataset_id.strip():
        try:
            load_dataset(dataset_id)
            return dataset_id
        except FileNotFoundError:
            pass
    if _looks_like_trade_contract(fields):
        return "legal_trade_contract"
    if category == "legal":
        return "legal_trade_contract"
    return get_dataset_for_category(category)


def enrich_extraction_fields(
    category: str,
    fields: dict,
    ocr_text: str,
    filename: str = "",
    doc_type: str | None = None,
) -> dict:
    """Merge rule-based parser output, resolve doc_type/dataset, and normalize fields for forms."""
    from src.agents.classifier import classify_document
    from src.agents.parsers import parse_by_doc_type
    from src.agents.parsers.common import merge_parsed, merge_parsed_deep, specific_doc_type

    fields = dict(fields or {})
    specific = specific_doc_type(doc_type, fields.get("doc_type"))
    if specific and not specific_doc_type(fields.get("doc_type")):
        fields["doc_type"] = specific

    text = (ocr_text or "").strip()
    if text:
        hint = specific_doc_type(doc_type, fields.get("doc_type"))
        parsed = parse_by_doc_type(hint, text, filename) if hint else {}
        if not parsed:
            classification = classify_document(text, filename)
            if classification.doc_type:
                fields["doc_type"] = classification.doc_type
                parsed = parse_by_doc_type(classification.doc_type, text, filename)
                category = classification.category if classification.category != "unknown" else category
        if not parsed:
            from src.agents.doc_type_specs import DOC_TYPE_SPECS
            for spec in DOC_TYPE_SPECS:
                if spec.category != category:
                    continue
                trial = parse_by_doc_type(spec.doc_type, text, filename)
                if trial.get("_parsed_by"):
                    parsed = trial
                    fields["doc_type"] = spec.doc_type
                    break
        if parsed:
            merge_parsed(fields, parsed)
            fields.pop("_fallback", None)

        if category == "legal":
            from src.agents.legal_parser import parse_trade_contract
            legal = parse_trade_contract(text, filename)
            merge_parsed_deep(fields, legal)

    normalize_extraction_parties(fields)
    dataset_id = get_dataset_for_extraction(category, fields)
    if dataset_id:
        fields["_dataset_id"] = dataset_id

    return fields


def enrich_extraction_fields_with_agent(
    category: str,
    fields: dict,
    ocr_text: str,
    filename: str = "",
    doc_type: str | None = None,
    allow_cloud: bool = False,
) -> dict:
    """Rule parsers first, then LLM agent for missing fields (hybrid mode)."""
    fields = enrich_extraction_fields(category, fields, ocr_text, filename, doc_type)
    dataset_id = fields.get("_dataset_id") or get_dataset_for_extraction(category, fields)
    from src.agents.extraction_agent import extract_with_agent, should_run_extraction_agent

    if should_run_extraction_agent(fields, dataset_id):
        fields = extract_with_agent(
            ocr_text,
            category,
            fields,
            dataset_id=dataset_id,
            doc_type=fields.get("doc_type") or doc_type,
            allow_cloud=allow_cloud,
        )
        normalize_extraction_parties(fields)
        resolved = get_dataset_for_extraction(category, fields)
        if resolved:
            fields["_dataset_id"] = resolved
    return fields


def reextract_document_fields(
    category: str,
    fields: dict,
    ocr_text: str,
    filename: str = "",
    doc_type: str | None = None,
    allow_cloud: bool = False,
    *,
    force_llm: bool = True,
) -> dict:
    """Re-run parsers + LLM agent on stored OCR (e.g. after env/LLM config change)."""
    from src.config import settings

    fields = enrich_extraction_fields(category, fields, ocr_text, filename, doc_type)
    dataset_id = fields.get("_dataset_id") or get_dataset_for_extraction(category, fields)
    from src.agents.extraction_agent import extract_with_agent, should_run_extraction_agent

    run_llm = force_llm or should_run_extraction_agent(fields, dataset_id)
    if run_llm and settings.use_llm_extraction and settings.extraction_mode != "rules":
        fields = extract_with_agent(
            ocr_text,
            category,
            fields,
            dataset_id=dataset_id,
            doc_type=fields.get("doc_type") or doc_type,
            allow_cloud=allow_cloud,
        )
        normalize_extraction_parties(fields)
        resolved = get_dataset_for_extraction(category, fields)
        if resolved:
            fields["_dataset_id"] = resolved
    return fields

def get_dataset_for_category(category: str) -> str | None:
    for summary in list_datasets():
        if summary.get("category") == category:
            return summary["dataset_id"]
    return None


def _resolve_field_path(fields: dict, path: str):
    if not path:
        return None
    if '.' in path or '[' in path:
        return resolve_field_path(fields, path)
    return fields.get(path)


def _field_priority(field_def: dict, fields: dict) -> str:
    when = field_def.get("required_when")
    if when:
        value = _resolve_field_path(fields, when.get("path", ""))
        if when.get("path") == "admin.document_kind" and value in (None, ""):
            value = "main_contract"
        if "equals" in when and value == when["equals"]:
            return "required"
        if "not_in" in when and value not in when["not_in"] and value not in (None, ""):
            return "required"
        if "in" in when and value in when["in"]:
            return "required"
    return field_def.get("priority", "optional")


def compute_completeness(fields: dict, dataset_id: str) -> dict:
    spec = load_dataset(dataset_id)
    missing_required: list[dict] = []
    missing_recommended: list[dict] = []
    present_by_section: dict[str, dict] = {}

    req_total = req_present = rec_total = rec_present = 0

    for section in spec.get("sections", []):
        sec_id = section["id"]
        sec_present = sec_total = 0
        for field_def in section.get("fields", []):
            priority = _field_priority(field_def, fields)
            if priority == "optional":
                continue
            sec_total += 1
            present = _field_present(fields, field_def)
            if present:
                sec_present += 1
            entry = {
                "path": field_def["path"],
                "label": field_def["label"],
                "section": sec_id,
                "section_title": section.get("title"),
            }
            if priority == "required":
                req_total += 1
                if present:
                    req_present += 1
                else:
                    missing_required.append(entry)
            elif priority == "recommended":
                rec_total += 1
                if present:
                    rec_present += 1
                else:
                    missing_recommended.append(entry)
        present_by_section[sec_id] = {
            "title": section.get("title"),
            "present": sec_present,
            "total": sec_total,
        }

    required_score = (req_present / req_total * 100) if req_total else 100.0
    recommended_score = (rec_present / rec_total * 100) if rec_total else 100.0
    score_pct = round(required_score * 0.7 + recommended_score * 0.3, 1)

    return {
        "dataset_id": dataset_id,
        "required_total": req_total,
        "required_present": req_present,
        "recommended_total": rec_total,
        "recommended_present": rec_present,
        "score_pct": score_pct,
        "required_score_pct": round(required_score, 1),
        "recommended_score_pct": round(recommended_score, 1),
        "missing_required": missing_required,
        "missing_recommended": missing_recommended,
        "present_by_section": present_by_section,
        "is_complete": req_present >= req_total,
    }


def completeness_warnings(fields: dict, dataset_id: str) -> list[dict]:
    report = compute_completeness(fields, dataset_id)
    warnings = []
    for item in report["missing_required"]:
        warnings.append({
            "field": item["path"],
            "message": f"Required extraction missing: {item['label']}",
            "severity": "required",
            "section": item["section"],
        })
    for item in report["missing_recommended"]:
        warnings.append({
            "field": item["path"],
            "message": f"Recommended extraction missing: {item['label']}",
            "severity": "recommended",
            "section": item["section"],
        })
    return warnings


def party_profile_for_completeness(party: dict) -> dict:
    """Normalize flat party dict for counterparty dataset scoring."""
    from src.agents.counterparty_mapper import from_legal_party
    return from_legal_party(party)


def compute_party_completeness(party: dict, dataset_id: str = "counterparty") -> dict:
    profile = party_profile_for_completeness(party)
    report = compute_completeness(profile, dataset_id)
    report["role"] = party.get("role")
    report["legal_name"] = party.get("legal_name") or party.get("name")
    return report


def compute_parties_completeness(parties: list[dict]) -> list[dict]:
    return [compute_party_completeness(p) for p in parties if isinstance(p, dict)]
