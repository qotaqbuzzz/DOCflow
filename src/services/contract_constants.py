"""Shared constants for legal contract workflows."""
TRADE_DOC_TYPES = frozenset({
    "supply_contract",
    "service_contract",
    "lease_contract",
})

NON_TRADE_LEGAL_DOC_TYPES = frozenset({
    "poa",
    "charter",
    "registration_certificate",
})

TRADE_DATASET_ID = "legal_trade_contract"

DOC_TYPE_TO_SUBTYPE = {
    "supply_contract": "supply",
    "service_contract": "service",
    "lease_contract": "lease",
}


DEFAULT_TRADE_DOC_TYPE = "supply_contract"


def prepare_legal_trade_fields(fields: dict | None) -> dict:
    """Ensure legal trade fields are ready for draft contract sync."""
    from src.agents.doc_type_specs import DOC_TYPE_TO_DATASET
    from src.services.document_kinds import ensure_document_kind

    out = ensure_document_kind(dict(fields or {}))
    doc_type = out.get("doc_type")
    if not doc_type or doc_type == "unknown":
        out["doc_type"] = DEFAULT_TRADE_DOC_TYPE
        doc_type = out["doc_type"]
    elif doc_type not in DOC_TYPE_TO_DATASET:
        out["doc_type"] = DEFAULT_TRADE_DOC_TYPE
        doc_type = out["doc_type"]
    if not out.get("contract_subtype"):
        out["contract_subtype"] = DOC_TYPE_TO_SUBTYPE.get(str(doc_type), "supply")
    if out.get("_template_id") and out.get("_dataset_id"):
        pass
    else:
        mapped = DOC_TYPE_TO_DATASET.get(str(doc_type))
        out["_dataset_id"] = mapped or TRADE_DATASET_ID
    return out
