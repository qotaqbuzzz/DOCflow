# Extraction Datasets

Machine-readable catalogs of **necessary extractions** per document category. Each dataset spec defines:

- **sections** — logical field groups (e.g. admin, parties, financial)
- **fields** — `path`, `label`, `type`, `priority` (`required` | `recommended` | `optional`)
- **alternates** — legacy/flat JSON paths checked if primary path is empty
- **db_target** — production table.column mapping after HITL approval

## Files

| File | Category | Description |
|---|---|---|
| `legal_trade_contract.json` | legal | Trade/supply contracts (purchase & sales of goods) |

## Usage

- **Validation**: `compute_completeness(fields, dataset_id)` in `src/services/extraction_datasets.py`
- **API**: `GET /api/v1/datasets`, `GET /api/v1/datasets/{id}`
- **UI**: Extraction Datasets browser + Review Queue completeness meter

## Path syntax

- Dot notation: `admin.contract_id`, `financial.currency`
- Array filter: `parties[role=seller].bin` — matches party object where `role == seller`
- Alternates: `contract_number` checked if `admin.contract_id` is empty

## Adding a new category

1. Create `docs/datasets/{dataset_id}.json` following `legal_trade_contract.json`
2. Register in `BUILTIN_DATASETS` in `src/services/schema_registry.py`
3. Wire completeness in category validator
