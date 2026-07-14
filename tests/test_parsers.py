from src.agents.parsers.accounting_act import parse_act
from src.agents.parsers.accounting_esf import parse_esf
from src.agents.parsers.accounting_reconciliation import parse_reconciliation_act
from src.agents.parsers.accounting_waybill import parse_waybill
from src.agents.parsers.bank_payment import parse_payment_order
from src.agents.parsers.bank_statement import parse_bank_statement
from src.agents.parsers.hr_employment import parse_employment_contract
from src.agents.parsers.legal_service import parse_service_contract

ESF_TEXT = """
Электронная счёт-фактура ЭСФ № ESF-2026-001
Дата: 17.06.2026
Поставщик БИН: 600101000123
Покупатель БИН: 123456789012
НДС: 12 000.00
Итого: 112 000.00 KZT
"""

PAYMENT_TEXT = """
Платёжное поручение № PP-100
Дата: 18.06.2026
Счёт: KZ86125KZT1002200336
Бенефициар БИН 210987654321
Назначение платежа: Оплата по договору
Сумма: 50 000.00
"""

ACT_TEXT = """
Акт выполненных работ № A-12
Дата: 15.06.2026
Исполнитель БИН 600101000123
Заказчик БИН 123456789012
Итого: 250 000.00
"""


def test_parse_esf():
    result = parse_esf(ESF_TEXT, "esf.pdf")
    assert result["doc_type"] == "esf"
    assert result["doc_number"] == "ESF-2026-001"
    assert result["seller_bin"] == "600101000123"
    assert result["buyer_bin"] == "123456789012"
    assert result["total"] == 112000.0


def test_parse_payment_order():
    result = parse_payment_order(PAYMENT_TEXT, "payment.pdf")
    assert result["doc_type"] == "payment_order"
    assert result["doc_number"] == "PP-100"
    assert result["counterparty_bin"] == "210987654321"
    assert result["amount"] == 50000.0


def test_parse_act():
    result = parse_act(ACT_TEXT, "act.pdf")
    assert result["doc_type"] == "act"
    assert result["seller_bin"] == "600101000123"
    assert result["total"] == 250000.0


def test_parse_waybill():
    text = "Товарная накладная № WB-1\nДата 10.06.2026\nБИН 600101000123\nБИН 123456789012\n100 кг"
    result = parse_waybill(text)
    assert result["doc_type"] == "waybill"
    assert result["line_items"]


def test_parse_bank_statement():
    text = "Выписка по счёту KZ86125KZT1002200336\n01.06.2026 - 30.06.2026\nОстаток на начало 1000.00\n18.06.2026 500.00 оплата"
    result = parse_bank_statement(text)
    assert result["doc_type"] == "bank_statement"
    assert result["account_number"]
    assert result.get("transactions")


def test_parse_employment_contract():
    text = "Трудовой договор\nРаботник: Иванов Иван Иванович\nИИН: 900101300123\nБИН 123456789012\nДолжность: Бухгалтер\n01.03.2026"
    result = parse_employment_contract(text)
    assert result["doc_type"] == "employment_contract"
    assert result["employee_iin"] == "900101300123"
    assert result["employer_bin"] == "123456789012"



def test_parse_service_contract():
    text = "Договор оказания услуг № SVC-9\n01.01.2026\nБИН 600101000123\nБИН 123456789012\nИтого 99 000.00"
    result = parse_service_contract(text)
    assert result["doc_type"] == "service_contract"
    assert result["contract_number"] == "SVC-9"


def test_parse_reconciliation_act():
    text = "Акт сверки взаиморасчётов № R-1\n15.06.2026\nБИН 600101000123\nБИН 123456789012\nИтого 0.00"
    result = parse_reconciliation_act(text)
    assert result["doc_type"] == "reconciliation_act"
    assert result["party_a_bin"] == "600101000123"
