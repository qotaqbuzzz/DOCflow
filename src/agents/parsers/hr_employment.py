"""Rule-based parser for employment contracts."""
import re

from src.agents.parsers.common import find_bins, find_dates, normalize_date, parse_amount


def parse_employment_contract(text: str, filename: str = "") -> dict:
    combined = f"{filename}\n{text}"
    result: dict = {"doc_type": "employment_contract", "_parsed_by": "hr_employment_parser", "_dataset_id": "hr_employment"}

    name_m = re.search(r"(?:Работник|Сотрудник|Employee)[:\s]+([А-ЯЁA-Z][а-яёa-z]+(?:\s+[А-ЯЁA-Z][а-яёa-z]+)+)", combined)
    if name_m:
        result["employee_name"] = name_m.group(1).strip()

    iin_m = re.search(r"(?:ИИН|IIN)[:\s]*(\d{12})", combined, re.I)
    if iin_m:
        result["employee_iin"] = iin_m.group(1)

    emp_bin_m = re.search(r"(?:Работодатель|Employer|ТОО)[^\d]*(\d{12})", combined, re.I)
    if emp_bin_m:
        result["employer_bin"] = emp_bin_m.group(1)
    else:
        bins = [b for b in find_bins(combined) if b != result.get("employee_iin")]
        if bins:
            result["employer_bin"] = bins[-1]

    pos_m = re.search(r"(?:Должность|Position)[:\s]+(.+?)(?:\n|$)", combined, re.I)
    if pos_m:
        result["position"] = pos_m.group(1).strip()[:120]

    salary = parse_amount(combined)
    if salary:
        result["salary"] = salary

    dates = find_dates(combined)
    if dates:
        result["start_date"] = normalize_date(dates[0])
        if len(dates) > 1:
            result["end_date"] = normalize_date(dates[1])

    if "срочн" in combined.lower():
        result["contract_type"] = "fixed_term"
    elif "частичн" in combined.lower():
        result["contract_type"] = "part_time"
    else:
        result["contract_type"] = "indefinite"
    return result
