"""Validation agent — KZ-specific rules before DB write."""
from sqlalchemy.orm import Session

from src.models.schemas import ValidationResult
from src.validators.kz import (
    check_duplicate, parse_kz_date, validate_bin, validate_date_field,
    validate_iin, validate_line_items_vat, validate_vat,
)

BIN_FIELDS = {"seller_bin", "buyer_bin", "party_a_bin", "party_b_bin", "counterparty_bin", "employer_bin", "taxpayer_bin"}
IIN_FIELDS = {"employee_iin"}
DATE_FIELDS = {"doc_date", "contract_date", "payment_date", "due_date", "issue_date", "start_date", "end_date", "valid_from", "valid_until"}


def validate_extraction(
    db: Session,
    tenant_id,
    category: str,
    fields: dict,
) -> ValidationResult:
    errors: list[dict] = []
    warnings: list[dict] = []

    for field in BIN_FIELDS:
        if field in fields and fields[field]:
            ok, msg = validate_bin(str(fields[field]))
            if not ok:
                errors.append({"field": field, "message": msg})

    for field in IIN_FIELDS:
        if field in fields and fields[field]:
            ok, msg = validate_iin(str(fields[field]))
            if not ok:
                errors.append({"field": field, "message": msg})

    for field in DATE_FIELDS:
        if field in fields and fields[field]:
            err = validate_date_field(str(fields[field]), field)
            if err:
                errors.append(err)

    if category == "accounting":
        subtotal = fields.get("subtotal") or fields.get("total")
        vat = fields.get("vat_amount")
        if subtotal and vat:
            ok, msg = validate_vat(float(subtotal), float(vat))
            if not ok:
                warnings.append({"field": "vat_amount", "message": msg})
        line_items = fields.get("line_items", [])
        if line_items:
            errors.extend(validate_line_items_vat(line_items))

    if fields.get("currency") and fields["currency"] != "KZT":
        warnings.append({"field": "currency", "message": f"Non-KZT currency: {fields['currency']}"})


    if category == "legal":
        from src.models.orm import Tenant
        from src.validators.kz.legal_trade import validate_legal_trade
        tenant = db.query(Tenant).filter(Tenant.id == tenant_id).first()
        from src.validators.kz.legal_trade import validate_legal_completeness
        le, lw = validate_legal_trade(fields, tenant.bin if tenant else None)
        errors.extend(le)
        warnings.extend(lw)
        cw, _ = validate_legal_completeness(fields)
        warnings.extend(cw)
        dup_num = fields.get("contract_number")
        if dup_num:
            from src.models.legal_trade import LegalTradeContract
            existing = db.query(LegalTradeContract).filter(
                LegalTradeContract.tenant_id == tenant_id,
                LegalTradeContract.contract_number == dup_num,
            ).first()
            if existing:
                warnings.append({"field": "contract_number", "message": f"Duplicate contract: {dup_num}"})
        return ValidationResult(is_valid=len(errors) == 0, errors=errors, warnings=warnings)

    counterparty = fields.get("seller_bin") or fields.get("counterparty_bin") or fields.get("party_a_bin")
    dup = check_duplicate(db, tenant_id, category, fields.get("doc_number"), counterparty, fields.get("doc_date"))
    if dup:
        warnings.append(dup)

    return ValidationResult(is_valid=len(errors) == 0, errors=errors, warnings=warnings)
