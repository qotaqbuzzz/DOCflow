"""Password hashing and JWT authentication."""
from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone

import bcrypt
import jwt
from fastapi import HTTPException
from sqlalchemy.orm import Session

from src.config import settings
from src.models.orm import User
from src.services.tenant_access import get_user_tenant_ids

DEFAULT_ADMIN_EMAIL = "admin@local"


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")


def verify_password(password: str, password_hash: str | None) -> bool:
    if not password_hash:
        return False
    try:
        return bcrypt.checkpw(password.encode("utf-8"), password_hash.encode("utf-8"))
    except ValueError:
        return False


def create_access_token(user: User) -> str:
    expires = datetime.now(timezone.utc) + timedelta(hours=settings.jwt_expire_hours)
    payload = {
        "sub": str(user.id),
        "role": user.role,
        "exp": expires,
    }
    return jwt.encode(payload, settings.jwt_secret, algorithm="HS256")


def decode_access_token(token: str) -> dict:
    try:
        return jwt.decode(token, settings.jwt_secret, algorithms=["HS256"])
    except jwt.PyJWTError as exc:
        raise HTTPException(401, "Недействительный или просроченный токен") from exc


def user_from_token(db: Session, token: str) -> User:
    payload = decode_access_token(token)
    user_id = payload.get("sub")
    if not user_id:
        raise HTTPException(401, "Недействительный токен")
    user = db.query(User).filter(User.id == uuid.UUID(str(user_id)), User.is_active.is_(True)).first()
    if not user:
        raise HTTPException(401, "Пользователь не найден или отключён")
    return user


def authenticate_user(db: Session, email: str, password: str) -> User:
    normalized = email.strip().lower()
    if not normalized or not password:
        raise HTTPException(400, "Укажите email и пароль")
    user = (
        db.query(User)
        .filter(User.email.isnot(None))
        .filter(User.email.ilike(normalized))
        .filter(User.is_active.is_(True))
        .first()
    )
    if not user or not verify_password(password, user.password_hash):
        raise HTTPException(401, "Неверный email или пароль")
    return user


def set_user_password(db: Session, user: User, password: str) -> None:
    cleaned = password.strip()
    if len(cleaned) < 6:
        raise HTTPException(400, "Пароль должен быть не короче 6 символов")
    user.password_hash = hash_password(cleaned)


def serialize_auth_user(db: Session, user: User) -> dict:
    return {
        "id": str(user.id),
        "tenant_id": str(user.tenant_id),
        "full_name": user.full_name,
        "email": user.email,
        "role": user.role,
        "is_active": user.is_active,
        "tenant_ids": [str(tid) for tid in get_user_tenant_ids(db, user.id)],
    }


def ensure_default_admin_credentials(db: Session) -> int:
    """Set email/password for administrator accounts that lack credentials."""
    updated = 0
    admins = db.query(User).filter(User.role == "administrator", User.is_active.is_(True)).all()
    for user in admins:
        changed = False
        if not user.email:
            user.email = DEFAULT_ADMIN_EMAIL
            changed = True
        if not user.password_hash:
            user.password_hash = hash_password(settings.default_admin_password)
            changed = True
        if changed:
            updated += 1
    if updated:
        db.flush()
    return updated
