"""Kazakhstan IIN (Individual Identification Number) validator."""
from datetime import datetime


def validate_iin(iin_value: str) -> tuple[bool, str | None]:
    if not iin_value:
        return False, "IIN is required"
    cleaned = iin_value.strip().replace(" ", "")
    if not cleaned.isdigit() or len(cleaned) != 12:
        return False, f"IIN must be 12 digits, got {len(cleaned)}"
    if not _checksum_valid(cleaned):
        return False, "IIN checksum invalid"
    if not _birth_date_valid(cleaned):
        return False, "IIN birth date segment invalid"
    return True, None


def _checksum_valid(value: str) -> bool:
    weights1 = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]
    weights2 = [3, 4, 5, 6, 7, 8, 9, 10, 11, 1, 2]
    digits = [int(d) for d in value]
    s = sum(d * w for d, w in zip(digits[:11], weights1)) % 11
    if s == 10:
        s = sum(d * w for d, w in zip(digits[:11], weights2)) % 11
    if s == 10:
        return False
    return digits[11] == s


def _birth_date_valid(value: str) -> bool:
    century = int(value[6])
    yy = int(value[0:2])
    mm = int(value[2:4])
    dd = int(value[4:6])
    if century in (3, 4):
        year = 1900 + yy
    elif century in (5, 6):
        year = 2000 + yy
    else:
        return True  # skip for non-standard century codes
    try:
        datetime(year, mm, dd)
        return True
    except ValueError:
        return False
