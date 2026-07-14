"""Rule-based parser for goods waybills (накладная)."""
import re

from src.agents.parsers.common import find_bins, find_dates, normalize_date, parse_doc_number


def parse_waybill(text: str, filename: str = "") -> dict:
    combined = f"{filename}\n{text}"
    result: dict = {"doc_type": "waybill", "_parsed_by": "accounting_waybill_parser", "_dataset_id": "accounting_waybill"}

    result["doc_number"] = parse_doc_number(combined)
    dates = find_dates(combined)
    if dates:
        result["doc_date"] = normalize_date(dates[0])

    bins = find_bins(combined)
    if bins:
        result["seller_bin"] = bins[0]
        if len(bins) > 1:
            result["buyer_bin"] = bins[1]

    line_items = []
    for m in re.finditer(r"(\d+[,.]?\d*)\s*(?:кг|т|шт|ton|kg)\b", combined, re.I):
        line_items.append({"quantity": float(m.group(1).replace(",", ".")), "unit": "unit"})
    if line_items:
        result["line_items"] = line_items[:20]
    result["currency"] = "KZT"
    return result
