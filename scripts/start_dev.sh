#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

if [ ! -d .venv ]; then
  python3.12 -m venv .venv
  .venv/bin/pip install -e ".[dev]"
fi

mkdir -p data/storage

echo "Starting API on http://localhost:8000"
echo "API docs: http://localhost:8000/docs"
echo "Review UI: streamlit run frontend/review_app.py"

.venv/bin/uvicorn src.api.main:app --host 0.0.0.0 --port 8000 --reload
