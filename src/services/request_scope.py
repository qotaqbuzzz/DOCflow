"""Per-request JWT scope via contextvar (set by HTTP middleware)."""
from __future__ import annotations

import uuid
from contextvars import ContextVar

_scope_user_id: ContextVar[uuid.UUID | None] = ContextVar("scope_user_id", default=None)
_scope_role: ContextVar[str | None] = ContextVar("scope_role", default=None)


def set_request_scope(user_id: uuid.UUID, role: str) -> tuple[object, object]:
    t1 = _scope_user_id.set(user_id)
    t2 = _scope_role.set(role)
    return t1, t2


def reset_request_scope(tokens: tuple[object, object]) -> None:
    t1, t2 = tokens
    _scope_user_id.reset(t1)
    _scope_role.reset(t2)


def effective_scope(
    scope_user_id: uuid.UUID | None,
    scope_role: str | None,
) -> tuple[uuid.UUID | None, str | None]:
    ctx_uid = _scope_user_id.get()
    if ctx_uid is not None:
        return ctx_uid, _scope_role.get()
    return scope_user_id, scope_role
