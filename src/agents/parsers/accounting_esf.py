"""Rule-based parser for Kazakhstan electronic invoices (ЭСФ)."""
import re

from src.agents.parsers.common import find_bins, find_dates, merge_parsed, normalize_date, parse_amount, parse_doc_number


def parse_esf(text: str, filename: str = "") -> dict:
    combined = f"{filename}\n{text}"
    result: dict = {"doc_type": "esf", "_parsed_by": "accounting_esf_parser", "_dataset_id": "accounting_esf"}

    m = re.search(r"(?:ЭСФ|ESF)[\s№#:]*([A-Za-z0-9/\-]+)", combined, re.I)
    result["doc_number"] = m.group(1) if m else parse_doc_number(combined)

    dates = find_dates(combined)
    if dates:
        result["doc_date"] = normalize_date(dates[0])

    bins = find_bins(combined)
    seller_m = re.search(r"(?:Поставщик|Продавец|Seller)[^\d]*(\d{12})", combined, re.I)
    buyer_m = re.search(r"(?:Покупатель|Получатель|Buyer)[^\d]*(\d{12})", combined, re.I)
    if seller_m:
        result["seller_bin"] = seller_m.group(1)
    elif bins:
        result["seller_bin"] = bins[0]
    if buyer_m:
        result["buyer_bin"] = buyer_m.group(1)
    elif len(bins) > 1:
        result["buyer_bin"] = bins[1]

    vat_m = re.search(r"(?:НДС|VAT)[:\s]*([\d\s.,]+)", combined, re.I)
    if vat_m:
        try:
            result["vat_amount"] = float(vat_m.group(1).replace(" ", "").replace(",", "."))
        except ValueError:
            pass

    total = parse_amount(combined)
    if total is not None:
        result["total"] = total

    result["currency"] = "KZT"
    return result
