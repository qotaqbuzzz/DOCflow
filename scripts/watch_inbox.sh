#!/usr/bin/env bash
# Standalone inbox watcher (if API is not running)
set -euo pipefail
cd "$(dirname "$0")/.."
echo "Watching $(pwd)/data/inbox — Ctrl+C to stop"
while true; do
  .venv/bin/python -c "from src.services.folder_ingest import scan_inbox; scan_inbox()" 2>/dev/null || true
  sleep 5
done
