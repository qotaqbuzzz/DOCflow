"""Date parsing and validation for KZ documents (DD.MM.YYYY)."""
from datetime import date, datetime


def parse_kz_date(value: str) -> date | None:
    if not value:
        return None
    value = value.strip()
    for fmt in ("%d.%m.%Y", "%Y-%m-%d", "%d/%m/%Y"):
        try:
            return datetime.strptime(value, fmt).date()
        except ValueError:
            continue
    return None


def validate_date_field(value: str, field_name: str) -> dict | None:
    if not value:
        return None
    if parse_kz_date(value) is None:
        return {"field": field_name, "message": f"Invalid date format: {value}"}
    return None
