"""Classifier agent — routes documents to category and doc_type extractors."""
import re

from src.agents.doc_type_specs import CATEGORY_KEYWORDS, DOC_TYPE_SPECS
from src.config import settings
from src.models.enums import DocumentCategory
from src.models.schemas import ClassificationResult
from src.services.llm import llm_client


def classify_document(
    text: str,
    filename: str = "",
    allow_cloud: bool = False,
) -> ClassificationResult:
    result = _rule_based_classify(text, filename)
    if result.confidence >= settings.classifier_confidence_threshold:
        return result

    if allow_cloud and settings.allow_cloud_llm:
        llm_result = llm_client.classify(text)
        return ClassificationResult(
            category=llm_result.get("category", DocumentCategory.UNKNOWN),
            confidence=float(llm_result.get("confidence", 0.5)),
            language=llm_result.get("language", "ru"),
            doc_type=llm_result.get("doc_type"),
            doc_type_confidence=float(llm_result.get("doc_type_confidence", 0.0)),
        )

    return result


def _score_doc_types(text: str, filename: str) -> dict[str, float]:
    combined = f"{filename} {text}".lower()
    fn = filename.lower()
    scores: dict[str, float] = {}

    for spec in DOC_TYPE_SPECS:
        score = 0.0
        for phrase in spec.high_confidence:
            if phrase.lower() in combined:
                score += 2.0
        for kw in spec.positives:
            if kw.lower() in combined:
                score += 1.0
        for hint in spec.filename_hints:
            if hint.lower() in fn:
                score += 0.5
        for neg in spec.negatives:
            if neg.lower() in combined:
                score -= 1.5
        if score > 0:
            scores[spec.doc_type] = score

    return scores


def _apply_disambiguation(scores: dict[str, float], text: str, filename: str) -> dict[str, float]:
    combined = f"{filename} {text}".lower()

    if "трудовой договор" in combined:
        scores["employment_contract"] = scores.get("employment_contract", 0) + 3.0
        for dt in ("supply_contract", "service_contract"):
            scores[dt] = scores.get(dt, 0) - 2.0

    if any(p in combined for p in ("выписка по счёту", "выписка по счету", "остаток на начало")):
        scores["bank_statement"] = scores.get("bank_statement", 0) + 1.5
        scores["payment_order"] = scores.get("payment_order", 0) - 1.0

    if "счёт-фактура" in combined or "счет-фактура" in combined:
        if "эсф" not in combined and "электронная" not in combined:
            scores["invoice"] = scores.get("invoice", 0) + 1.0
            scores["esf"] = scores.get("esf", 0) - 0.5

    if "договор" in combined and any(t in combined for t in ("поставк", "incoterm", "тонн", "commodity", "supply")):
        scores["supply_contract"] = scores.get("supply_contract", 0) + 1.5

    return scores


def _filename_contract_hint(filename: str, combined: str) -> tuple[str, str, float] | None:
    fn = filename.lower()
    if "трудовой" in combined or "employment" in fn:
        return DocumentCategory.HR, "employment_contract", 0.85
    if any(h in fn for h in ("contract", "dogovor", "договор")):
        if "supply" in fn or "поставк" in combined:
            return DocumentCategory.LEGAL, "supply_contract", 0.65
        if "service" in fn or "услуг" in combined:
            return DocumentCategory.LEGAL, "service_contract", 0.65
        return DocumentCategory.LEGAL, "supply_contract", 0.6
    return None


def _category_from_doc_type(doc_type: str) -> str:
    for spec in DOC_TYPE_SPECS:
        if spec.doc_type == doc_type:
            return spec.category
    return DocumentCategory.UNKNOWN


def _rule_based_classify(text: str, filename: str) -> ClassificationResult:
    lang = _detect_language(text)
    combined = f"{filename} {text}".lower()

    scores = _score_doc_types(text, filename)
    scores = _apply_disambiguation(scores, text, filename)

    best_doc_type: str | None = None
    doc_type_confidence = 0.0
    if scores:
        best_doc_type = max(scores, key=scores.get)
        raw = scores[best_doc_type]
        doc_type_confidence = min(raw / 3.0, 1.0) if raw >= 1.5 else min(raw / 4.0, 0.75)

    if best_doc_type and doc_type_confidence >= 0.4:
        category = _category_from_doc_type(best_doc_type)
        confidence = max(doc_type_confidence, 0.5)
        return ClassificationResult(
            category=category,
            confidence=confidence,
            language=lang,
            doc_type=best_doc_type,
            doc_type_confidence=doc_type_confidence,
        )

    hint = _filename_contract_hint(filename, combined)
    if hint:
        cat, dt, conf = hint
        return ClassificationResult(
            category=cat, confidence=conf, language=lang,
            doc_type=dt, doc_type_confidence=conf,
        )

    cat_scores: dict[str, float] = {}
    for category, keywords in CATEGORY_KEYWORDS.items():
        matches = sum(1 for kw in keywords if kw.lower() in combined)
        if matches:
            cat_scores[category] = min(matches * 0.3, 0.9)

    if not cat_scores:
        if filename.lower().endswith((".docx", ".doc")):
            return ClassificationResult(
                category=DocumentCategory.CUSTOM,
                confidence=0.75,
                language=lang,
                doc_type="word",
                doc_type_confidence=0.85,
            )
        return ClassificationResult(
            category=DocumentCategory.UNKNOWN,
            confidence=0.0,
            language=lang,
        )

    best_cat = max(cat_scores, key=cat_scores.get)
    inferred = _infer_doc_type_from_text(combined, best_cat)
    return ClassificationResult(
        category=best_cat,
        confidence=cat_scores[best_cat],
        language=lang,
        doc_type=inferred,
        doc_type_confidence=0.5 if inferred else 0.0,
    )


def _infer_doc_type_from_text(combined: str, category: str) -> str | None:
    if category == "accounting":
        if "esf" in combined or "эсф" in combined:
            return "esf"
        if "накладная" in combined or "waybill" in combined:
            return "waybill"
        if "акт" in combined and "сверк" not in combined:
            return "act"

    return None


def _detect_language(text: str) -> str:
    kk_chars = len(re.findall(r"[әғқңөұүіһ]", text.lower()))
    if kk_chars > 5:
        return "kk"
    if re.search(r"[а-яё]", text.lower()):
        return "ru"
    return "en"
