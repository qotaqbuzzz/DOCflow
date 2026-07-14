"""Kazakhstan BIN (Business Identification Number) validator."""


def validate_bin(bin_value: str) -> tuple[bool, str | None]:
    if not bin_value:
        return False, "BIN is required"
    cleaned = bin_value.strip().replace(" ", "")
    if not cleaned.isdigit() or len(cleaned) != 12:
        return False, f"BIN must be 12 digits, got {len(cleaned)}"
    if not _checksum_valid(cleaned):
        return False, "BIN checksum invalid"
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
