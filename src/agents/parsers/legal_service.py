"""Rule-based parser for service contracts."""
import re

from src.agents.parsers.common import find_bins, find_dates, normalize_date, parse_amount, parse_doc_number


def parse_service_contract(text: str, filename: str = "") -> dict:
    combined = f"{filename}\n{text}"
    result: dict = {
        "doc_type": "service_contract",
        "_parsed_by": "legal_service_parser",
        "_dataset_id": "legal_service_contract",
        "admin": {"document_type": "service_contract"},
    }

    num = parse_doc_number(combined)
    if num:
        result["admin"]["contract_id"] = num
        result["contract_number"] = num

    dates = find_dates(combined)
    if dates:
        result["admin"]["signing_date"] = normalize_date(dates[0])
        result["contract_date"] = result["admin"]["signing_date"]

    bins = find_bins(combined)
    parties = []
    if bins:
        parties.append({"role": "seller", "bin": bins[0]})
        if len(bins) > 1:
            parties.append({"role": "buyer", "bin": bins[1]})
    if parties:
        result["parties"] = parties

    total = parse_amount(combined)
    if total is not None:
        result["financial"] = {"total_amount": total, "currency": "KZT"}
        result["total_amount"] = total
    return result
