"""Shared pagination helpers for list endpoints."""
from typing import Any

from sqlalchemy.orm import Query

DEFAULT_LIMIT = 50
MAX_LIMIT = 200


def clamp_limit(limit: int | None) -> int:
    if limit is None or limit < 1:
        return DEFAULT_LIMIT
    return min(limit, MAX_LIMIT)


def paginate_query(query: Query, limit: int | None, offset: int | None) -> tuple[list[Any], int]:
    lim = clamp_limit(limit)
    off = max(offset or 0, 0)
    total = query.count()
    items = query.offset(off).limit(lim).all()
    return items, total


def page_response(items: list[Any], total: int, limit: int, offset: int) -> dict:
    return {"items": items, "total": total, "limit": limit, "offset": offset}
