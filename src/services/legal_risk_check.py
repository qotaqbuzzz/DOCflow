"""AI-assisted legal risk / norm control report."""
from __future__ import annotations

import re
import uuid

from sqlalchemy.orm import Session

from src.models.contract_workflow import LegalRiskReport
from src.services.extraction_datasets import compute_completeness


RISK_PATTERNS = [
    (r"неограниченн\w+\s+ответственност", "high", "Неограниченная ответственность"),
    (r"штраф\s+\d+%", "medium", "Штрафные санкции"),
    (r"односторонн\w+\s+отказ", "medium", "Односторонний отказ"),
    (r"автоматическ\w+\s+продлен", "low", "Автопролонгация"),
]


def run_legal_risk_check(db: Session, document_id: uuid.UUID, fields: dict, ocr_text: str | None = None) -> dict:
    findings = []
    completeness = compute_completeness(fields, "legal_trade_contract")
    if completeness.get("missing_required"):
        findings.append({
            "level": "high",
            "code": "missing_required",
            "message": f"Не заполнены обязательные поля: {len(completeness['missing_required'])}",
        })
    text = ocr_text or ""
    for pattern, level, label in RISK_PATTERNS:
        if re.search(pattern, text, re.IGNORECASE):
            findings.append({"level": level, "code": "text_risk", "message": label})

    risk_level = "low"
    if any(f["level"] == "high" for f in findings):
        risk_level = "high"
    elif any(f["level"] == "medium" for f in findings):
        risk_level = "medium"

    report = LegalRiskReport(
        document_id=document_id,
        risk_level=risk_level,
        findings_json={"findings": findings, "completeness_score": completeness.get("score_pct")},
    )
    db.add(report)
    db.flush()
    return {
        "id": str(report.id),
        "risk_level": risk_level,
        "findings": findings,
        "completeness_score": completeness.get("score_pct"),
    }
