"""Document kind taxonomy for legal trade contracts."""
from __future__ import annotations

MAIN_DOCUMENT_KIND = "main_contract"

DOCUMENT_KIND_LABELS: dict[str, str] = {
    "main_contract": "Основной договор",
    "supplemental_agreement": "Дополнительное соглашение",
    "appendix": "Приложение",
    "specification": "Спецификация",
    "amendment": "Изменение условий",
    "protocol": "Протокол согласования",
}

CHILD_DOCUMENT_KINDS = frozenset(DOCUMENT_KIND_LABELS) - {MAIN_DOCUMENT_KIND}


def requires_parent_contract(document_kind: str | None) -> bool:
    if not document_kind:
        return False
    return document_kind in CHILD_DOCUMENT_KINDS


def default_document_kind(fields: dict | None) -> str:
    admin = (fields or {}).get("admin") if isinstance((fields or {}).get("admin"), dict) else {}
    kind = (admin or {}).get("document_kind") or (fields or {}).get("document_kind")
    if isinstance(kind, str) and kind in DOCUMENT_KIND_LABELS:
        return kind
    return MAIN_DOCUMENT_KIND


def ensure_document_kind(fields: dict | None) -> dict:
    out = dict(fields or {})
    admin = dict(out.get("admin") or {}) if isinstance(out.get("admin"), dict) else {}
    admin["document_kind"] = default_document_kind(out)
    out["admin"] = admin
    return out


def validate_parent_contract_binding(fields: dict | None) -> str | None:
    """Return error message when a child document kind has no parent contract link."""
    out = ensure_document_kind(fields)
    admin = out.get("admin") if isinstance(out.get("admin"), dict) else {}
    kind = admin.get("document_kind")
    if not requires_parent_contract(str(kind) if kind else None):
        return None
    parent_id = admin.get("parent_contract_id") or out.get("parent_contract_id")
    if not parent_id or not str(parent_id).strip():
        return "Укажите основной договор из реестра"
    return None
