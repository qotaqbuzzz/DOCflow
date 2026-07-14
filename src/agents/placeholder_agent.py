"""Agent: insert missing docxtpl placeholders into Word templates with yellow highlight."""
from __future__ import annotations

from typing import Any

from src.services.docx_placeholder_scanner import build_placeholder_suggestions
from src.services.docx_placeholders import (
    PlaceholderInsertResult,
    apply_placeholder_operations,
    highlight_placeholder_runs,
    highlight_text_spans,
    normalize_docx_placeholder_keys,
    path_to_placeholder_token,
    replace_text_with_placeholders,
)
from src.services.docxtpl_context import field_path_to_docxtpl_key
from src.services.extraction_datasets import load_dataset
from src.services.legal_templates import docx_template_compliance, extract_docx_placeholder_keys, extract_docx_text


def _field_labels(dataset_id: str) -> dict[str, str]:
    labels: dict[str, str] = {}
    try:
        spec = load_dataset(dataset_id)
    except FileNotFoundError:
        return labels
    for section in spec.get("sections", []):
        for field in section.get("fields", []):
            path = field.get("path")
            if path:
                labels[path] = field.get("label") or path
    return labels


def _priority_paths(dataset_id: str, *, include_recommended: bool) -> list[str]:
    try:
        spec = load_dataset(dataset_id)
    except FileNotFoundError:
        return []
    paths: list[str] = []
    for section in spec.get("sections", []):
        for field in section.get("fields", []):
            priority = field.get("priority")
            if priority == "required" or (include_recommended and priority == "recommended"):
                path = field.get("path")
                if path:
                    paths.append(path)
    return paths


def scan_template_placeholders(
    docx_bytes: bytes,
    *,
    dataset_id: str,
    allow_cloud: bool = False,
    use_llm: bool = True,
) -> dict[str, Any]:
    """Preview suggestions without modifying the document."""
    suggestions, scan_meta = build_placeholder_suggestions(
        docx_bytes,
        dataset_id,
        allow_cloud=allow_cloud,
        use_llm=use_llm,
    )
    existing_keys = extract_docx_placeholder_keys(docx_bytes)
    compliance = docx_template_compliance(
        body_text=extract_docx_text(docx_bytes),
        placeholder_keys=existing_keys,
        dataset_id=dataset_id,
    )
    labels = _field_labels(dataset_id)
    missing = compliance.get("missing_fields") or []
    missing_fields = [
        {
            "path": path,
            "label": labels.get(path, path),
            "key": field_path_to_docxtpl_key(path, dataset_id=dataset_id),
            "placeholder": path_to_placeholder_token(path, label=labels.get(path), dataset_id=dataset_id),
        }
        for path in missing
    ]
    return {
        "suggestions": [s.to_dict() for s in suggestions],
        "missing_fields": missing_fields,
        "existing_placeholders": existing_keys,
        "compliance": compliance,
        "scan": scan_meta,
    }


