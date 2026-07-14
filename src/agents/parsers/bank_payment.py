"""Rule-based parser for платёжное поручение."""
import re

from src.agents.parsers.common import find_bins, find_dates, normalize_date, parse_amount, parse_doc_number


def parse_payment_order(text: str, filename: str = "") -> dict:
    combined = f"{filename}\n{text}"
    result: dict = {"doc_type": "payment_order", "_parsed_by": "bank_payment_parser", "_dataset_id": "bank_payment_order"}

    result["doc_number"] = parse_doc_number(combined)
    dates = find_dates(combined)
    if dates:
        result["payment_date"] = normalize_date(dates[0])

    acc_m = re.search(r"(?:Счёт|Счет|Account|IBAN)[:\sKZ]*([KZ0-9]{15,22})", combined, re.I)
    if acc_m:
        result["account_number"] = acc_m.group(1)

    bins = find_bins(combined)
    if bins:
        result["counterparty_bin"] = bins[-1]

    purpose_m = re.search(r"(?:Назначение платежа|Purpose)[:\s]*(.+?)(?:\n|$)", combined, re.I)
    if purpose_m:
        result["purpose"] = purpose_m.group(1).strip()[:500]

    amount = parse_amount(combined)
    if amount is not None:
        result["amount"] = amount
    result["currency"] = "KZT"
    return result
