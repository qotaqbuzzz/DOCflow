"""Rule-based parser for reconciliation acts (акт сверки)."""
import re

from src.agents.parsers.common import find_bins, find_dates, normalize_date, parse_amount, parse_doc_number


def parse_reconciliation_act(text: str, filename: str = "") -> dict:
    combined = f"{filename}\n{text}"
    result: dict = {
        "doc_type": "reconciliation_act",
        "_parsed_by": "accounting_reconciliation_parser",
        "_dataset_id": "accounting_reconciliation",
    }

    result["doc_number"] = parse_doc_number(combined)
    dates = find_dates(combined)
    if dates:
        result["doc_date"] = normalize_date(dates[0])
        if len(dates) > 1:
            result["period_to"] = normalize_date(dates[-1])

    bins = find_bins(combined)
    if bins:
        result["party_a_bin"] = bins[0]
        if len(bins) > 1:
            result["party_b_bin"] = bins[1]

    balance = parse_amount(combined)
    if balance is not None:
        result["closing_balance"] = balance
    result["currency"] = "KZT"
    return result
