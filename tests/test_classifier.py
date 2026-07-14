from src.agents.classifier import classify_document


def test_classify_accounting_esf():
    text = "Электронная счёт-фактура ЭСФ НДС 12% реализация товаров"
    result = classify_document(text, "invoice.pdf")
    assert result.category == "accounting"
    assert result.doc_type == "esf"
    assert result.confidence > 0


def test_classify_bank_statement():
    text = "Банковская выписка по счёту KZ123 остаток на начало"
    result = classify_document(text, "statement.pdf")
    assert result.category == "bank"
    assert result.doc_type == "bank_statement"


def test_classify_legal_contract():
    text = "Договор поставки между ТОО и контрагентом"
    result = classify_document(text, "contract.pdf")
    assert result.category == "legal"
    assert result.doc_type == "supply_contract"


def test_classify_hr():
    text = "Трудовой договор приказ о приёме на работу"
    result = classify_document(text, "employment_contract.pdf")
    assert result.category == "hr"
    assert result.doc_type == "employment_contract"



def test_employment_beats_supply_contract_filename():
    text = "Трудовой договор между ТОО Работодатель и Иванов И.И. Должность: бухгалтер"
    result = classify_document(text, "contract.pdf")
    assert result.category == "hr"
    assert result.doc_type == "employment_contract"


def test_esf_vs_invoice():
    text = "Счёт-фактура № 55 от 01.01.2026 без электронной подписи"
    result = classify_document(text, "invoice.pdf")
    assert result.category == "accounting"
    assert result.doc_type in ("invoice", "esf")


def test_payment_order_vs_statement():
    text = "Платёжное поручение № 100 назначение платежа оплата по договору"
    result = classify_document(text, "payment.pdf")
    assert result.category == "bank"
    assert result.doc_type == "payment_order"


def test_reconciliation_act():
    text = "Акт сверки взаиморасчётов между сторонами за период"
    result = classify_document(text, "sverka.pdf")
    assert result.category == "accounting"
    assert result.doc_type == "reconciliation_act"
