"""Helpers for counterparty profile fields."""
from __future__ import annotations


def counterparty_signatory_name(fields_json: dict | None) -> str | None:
    """Resolve director / signatory name from stored counterparty profile."""
    if not isinstance(fields_json, dict):
        return None
    contacts = fields_json.get("contacts")
    if isinstance(contacts, dict):
        for key in ("signatory_name", "director_name"):
            value = contacts.get(key)
            if isinstance(value, str) and value.strip():
                return value.strip()
    for key in ("signatory_name", "director_name"):
        value = fields_json.get(key)
        if isinstance(value, str) and value.strip():
            return value.strip()
    return None
