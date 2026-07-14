"""Document type classification specs for Kazakhstan SME documents."""
from dataclasses import dataclass

@dataclass(frozen=True)
class DocTypeSpec:
    doc_type: str
    category: str
    positives: tuple[str, ...] = ()
    negatives: tuple[str, ...] = ()
    filename_hints: tuple[str, ...] = ()
    high_confidence: tuple[str, ...] = ()

DOC_TYPE_SPECS: tuple[DocTypeSpec, ...] = (
    DocTypeSpec("esf", "accounting", positives=("эсф", "esf", "электронная счёт-фактура", "электронная счет-фактура", "счёт-фактура электронная", "invoice vat", "ндс 12%"), negatives=("трудовой", "налоговая отчётность", "выписка"), filename_hints=("esf", "эсф"), high_confidence=("электронная счёт-фактура", "электронная счет-фактура")),
    DocTypeSpec("invoice", "accounting", positives=("счёт на оплату", "счет на оплату", "invoice for payment", "к оплате"), negatives=("эсф", "электронная"), filename_hints=("schet", "invoice")),
    DocTypeSpec("waybill", "accounting", positives=("накладная", "товарная накладная", "торг-12", "отпуск груза", "waybill"), negatives=("банковская", "выписка"), filename_hints=("naklad", "waybill", "торг12")),
    DocTypeSpec("act", "accounting", positives=("акт выполненных", "акт оказанных услуг", "акт приёма-передачи", "акт приема-передачи", "act of completion"), negatives=("сверки", "налогов"), filename_hints=("akt", "act_")),
    DocTypeSpec("payment_invoice", "accounting", positives=("инвойс", "payment request", "proforma"), filename_hints=("proforma",)),
    DocTypeSpec("reconciliation_act", "accounting", positives=("акт сверки", "сверка взаиморасчётов", "сверка взаиморасчетов", "reconciliation"), filename_hints=("sverka", "recon"), high_confidence=("акт сверки",)),
    DocTypeSpec("payment_order", "bank", positives=("платёжное поручение", "платежное поручение", "payment order", "бенефициар", "кбе"), negatives=("выписка", "statement"), filename_hints=("pp", "payment", "платеж"), high_confidence=("платёжное поручение", "платежное поручение")),
    DocTypeSpec("bank_statement", "bank", positives=("выписка по счёту", "выписка по счету", "bank statement", "остаток на начало", "обороты за период"), negatives=("платёжное поручение", "платежное поручение"), filename_hints=("statement", "vypiska", "выписка"), high_confidence=("выписка по счёту", "выписка по счету")),
    DocTypeSpec("employment_contract", "hr", positives=("трудовой договор", "employment contract", "должность", "заработная плата", "работник"), negatives=("поставки", "поставка", "supply"), filename_hints=("trudovoy", "employment"), high_confidence=("трудовой договор",)),
    DocTypeSpec("hiring_order", "hr", positives=("приказ о приёме", "приказ о приеме", "принять на работу"), filename_hints=("prikaz",)),
    DocTypeSpec("timesheet", "hr", positives=("табель учёта", "табель учета", "рабочего времени"), filename_hints=("tabel",)),
    DocTypeSpec("dismissal_order", "hr", positives=("приказ об увольнении", "увольнение", "расторжение трудового")),
    DocTypeSpec("supply_contract", "legal", positives=("договор поставки", "supply contract", "purchase contract", "formal purchase contract"), negatives=("трудовой",), filename_hints=("contract", "dogovor", "supply")),
    DocTypeSpec("service_contract", "legal", positives=("договор оказания услуг", "договор услуг", "service agreement"), negatives=("трудовой",), filename_hints=("services",)),
    DocTypeSpec("lease_contract", "legal", positives=("договор аренды", "аренда помещения", "lease agreement"), filename_hints=("lease", "arenda")),
    DocTypeSpec("framework_agreement", "legal", positives=("рамочный договор", "framework agreement"), filename_hints=("framework", "ramochn")),
    DocTypeSpec("work_contract", "legal", positives=("договор подряда", "work contract"), filename_hints=("podryad", "work")),
    DocTypeSpec("agency_agreement", "legal", positives=("агентский договор", "agency agreement"), filename_hints=("agent", "agency")),
    DocTypeSpec("poa", "legal", positives=("доверенность", "power of attorney", "уполномочивает"), filename_hints=("doverennost", "poa")),
    DocTypeSpec("charter", "legal", positives=("устав", "charter", "учредительный"), filename_hints=("ustav",)),
    DocTypeSpec("registration_certificate", "legal", positives=("свидетельство о регистрации", "выписка из реестра")),
    DocTypeSpec("word", "custom", positives=("microsoft word", "документ word"), filename_hints=(".docx", ".doc", "docx", "word")),
)

CATEGORY_KEYWORDS: dict[str, tuple[str, ...]] = {
    "accounting": ("счет-фактура", "счёт-фактура", "накладная", "акт выполненных", "invoice", "vat", "ндс", "реализация"),
    "hr": ("трудовой договор", "приказ о приеме", "приказ о приёме", "табель", "заработная плата", "увольнение"),
    "legal": ("договор поставки", "договор оказания", "лицензия", "свидетельство о регистрации", "устав", "purchase contract", "formal purchase contract", "supply contract", "contract no", "contract number"),
    "bank": ("выписка", "платежное поручение", "платёжное поручение", "bank statement", "payment order", "iban"),
    "custom": ("word document", "microsoft word", "docx", ".docx"),
}

DOC_TYPE_TO_DATASET: dict[str, str] = {
    "esf": "accounting_esf",
    "invoice": "accounting_invoice",
    "waybill": "accounting_waybill",
    "act": "accounting_act",
    "payment_invoice": "accounting_payment_invoice",
    "reconciliation_act": "accounting_reconciliation",
    "payment_order": "bank_payment_order",
    "bank_statement": "bank_statement",
    "employment_contract": "hr_employment",
    "hiring_order": "hr_hiring_order",
    "timesheet": "hr_timesheet",
    "dismissal_order": "hr_dismissal_order",
    "supply_contract": "legal_supply_contract",
    "service_contract": "legal_service_contract",
    "lease_contract": "legal_lease_contract",
    "framework_agreement": "legal_trade_contract",
    "work_contract": "legal_trade_contract",
    "agency_agreement": "legal_trade_contract",
    "poa": "legal_poa",
    "charter": "legal_charter",
    "registration_certificate": "legal_registration_certificate",
    "word": "custom_word",
}

assert len(DOC_TYPE_TO_DATASET) == len(DOC_TYPE_SPECS), "Every doc_type must have its own dataset"
