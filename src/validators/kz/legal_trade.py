"""Validators for legal trade contracts."""
from src.validators.kz.bin import validate_bin
from src.validators.kz.dates import parse_kz_date, validate_date_field

TOLERANCE = 0.05


def validate_legal_trade(fields: dict, tenant_bin: str | None = None) -> tuple[list[dict], list[dict]]:
    errors: list[dict] = []
    warnings: list[dict] = []

    for field in ("contract_date", "valid_from", "valid_until"):
        if fields.get(field):
            err = validate_date_field(str(fields[field]), field)
            if err:
                errors.append(err)

    for i, party in enumerate(fields.get("parties", [])):
        if party.get("bin"):
            ok, msg = validate_bin(str(party["bin"]))
            if not ok:
                errors.append({"field": f"parties[{i}].bin", "message": msg})

    for i, line in enumerate(fields.get("lines", [])):
        qty, price, amount = line.get("quantity"), line.get("unit_price"), line.get("line_amount")
        if qty and price and amount:
            expected = round(float(qty) * float(price), 2)
            if abs(float(amount) - expected) > TOLERANCE * max(expected, 1):
                warnings.append({
                    "field": f"lines[{i}].line_amount",
                    "message": f"Expected ~{expected}, got {amount}",
                })

    total = fields.get("total_amount")
    line_sum = sum(float(ln.get("line_amount") or 0) for ln in fields.get("lines", []))
    if total and line_sum and abs(float(total) - line_sum) > TOLERANCE * max(line_sum, 1):
        warnings.append({"field": "total_amount", "message": f"Total {total} vs lines sum {line_sum}"})

    deadlines = fields.get("deadlines", [])
    for i, dl in enumerate(deadlines):
        if dl.get("due_date") and dl.get("due_date_end"):
            d1 = parse_kz_date(str(dl["due_date"]))
            d2 = parse_kz_date(str(dl["due_date_end"]))
            if d1 and d2 and d1 > d2:
                errors.append({"field": f"deadlines[{i}]", "message": "due_date after due_date_end"})

    from src.services.document_kinds import requires_parent_contract
    admin = fields.get("admin") if isinstance(fields.get("admin"), dict) else {}
    document_kind = admin.get("document_kind") or fields.get("document_kind")
    if requires_parent_contract(str(document_kind) if document_kind else None):
        parent_id = admin.get("parent_contract_id") or fields.get("parent_contract_id")
        if not parent_id or not str(parent_id).strip():
            errors.append({
                "field": "admin.parent_contract_id",
                "message": "Укажите основной договор из реестра",
            })

    if tenant_bin and not fields.get("operation_type"):
        warnings.append({"field": "operation_type", "message": "Could not determine purchase vs sales from tenant BIN"})

    from src.services.extraction_datasets import compute_party_completeness
    for i, party in enumerate(fields.get("parties", [])):
        report = compute_party_completeness(party)
        for item in report.get("missing_required", []):
            warnings.append({
                "field": f"parties[{i}].{item['path']}",
                "message": f"Counterparty required: {item['label']} ({party.get('role', 'party')})",
                "severity": "required",
            })
        for item in report.get("missing_recommended", []):
            warnings.append({
                "field": f"parties[{i}].{item['path']}",
                "message": f"Counterparty recommended: {item['label']} ({party.get('role', 'party')})",
                "severity": "recommended",
            })

    return errors, warnings


def validate_legal_completeness(fields: dict) -> tuple[list[dict], dict]:
    """Return completeness warnings and summary report."""
    from src.services.extraction_datasets import compute_completeness, completeness_warnings
    report = compute_completeness(fields, "legal_trade_contract")
    warnings = completeness_warnings(fields, "legal_trade_contract")
    return warnings, report
