"""Rule-based parser for bank statements."""
import re

from src.agents.parsers.common import find_dates, normalize_date, parse_amount


def parse_bank_statement(text: str, filename: str = "") -> dict:
    combined = f"{filename}\n{text}"
    result: dict = {"doc_type": "bank_statement", "_parsed_by": "bank_statement_parser", "_dataset_id": "bank_statement"}

    acc_m = re.search(r"(?:счё?ту|Account)\s*:?\s*(KZ[A-Z0-9]{10,20})", combined, re.I)
    if not acc_m:
        acc_m = re.search(r"\b(KZ[A-Z0-9]{10,20})\b", combined, re.I)
    if acc_m:
        result["account_number"] = acc_m.group(1)

    dates = find_dates(combined)
    if len(dates) >= 2:
        result["statement_period_from"] = normalize_date(dates[0])
        result["statement_period_to"] = normalize_date(dates[-1])
    elif dates:
        result["statement_period_from"] = normalize_date(dates[0])

    open_m = re.search(r"(?:остаток на начало|opening balance)[:\s]*([\d\s.,]+)", combined, re.I)
    close_m = re.search(r"(?:остаток на конец|closing balance)[:\s]*([\d\s.,]+)", combined, re.I)
    if open_m:
        try:
            result["opening_balance"] = float(open_m.group(1).replace(" ", "").replace(",", "."))
        except ValueError:
            pass
    if close_m:
        try:
            result["closing_balance"] = float(close_m.group(1).replace(" ", "").replace(",", "."))
        except ValueError:
            pass

    transactions = []
    for line in combined.splitlines():
        dm = re.search(r"(\d{2}\.\d{2}\.\d{4})", line)
        am = re.search(r"([\d\s]+[,.]\d{2})", line)
        if dm and am:
            try:
                transactions.append({
                    "date": normalize_date(dm.group(1)),
                    "amount": float(am.group(1).replace(" ", "").replace(",", ".")),
                    "purpose": line.strip()[:200],
                })
            except ValueError:
                continue
    if transactions:
        result["transactions"] = transactions[:100]
    result["currency"] = "KZT"
    return result
