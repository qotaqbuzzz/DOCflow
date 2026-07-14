"""LLM extraction agent — fills form fields from OCR text using dataset specs."""
from __future__ import annotations

import json
import logging
from pathlib import Path

from src.config import settings

logger = logging.getLogger(__name__)


def _load_category_schema(category: str) -> dict:
    schema_path = Path(settings.schemas_dir) / f"{category}.json"
    if schema_path.is_file():
        return json.loads(schema_path.read_text())
    return {"type": "object", "properties": {}}


def _missing_field_hints(fields: dict, dataset_id: str, limit: int = 20) -> list[dict]:
    from src.services.extraction_datasets import compute_completeness

    try:
        report = compute_completeness(fields, dataset_id)
    except FileNotFoundError:
        return []
    hints = list(report.get("missing_required", []))
    hints.extend(report.get("missing_recommended", [])[: max(0, limit - len(hints))])
    return hints[:limit]


def _build_agent_prompt(
    ocr_text: str,
    category: str,
    dataset_id: str | None,
    fields: dict,
    doc_type: str | None,
    schema: dict,
) -> str:
    lines = [
        "You are a document extraction agent for Kazakhstan business documents.",
        "Read the OCR text and return ONLY valid JSON matching the schema below.",
        "Rules:",
        "- Extract values that appear in the text; use null for fields not found.",
        "- Do not invent BINs, amounts, dates, or party names.",
        "- Dates: ISO format YYYY-MM-DD when possible.",
        "- parties: JSON array of objects with role (seller/buyer), legal_name, bin, address.",
        "- Nested keys: admin, financial, lifecycle, legal_compliance as objects when applicable.",
    ]
    if doc_type:
        lines.append(f"Document type hint: {doc_type}.")
    if dataset_id:
        lines.append(f"Target form dataset: {dataset_id}.")
        missing = _missing_field_hints(fields, dataset_id)
        if missing:
            lines.append("Priority fields still empty — focus on these:")
            for item in missing:
                lines.append(f"  - {item['path']}: {item['label']}")
    lines.extend([
        "",
        "JSON schema:",
        json.dumps(schema, ensure_ascii=False, indent=2),
        "",
        "OCR text:",
        ocr_text[: settings.llm_max_input_chars],
    ])
    return "\n".join(lines)


def should_run_extraction_agent(
    fields: dict,
    dataset_id: str | None,
    *,
    mode: str | None = None,
) -> bool:
    if not settings.use_llm_extraction:
        return False
    mode = (mode or settings.extraction_mode).lower()
    if mode == "rules":
        return False
    if mode == "llm":
        return True
    if not dataset_id:
        return fields.get("_fallback") is True
    from src.services.extraction_datasets import compute_completeness

    try:
        report = compute_completeness(fields, dataset_id)
    except FileNotFoundError:
        return fields.get("_fallback") is True
    return report["required_score_pct"] < settings.llm_gap_threshold_pct


def extract_with_agent(
    ocr_text: str,
    category: str,
    fields: dict,
    *,
    dataset_id: str | None = None,
    doc_type: str | None = None,
    allow_cloud: bool = False,
) -> dict:
    """Use LLM to extract or fill missing structured fields; merge into fields."""
    text = (ocr_text or "").strip()
    if not text:
        return fields

    from src.agents.parsers.common import merge_parsed_deep
    from src.services.llm import llm_client

    schema = _load_category_schema(category)
    prompt = _build_agent_prompt(text, category, dataset_id, fields, doc_type, schema)
    use_cloud = allow_cloud and settings.allow_cloud_llm
    if not use_cloud and settings.llm_api_key:
        host = settings.llm_api_url.lower()
        if "localhost" not in host and "127.0.0.1" not in host:
            use_cloud = True

    try:
        if use_cloud:
            from src.pipeline.redact import redact_pii
            prompt = prompt.replace(text[: settings.llm_max_input_chars], redact_pii(text[: settings.llm_max_input_chars]))
        raw = llm_client._call_llm(prompt, timeout=settings.llm_agent_timeout_seconds)
        parsed = llm_client._parse_response(raw, schema)
    except Exception as exc:
        logger.warning("Extraction agent failed (%s), keeping rule-based fields", exc)
        return fields

    if not parsed:
        return fields

    merge_parsed_deep(fields, parsed)
    fields["_llm_assisted"] = True
    fields.pop("_fallback", None)
    return fields
