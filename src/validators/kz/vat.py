"""Kazakhstan VAT validation — 12% standard rate."""

VAT_RATE = 0.12
TOLERANCE = 0.02


def validate_vat(amount: float, vat_amount: float) -> tuple[bool, str | None]:
    if amount is None or vat_amount is None:
        return True, None
    expected = round(amount * VAT_RATE, 2)
    if abs(vat_amount - expected) > TOLERANCE * max(amount, 1):
        return False, f"VAT mismatch: expected ~{expected}, got {vat_amount}"
    return True, None


def validate_line_items_vat(line_items: list[dict]) -> list[dict[str, str]]:
    errors = []
    for i, item in enumerate(line_items):
        amount = item.get("amount")
        vat = item.get("vat_amount")
        if amount is not None and vat is not None:
            ok, msg = validate_vat(float(amount), float(vat))
            if not ok:
                errors.append({"field": f"line_items[{i}].vat_amount", "message": msg})
    return errors
