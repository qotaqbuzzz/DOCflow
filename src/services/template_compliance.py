"""Template compliance report — required sections vs template body."""
from __future__ import annotations

import re

from src.services.extraction_datasets import load_dataset


def template_compliance_report(body_template: str, dataset_id: str) -> dict:
    try:
        dataset = load_dataset(dataset_id)
    except FileNotFoundError:
        return {"score_pct": 0, "missing_sections": [], "covered_fields": 0, "total_fields": 0}

    required_paths = []
    for section in dataset.get("sections", []):
        for field in section.get("fields", []):
            if field.get("priority") == "required":
                required_paths.append(field.get("path"))

    covered = 0
    missing = []
    for path in required_paths:
        placeholder = f"{{{{{path}}}}}"
        alt = path.replace(".", "_")
        if placeholder in body_template or path in body_template or alt in body_template:
            covered += 1
        else:
            missing.append(path)

    total = len(required_paths) or 1
    return {
        "dataset_id": dataset_id,
        "score_pct": round(100 * covered / total, 1),
        "covered_fields": covered,
        "total_fields": total,
        "missing_fields": missing,
        "is_compliant": covered == total,
    }
