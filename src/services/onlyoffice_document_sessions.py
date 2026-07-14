"""In-memory OnlyOffice session keys for persisted document editing."""
from __future__ import annotations

import hashlib

_sessions: dict[str, str] = {}


def content_key_for_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()[:32]


def get_or_create_session_key(document_id: str, content: bytes) -> str:
    existing = _sessions.get(document_id)
    if existing:
        return existing
    return reset_session_key(document_id, content)


def reset_session_key(document_id: str, content: bytes) -> str:
    key = content_key_for_bytes(content)
    _sessions[document_id] = key
    return key


def get_session_key(document_id: str) -> str | None:
    return _sessions.get(document_id)


def is_valid_callback_key(document_id: str, callback_key: str | None) -> bool:
    session_key = _sessions.get(document_id)
    if not session_key or not callback_key:
        return True
    return session_key == callback_key


def clear_session_key(document_id: str) -> None:
    _sessions.pop(document_id, None)
