"""Schema registry service — load and manage category/custom schemas."""
import json
import uuid
from pathlib import Path

from sqlalchemy.orm import Session

from src.config import settings
from src.models.orm import SchemaRegistry

from src.agents.doc_type_specs import DOC_TYPE_TO_DATASET

BUILTIN_SCHEMAS = ["accounting", "hr", "legal", "bank"]
BUILTIN_DATASETS = sorted(
    set(DOC_TYPE_TO_DATASET.values()) | {"counterparty", "legal_trade_contract", "bank_payment"}
)


def load_builtin_schemas() -> dict[str, dict]:
    schemas = {}
    schema_dir = Path(settings.schemas_dir)
    for name in BUILTIN_SCHEMAS:
        path = schema_dir / f"{name}.json"
        if path.exists():
            schemas[name] = json.loads(path.read_text())
    return schemas


def register_custom_schema(
    db: Session,
    tenant_id: uuid.UUID,
    schema_name: str,
    fields: list[dict],
    description: str | None = None,
) -> SchemaRegistry:
    schema_json = {
        "schema_id": str(uuid.uuid4()),
        "schema_name": schema_name,
        "category": "custom",
        "description": description,
        "fields": fields,
    }
    entry = SchemaRegistry(
        tenant_id=tenant_id,
        category="custom",
        schema_name=schema_name,
        schema_json=schema_json,
    )
    db.add(entry)
    db.flush()
    return entry


def get_schema_for_category(db: Session, category: str, tenant_id=None) -> dict | None:
    if category in BUILTIN_SCHEMAS:
        schemas = load_builtin_schemas()
        return schemas.get(category)

    q = db.query(SchemaRegistry).filter(
        SchemaRegistry.category == category,
        SchemaRegistry.is_active.is_(True),
    )
    if tenant_id:
        q = q.filter(SchemaRegistry.tenant_id == tenant_id)
    entry = q.first()
    return entry.schema_json if entry else None


def load_builtin_datasets() -> dict[str, dict]:
    from src.services.extraction_datasets import load_dataset
    return {name: load_dataset(name) for name in BUILTIN_DATASETS}


def get_dataset_for_category_name(category: str) -> dict | None:
    from src.services.extraction_datasets import get_dataset_for_category, load_dataset
    dataset_id = get_dataset_for_category(category)
    return load_dataset(dataset_id) if dataset_id else None


def seed_builtin_datasets(db: Session) -> None:
    from src.services.extraction_datasets import load_dataset
    for dataset_id in BUILTIN_DATASETS:
        spec = load_dataset(dataset_id)
        existing = db.query(SchemaRegistry).filter(
            SchemaRegistry.category == spec["category"],
            SchemaRegistry.schema_name == dataset_id,
        ).first()
        if existing:
            continue
        db.add(SchemaRegistry(
            tenant_id=None,
            category=spec["category"],
            schema_name=dataset_id,
            schema_json={**spec, "kind": "extraction_dataset"},
            version=spec.get("version", 1),
            is_active=True,
        ))
    db.commit()
