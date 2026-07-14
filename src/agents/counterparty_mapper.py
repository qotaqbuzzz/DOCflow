"""Map category-specific extraction fields to counterparty profiles."""
from __future__ import annotations

import re

_ENTITY_SUFFIXES = re.compile(
    r"\b(LLP|TOO|JSC|DMCC|LTD|LLC|INC|GMBH|AG|SA|PLC)\.?\s*$",
    re.IGNORECASE,
)


def _pick(*values):
    for v in values:
        if v is None:
            continue
        if isinstance(v, str) and not v.strip():
            continue
        return v
    return None


def _nested(flat: dict) -> dict:
    """Build nested profile sections from flat party/accounting/bank fields."""
    identity = {
        "legal_name": _pick(flat.get("legal_name"), flat.get("name")),
        "short_name": flat.get("short_name"),
        "entity_type": flat.get("entity_type"),
        "country": flat.get("country"),
        "default_role": flat.get("role") or flat.get("default_role"),
    }
    tax = {
        "bin": _pick(flat.get("bin"), flat.get("tax_id")),
        "iin": flat.get("iin"),
        "rnn": flat.get("rnn"),
        "kbe": flat.get("kbe"),
        "foreign_tax_id": flat.get("foreign_tax_id"),
    }
    contacts = {
        "signatory_name": _pick(flat.get("signatory_name"), flat.get("signatory")),
        "signatory_title": flat.get("signatory_title"),
        "authority_reference": flat.get("authority_reference"),
        "contact_email": _pick(flat.get("contact_email"), flat.get("email")),
        "contact_phone": _pick(flat.get("contact_phone"), flat.get("phone")),
        "website": flat.get("website"),
    }
    address = {
        "legal_address": _pick(flat.get("legal_address"), flat.get("address")),
        "postal_address": flat.get("postal_address"),
        "city": flat.get("city"),
        "region": flat.get("region"),
    }
    banking = {
        "bank_name": flat.get("bank_name"),
        "bank_account": _pick(flat.get("bank_account"), flat.get("iban"), flat.get("counterparty_account")),
        "swift": flat.get("swift"),
        "correspondent_bank": flat.get("correspondent_bank"),
        "account_currency": flat.get("account_currency"),
    }
    commercial = {
        "vendor_number": flat.get("vendor_number"),
        "customer_number": flat.get("customer_number"),
        "notes": flat.get("notes"),
    }
    return {
        "identity": {k: v for k, v in identity.items() if v is not None},
        "tax_registration": {k: v for k, v in tax.items() if v is not None},
        "contacts": {k: v for k, v in contacts.items() if v is not None},
        "address": {k: v for k, v in address.items() if v is not None},
        "banking": {k: v for k, v in banking.items() if v is not None},
        "commercial": {k: v for k, v in commercial.items() if v is not None},
        **{k: v for k, v in flat.items() if k not in {
            "legal_name", "name", "short_name", "entity_type", "country", "role", "default_role",
            "bin", "tax_id", "iin", "rnn", "kbe", "foreign_tax_id",
            "signatory_name", "signatory", "signatory_title", "authority_reference",
            "contact_email", "email", "contact_phone", "phone", "website",
            "legal_address", "address", "postal_address", "city", "region",
            "bank_name", "bank_account", "iban", "counterparty_account", "swift",
            "correspondent_bank", "account_currency",
            "vendor_number", "customer_number", "notes",
        }},
    }


def normalize_legal_name(name: str | None) -> str | None:
    if not name:
        return None
    n = name.strip().casefold()
    n = _ENTITY_SUFFIXES.sub("", n).strip()
    return n or None


def from_legal_party(party: dict) -> dict:
    flat = dict(party)
    if not flat.get("legal_name") and flat.get("name"):
        flat["legal_name"] = flat["name"]
    return _nested(flat)


def from_accounting(fields: dict, role: str) -> dict:
    prefix = role
    bin_val = fields.get(f"{prefix}_bin")
    name = fields.get(f"{prefix}_name")
    if not name and bin_val:
        name = f"BIN {bin_val}"
    flat = {
        "role": role,
        "legal_name": name,
        "bin": bin_val,
        "address": fields.get(f"{prefix}_address"),
        "bank_account": fields.get(f"{prefix}_bank_account"),
        "bank_name": fields.get(f"{prefix}_bank_name"),
    }
    return _nested({k: v for k, v in flat.items() if v is not None})


def from_bank_payment(fields: dict) -> dict:
    flat = {
        "role": "counterparty",
        "legal_name": fields.get("counterparty_name"),
        "bin": fields.get("counterparty_bin"),
        "bank_account": fields.get("counterparty_account"),
        "bank_name": fields.get("bank_name"),
    }
    return _nested({k: v for k, v in flat.items() if v is not None})


def profile_to_row(profile: dict) -> dict:
    """Flatten nested profile to Counterparty ORM column dict."""
    identity = profile.get("identity") or {}
    tax = profile.get("tax_registration") or {}
    contacts = profile.get("contacts") or {}
    address = profile.get("address") or {}
    banking = profile.get("banking") or {}
    commercial = profile.get("commercial") or {}
    return {
        "legal_name": identity.get("legal_name") or profile.get("legal_name") or profile.get("name"),
        "short_name": identity.get("short_name"),
        "entity_type": identity.get("entity_type"),
        "bin": tax.get("bin") or profile.get("bin"),
        "iin": tax.get("iin") or profile.get("iin"),
        "country": identity.get("country") or profile.get("country"),
        "contact_email": contacts.get("contact_email") or profile.get("contact_email"),
        "contact_phone": contacts.get("contact_phone") or profile.get("contact_phone"),
        "legal_address": address.get("legal_address") or profile.get("address") or profile.get("legal_address"),
        "bank_account": banking.get("bank_account") or profile.get("bank_account"),
        "bank_name": banking.get("bank_name") or profile.get("bank_name"),
        "swift": banking.get("swift") or profile.get("swift"),
        "vendor_number": commercial.get("vendor_number") or profile.get("vendor_number"),
        "fields_json": profile,
    }
