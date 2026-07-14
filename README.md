# KZ SME Document Workflow

Agentic pipeline: ingest documents → classify → extract → validate → HITL review → load to category datasets.

## Quick Start (Local Dev — no Docker)

```bash
cd "/Users/raimbek/Desktop/DEVOPS/OCR + documentworkflow"
python3.12 -m venv .venv && source .venv/bin/activate
pip install -e ".[dev]" streamlit
./scripts/start_dev.sh
```

In another terminal (ERP UI — recommended):
```bash
cd frontend/erp && npm install && npm run dev
```

Or use the legacy Streamlit reviewer:
```bash
streamlit run frontend/review_app.py
```

- **API:** http://localhost:8000/docs
- **ERP UI:** http://localhost:5173
- **Legacy Review UI:** http://localhost:8501

One-command API start:
```bash
./scripts/start_erp.sh
```
- **Demo tenant BIN:** 123456789012

### Try a demo document

```bash
TENANT_ID=$(python -c "from src.models.database import SessionLocal; from src.models.orm import Tenant; db=SessionLocal(); print(db.query(Tenant).first().id)")

curl -G -X POST "http://localhost:8000/api/v1/documents/ingest-text" \
  --data-urlencode "tenant_id=$TENANT_ID" \
  --data-urlencode "filename=esf_demo.txt" \
  --data-urlencode "text=Электронная счёт-фактура ЭСФ № SF-001. Дата: 17.06.2026. Поставщик БИН: 600101000123."
```

Then open the Review UI to approve/reject.

## Production (Docker)

```bash
cp .env.example .env
# Set DEV_MODE=false and DATABASE_URL to PostgreSQL
docker compose up -d
alembic upgrade head
```

## Categories

accounting, tax, hr, legal, bank, custom — see `docs/schemas/`.


## Folder Inbox (drop files)

Copy or move documents into:

```
data/inbox/
```

The API watches this folder every 5 seconds and processes new files automatically.

- **Processed** files move to `data/inbox/processed/`
- **Failed** files move to `data/inbox/failed/`
- **Multi-tenant:** use `data/inbox/{12-digit-BIN}/` subfolders

Supported: PDF, PNG, JPEG, TIFF, DOC, DOCX, XLS, XLSX

Check status: `GET /api/v1/inbox/status`  
Manual scan: `POST /api/v1/inbox/scan`
