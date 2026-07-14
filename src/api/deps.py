"""FastAPI dependencies for authentication and request scoping."""
from __future__ import annotations

import uuid

from fastapi import Depends, Header, HTTPException, Query
from sqlalchemy.orm import Session

from src.config import settings
from src.models.database import get_db
from src.models.orm import User
from src.services.auth import user_from_token


def _load_user_by_id(db: Session, user_id: uuid.UUID) -> User | None:
    return db.query(User).filter(User.id == user_id, User.is_active.is_(True)).first()


def resolve_scope(
    db: Session,
    authorization: str | None,
    scope_user_id: uuid.UUID | None,
    scope_role: str | None,
) -> tuple[uuid.UUID | None, str | None]:
    """Prefer JWT actor; fall back to legacy query params in dev mode."""
    if authorization and authorization.lower().startswith("bearer "):
        token = authorization.split(" ", 1)[1].strip()
        user = user_from_token(db, token)
        return user.id, user.role

    if scope_user_id:
        user = _load_user_by_id(db, scope_user_id)
        if user:
            return user.id, scope_role or user.role
        if not settings.dev_mode:
            raise HTTPException(401, "Пользователь не найден")

    if not settings.dev_mode:
        raise HTTPException(401, "Требуется авторизация")

    return scope_user_id, scope_role


def get_scope(
    db: Session = Depends(get_db),
    authorization: str | None = Header(default=None),
    scope_user_id: uuid.UUID | None = Query(default=None),
    scope_role: str | None = Query(default=None),
) -> tuple[uuid.UUID | None, str | None]:
    return resolve_scope(db, authorization, scope_user_id, scope_role)


def get_current_user(
    db: Session = Depends(get_db),
    authorization: str | None = Header(default=None),
    scope_user_id: uuid.UUID | None = Query(default=None),
) -> User:
    if authorization and authorization.lower().startswith("bearer "):
        token = authorization.split(" ", 1)[1].strip()
        return user_from_token(db, token)

    if settings.dev_mode and scope_user_id:
        user = _load_user_by_id(db, scope_user_id)
        if user:
            return user

    raise HTTPException(401, "Требуется авторизация")
