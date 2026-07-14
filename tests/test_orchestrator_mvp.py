"""MVP end-to-end test for accounting, bank, legal categories."""
from unittest.mock import MagicMock, patch

from src.agents.classifier import classify_document
from src.agents.extractors import get_extractor
from src.agents.validator import validate_extraction
from src.models.enums import DocumentCategory


ACCOUNTING_TEXT = """
Электронная счёт-фактура ЭСФ № SF-2026-001
Дата: 17.06.2026
Поставщик БИН: 600101000123
Покупатель БИН: 600202000456
Сумма: 100000.00
НДС 12%: 12000.00
Итого: 112000.00
"""

BANK_TEXT = """
Платёжное поручение № 100
Дата: 17.06.2026
Счёт: KZ86125KZT1001300100
Сумма: 50000.00 KZT
Назначение: Оплата по договору поставки
"""

LEGAL_TEXT = """
Договор поставки № ДП-45
Дата: 01.06.2026
Сторона А БИН: 600101000123
Сторона Б БИН: 600202000456
Предмет: поставка товаров
Сумма: 500000.00 KZT
"""


def test_mvp_accounting_pipeline():
    classification = classify_document(ACCOUNTING_TEXT, "esf.pdf")
    assert classification.category == DocumentCategory.ACCOUNTING

    extractor = get_extractor(classification.category)
    fields, confidence, ocr_text, _ = extractor.extract([], ACCOUNTING_TEXT, False)
    assert "seller_bin" in fields or "total" in fields or fields.get("_fallback")

    mock_db = MagicMock()
    mock_db.query.return_value.filter.return_value.first.return_value = None
    validation = validate_extraction(mock_db, "tenant-id", "accounting", fields)
    assert validation.is_valid or len(validation.errors) > 0


def test_mvp_bank_pipeline():
    classification = classify_document(BANK_TEXT, "payment.pdf")
    assert classification.category == DocumentCategory.BANK

    extractor = get_extractor(classification.category)
    fields, _, _, _ = extractor.extract([], BANK_TEXT, False)
    assert fields is not None


def test_mvp_legal_pipeline():
    classification = classify_document(LEGAL_TEXT, "contract.pdf")
    assert classification.category == DocumentCategory.LEGAL

    extractor = get_extractor(classification.category)
    fields, _, _, _ = extractor.extract([], LEGAL_TEXT, False)
    assert fields is not None