def run_placeholder_agent(
    docx_bytes: bytes,
    *,
    dataset_id: str,
    mode: str = "missing",
    paths: list[str] | None = None,
    replacements: list[dict[str, str]] | None = None,
    texts: list[str] | None = None,
    highlight_existing: bool = True,
    replace_blanks: bool = False,
    allow_cloud: bool = False,
    use_llm: bool = True,
) -> tuple[bytes, dict[str, Any]]:
    """
    Modes:
      - highlight: yellow-highlight existing {{ tokens }} only
      - scan: preview suggestions (no doc change)
      - apply_replacements: apply user-confirmed {path, find} list
      - paths: insert specific field paths (blanks)
      - missing: insert required fields absent from docx
      - missing_all: insert required + recommended absent from docx
      - auto: scan + apply only matched suggestions (no blind fallback)
      - normalize_keys: rewrite legacy EN keys to RU keys in existing placeholders
    """
    labels = _field_labels(dataset_id)

    if mode == "normalize_keys":
        data, renamed, removed = normalize_docx_placeholder_keys(
            docx_bytes, dataset_id=dataset_id,
        )
        highlighted: list[str] = []
        if highlight_existing:
            data, highlighted = highlight_placeholder_runs(data)
        return data, {
            "mode": mode,
            "renamed": renamed,
            "removed": removed,
            "highlighted": highlighted,
            "inserted": [],
        }

    if mode in ("auto", "apply_replacements"):
        docx_bytes, renamed, removed = normalize_docx_placeholder_keys(
            docx_bytes, dataset_id=dataset_id,
        )
        normalize_report = {"renamed": renamed, "removed": removed}
    else:
        normalize_report = None

    existing_keys = extract_docx_placeholder_keys(docx_bytes)

    if mode == "scan":
        return docx_bytes, scan_template_placeholders(
            docx_bytes,
            dataset_id=dataset_id,
            allow_cloud=allow_cloud,
            use_llm=use_llm,
        )

    if mode == "highlight":
        data = docx_bytes
        highlighted: list[str] = []
        highlighted_texts: list[str] = []
        data, highlighted = highlight_placeholder_runs(data)
        if texts:
            data, highlighted_texts = highlight_text_spans(data, texts)
        return data, {
            "mode": mode,
            "highlighted": highlighted,
            "highlighted_texts": highlighted_texts,
            "inserted": [],
            "skipped": existing_keys,
        }

    if mode == "apply_replacements":
        pairs = [
            (item["path"], item["find"])
            for item in (replacements or [])
            if item.get("path") and item.get("find")
        ]
        data = docx_bytes
        highlighted: list[str] = []
        if highlight_existing:
            data, highlighted = highlight_placeholder_runs(data)
        data, replaced, failed = replace_text_with_placeholders(data, pairs, dataset_id=dataset_id, labels=labels)
        report = {
            "mode": mode,
            "inserted": replaced,
            "replaced": replaced,
            "failed": failed,
            "highlighted": highlighted,
            "replacements": [{"path": p, "find": f} for p, f in pairs],
        }
        if normalize_report:
            report["normalize"] = normalize_report
        return data, report

    if mode == "auto":
        preview = scan_template_placeholders(
            docx_bytes,
            dataset_id=dataset_id,
            allow_cloud=allow_cloud,
            use_llm=use_llm,
        )
        matched = [
            (item["path"], item.get("resolved_find") or item["find"])
            for item in preview.get("suggestions") or []
            if item.get("status") == "match"
        ]

        data = docx_bytes
        result = PlaceholderInsertResult(
            inserted=[], highlighted=[], skipped=[], inline=[], appended=[],
        )
        replaced: list[str] = []
        failed: list[str] = []

        if highlight_existing:
            data, highlighted = highlight_placeholder_runs(data)
            result.highlighted = list(dict.fromkeys(highlighted))

        if matched:
            data, replaced, failed = replace_text_with_placeholders(
                data, matched, dataset_id=dataset_id, labels=labels,
            )
            result.inserted.extend(replaced)

        report = {
            "mode": mode,
            "inserted": list(dict.fromkeys(result.inserted)),
            "inline": result.inline,
            "appended": result.appended,
            "replaced": replaced,
            "failed": failed,
            "replacements": [{"path": p, "find": f} for p, f in matched],
            "suggestions": preview.get("suggestions") or [],
            "missing_fields": preview.get("missing_fields") or [],
            "scan": preview.get("scan") or {},
            "highlighted": result.highlighted,
            "skipped": result.skipped,
            "needs_review": bool(failed) or any(
                s.get("status") in ("missing_text", "invalid")
                for s in (preview.get("suggestions") or [])
            ),
        }
        if normalize_report:
            report["normalize"] = normalize_report
        return data, report

    if mode == "paths":
        target_paths = paths or []
    elif mode == "missing_all":
        target_paths = _priority_paths(dataset_id, include_recommended=True)
    else:
        target_paths = _priority_paths(dataset_id, include_recommended=False)
        compliance = docx_template_compliance(
            body_text="",
            placeholder_keys=existing_keys,
            dataset_id=dataset_id,
        )
        missing = compliance.get("missing_fields") or []
        if missing:
            target_paths = missing

    data, result = apply_placeholder_operations(
        docx_bytes,
        paths=target_paths,
        labels=labels,
        highlight_existing=highlight_existing,
        inline=True,
        append_fallback=replace_blanks,
        dataset_id=dataset_id,
    )

    if highlight_existing and not result.highlighted:
        data, highlighted = highlight_placeholder_runs(data)
        result.highlighted = list(dict.fromkeys(highlighted))

    report = {
        "mode": mode,
        "inserted": result.inserted,
        "inline": result.inline,
        "appended": result.appended,
        "inserted_tokens": [
            path_to_placeholder_token(p, label=labels.get(p), dataset_id=dataset_id)
            for p in target_paths
            if field_path_to_docxtpl_key(p, dataset_id=dataset_id) in result.inserted
        ],
        "highlighted": result.highlighted,
        "skipped": result.skipped,
        "requested_paths": target_paths,
    }
    return data, report
