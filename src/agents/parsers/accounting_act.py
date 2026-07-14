"""Rule-based parser for acts of completed work/services."""
import re

from src.agents.parsers.common import find_bins, find_dates, normalize_date, parse_amount, parse_doc_number


def parse_act(text: str, filename: str = "") -> dict:
    combined = f"{filename}\n{text}"
    result: dict = {"doc_type": "act", "_parsed_by": "accounting_act_parser", "_dataset_id": "accounting_act"}

    result["doc_number"] = parse_doc_number(combined)
    dates = find_dates(combined)
    if dates:
        result["doc_date"] = normalize_date(dates[0])

    bins = find_bins(combined)
    if bins:
        result["seller_bin"] = bins[0]
        if len(bins) > 1:
            result["buyer_bin"] = bins[1]

    for label, key in (("Исполнитель", "seller_name"), ("Заказчик", "buyer_name")):
        m = re.search(rf"{label}[:\s]+(.+?)(?:\n|БИН)", combined, re.I)
        if m:
            result[key] = m.group(1).strip()[:200]

    total = parse_amount(combined)
    if total is not None:
        result["total"] = total
    result["currency"] = "KZT"
    return result
