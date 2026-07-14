#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

if [ ! -d .venv ]; then
  python3.12 -m venv .venv
  .venv/bin/pip install -e ".[dev]"
fi

if [ ! -d frontend/erp/node_modules ]; then
  (cd frontend/erp && npm install)
fi

mkdir -p data/storage

echo "Starting API on http://127.0.0.1:8000"
echo "ERP UI: http://127.0.0.1:5173 (run: cd frontend/erp && npm run dev)"

.venv/bin/uvicorn src.api.main:app --host 0.0.0.0 --port 8000 --reload
