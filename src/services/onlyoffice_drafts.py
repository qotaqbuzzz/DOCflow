"""Short-lived DOCX drafts for OnlyOffice preview during contract creation."""
from __future__ import annotations

import hashlib
import time
import uuid
from dataclasses import dataclass, field

TTL_SECONDS = 3600

_drafts: dict[str, "DraftEntry"] = {}


@dataclass
class DraftEntry:
    data: bytes
    filename: str
    content_key: str
    expires_at: float
    onlyoffice_session_key: str | None = field(default=None)


def _cleanup() -> None:
    now = time.time()
    for draft_id in [k for k, v in _drafts.items() if v.expires_at <= now]:
        _drafts.pop(draft_id, None)


def content_key_for_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()[:32]


def store_draft(*, data: bytes, filename: str, content_key: str | None = None) -> str:
    _cleanup()
    draft_id = uuid.uuid4().hex
    resolved_key = content_key or content_key_for_bytes(data)
    _drafts[draft_id] = DraftEntry(
        data=data,
        filename=filename,
        content_key=resolved_key,
        expires_at=time.time() + TTL_SECONDS,
    )
    return draft_id


def get_draft(draft_id: str) -> DraftEntry | None:
    _cleanup()
    entry = _drafts.get(draft_id)
    if not entry or entry.expires_at <= time.time():
        _drafts.pop(draft_id, None)
        return None
    return entry


def set_draft_session_key(draft_id: str, session_key: str) -> None:
    entry = get_draft(draft_id)
    if entry:
        entry.onlyoffice_session_key = session_key


def update_draft(
    draft_id: str,
    *,
    data: bytes,
    filename: str | None = None,
    callback_key: str | None = None,
) -> str | None:
    """Persist edited draft bytes from OnlyOffice callback. Returns new content_key or None."""
    entry = get_draft(draft_id)
    if not entry:
        return None
    session_key = entry.onlyoffice_session_key
    if callback_key and session_key and callback_key != session_key:
        return None
    if entry.data and hashlib.sha256(entry.data).digest() == hashlib.sha256(data).digest():
        return entry.content_key
    entry.data = data
    if filename:
        entry.filename = filename
    entry.content_key = content_key_for_bytes(data)
    entry.expires_at = time.time() + TTL_SECONDS
    return entry.content_key
