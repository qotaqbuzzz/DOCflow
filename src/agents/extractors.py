"""Category-specific extraction agents."""
from src.agents.base_extractor import BaseExtractor
from src.agents.legal_parser import parse_trade_contract
from src.agents.parsers import parse_by_doc_type
from src.agents.parsers.common import merge_parsed, merge_parsed_deep, specific_doc_type
from src.models.enums import DocumentCategory


def _apply_parser_fallback(fields: dict, ocr_text: str, filename: str, doc_type: str | None) -> dict:
    hint = specific_doc_type(doc_type, fields.get("doc_type"))
    if fields.get("_fallback") or not fields.get("doc_number"):
        if not hint:
            from src.agents.classifier import classify_document
            classification = classify_document(ocr_text, filename)
            hint = classification.doc_type
            if hint:
                fields["doc_type"] = hint
        parsed = parse_by_doc_type(hint, ocr_text, filename) if hint else {}
        if parsed:
            merge_parsed(fields, parsed)
            fields.pop("_fallback", None)
    elif hint and not specific_doc_type(fields.get("doc_type")):
        parsed = parse_by_doc_type(hint, ocr_text, filename)
        merge_parsed(fields, parsed)
    return fields


class AccountingExtractor(BaseExtractor):
    category = DocumentCategory.ACCOUNTING
    schema_file = "accounting.json"

    def extract(self, pages, embedded_text="", allow_cloud=False, filename="", doc_type=None):
        fields, confidence, ocr_text, ocr_conf = super().extract(
            pages, embedded_text, allow_cloud, filename=filename, doc_type=doc_type,
        )
        fields = _apply_parser_fallback(fields, ocr_text, filename, doc_type)
        confidence = self._compute_confidence(fields, ocr_conf)
        return fields, confidence, ocr_text, ocr_conf



class HrExtractor(BaseExtractor):
    category = DocumentCategory.HR
    schema_file = "hr.json"

    def extract(self, pages, embedded_text="", allow_cloud=False, filename="", doc_type=None):
        fields, confidence, ocr_text, ocr_conf = super().extract(
            pages, embedded_text, allow_cloud, filename=filename, doc_type=doc_type,
        )
        fields = _apply_parser_fallback(fields, ocr_text, filename, doc_type)
        confidence = self._compute_confidence(fields, ocr_conf)
        return fields, confidence, ocr_text, ocr_conf


class LegalExtractor(BaseExtractor):
    category = DocumentCategory.LEGAL
    schema_file = "legal.json"

    def extract(self, pages, embedded_text="", allow_cloud=False, filename="", doc_type=None):
        fields, confidence, ocr_text, ocr_conf = super().extract(
            pages, embedded_text, allow_cloud, filename=filename, doc_type=doc_type,
        )
        hint = specific_doc_type(doc_type, fields.get("doc_type"))
        if hint == "service_contract":
            parsed = parse_by_doc_type("service_contract", ocr_text, filename)
            merge_parsed(fields, parsed)
        parsed = parse_trade_contract(ocr_text, filename)
        merge_parsed_deep(fields, parsed)
        if parsed:
            fields.pop("_fallback", None)
            from src.services.extraction_datasets import get_dataset_for_extraction, normalize_extraction_parties
            normalize_extraction_parties(fields)
            dataset_id = get_dataset_for_extraction(str(self.category), fields)
            if dataset_id:
                fields["_dataset_id"] = dataset_id
        confidence = self._compute_confidence(fields, ocr_conf)
        return fields, confidence, ocr_text, ocr_conf


class BankExtractor(BaseExtractor):
    category = DocumentCategory.BANK
    schema_file = "bank.json"

    def extract(self, pages, embedded_text="", allow_cloud=False, filename="", doc_type=None):
        fields, confidence, ocr_text, ocr_conf = super().extract(
            pages, embedded_text, allow_cloud, filename=filename, doc_type=doc_type,
        )
        fields = _apply_parser_fallback(fields, ocr_text, filename, doc_type)
        confidence = self._compute_confidence(fields, ocr_conf)
        return fields, confidence, ocr_text, ocr_conf


EXTRACTORS: dict[str, BaseExtractor] = {
    DocumentCategory.ACCOUNTING: AccountingExtractor(),
    DocumentCategory.HR: HrExtractor(),
    DocumentCategory.LEGAL: LegalExtractor(),
    DocumentCategory.BANK: BankExtractor(),
}


def get_extractor(category: str) -> BaseExtractor | None:
    return EXTRACTORS.get(category)
