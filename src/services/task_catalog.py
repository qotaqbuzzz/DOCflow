"""Load document task catalog for the Task Wizard UI."""
from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path

from src.config import settings


def _tasks_path() -> Path:
    return Path(settings.schemas_dir).parent / "tasks.json"


@lru_cache(maxsize=1)
def load_task_catalog() -> dict:
    path = _tasks_path()
    if not path.is_file():
        raise FileNotFoundError(f"Task catalog not found: {path}")
    return json.loads(path.read_text())


def list_tasks(category: str | None = None) -> list[dict]:
    catalog = load_task_catalog()
    tasks = catalog.get("tasks", [])
    if not category:
        return tasks
    cat_task_id = f"create_{category}"
    return [
        t for t in tasks
        if t.get("id") == cat_task_id
        or t.get("category") == category
        or t.get("id") == "payment_request"
        or t.get("action") == "upload_tab"
    ]
