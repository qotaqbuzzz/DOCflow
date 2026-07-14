"""OnlyOffice Document Server integration for in-browser Word editing."""
from __future__ import annotations

import hashlib
import hmac
import json
import logging
import uuid
from base64 import urlsafe_b64encode
from typing import Any
import httpx

from src.config import settings

logger = logging.getLogger(__name__)


def onlyoffice_available() -> bool:
    return bool(settings.onlyoffice_enabled and settings.onlyoffice_document_server_url.strip())


def _b64url(data: bytes) -> str:
    return urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def sign_config_token(payload: dict[str, Any]) -> str | None:
    secret = (settings.onlyoffice_jwt_secret or "").strip()
    if not secret:
        return None
    header = _b64url(json.dumps({"alg": "HS256", "typ": "JWT"}, separators=(",", ":")).encode())
    body = _b64url(json.dumps(payload, separators=(",", ":")).encode())
    signing_input = f"{header}.{body}".encode()
    signature = hmac.new(secret.encode(), signing_input, hashlib.sha256).digest()
    return f"{header}.{body}.{_b64url(signature)}"


def document_key(template_id: str, updated_at: str | None) -> str:
    raw = f"{template_id}:{updated_at or '0'}"
    return hashlib.sha256(raw.encode()).hexdigest()[:32]


def content_document_key(content: bytes, fallback_id: str) -> str:
    if content:
        return hashlib.sha256(content).hexdigest()[:32]
    return hashlib.sha256(fallback_id.encode()).hexdigest()[:32]


def _public_file_url(template_id: str, tenant_id: uuid.UUID) -> str:
    base = settings.onlyoffice_public_api_base.rstrip("/")
    return f"{base}/legal/templates/{template_id}/docx?tenant_id={tenant_id}"


def _callback_url(template_id: str, tenant_id: uuid.UUID) -> str:
    base = settings.onlyoffice_public_api_base.rstrip("/")
    return f"{base}/legal/templates/{template_id}/onlyoffice-callback?tenant_id={tenant_id}"


def _public_draft_url(draft_id: str) -> str:
    base = settings.onlyoffice_public_api_base.rstrip("/")
    return f"{base}/documents/onlyoffice-draft/{draft_id}/docx"


def _public_document_file_url(document_id: str, *, version: str | None = None) -> str:
    base = settings.onlyoffice_public_api_base.rstrip("/")
    url = f"{base}/documents/{document_id}/onlyoffice-file"
    if version:
        url = f"{url}?v={version}"
    return url


def _document_callback_url(document_id: str) -> str:
    base = settings.onlyoffice_public_api_base.rstrip("/")
    return f"{base}/documents/{document_id}/onlyoffice-callback"




def _document_permissions(*, review_only: bool, plain_view: bool) -> dict[str, bool]:
    if plain_view:
        return {
            "edit": False,
            "review": False,
            "comment": False,
            "download": True,
        }
    # Draft edit and markup view: review-only workflow (all changes tracked).
    return {
        "edit": False,
        "review": True,
        "comment": True,
        "download": True,
    }


def _review_customization(*, review_only: bool, plain_view: bool) -> dict[str, Any]:
    if plain_view:
        return {"reviewDisplay": "markup"}
    if review_only:
        return {
            "reviewDisplay": "markup",
            "showReviewChanges": True,
            "hideReviewDisplay": False,
        }
    return {
        "trackChanges": True,
        "reviewDisplay": "markup",
        "showReviewChanges": True,
        "hideReviewDisplay": False,
    }


def build_document_editor_config(
    *,
    document_id: str,
    filename: str,
    content_key: str,
    user_id: str = "draft-user",
    user_name: str = "Юрист",
    mode: str = "edit",
    review_only: bool = False,
) -> dict[str, Any]:
    if not onlyoffice_available():
        raise ValueError("OnlyOffice is not configured")

    plain_view = mode == "view" and not review_only
    editor_mode = "view" if review_only else mode
    read_only = plain_view or review_only
    config: dict[str, Any] = {
        "document": {
            "fileType": "docx",
            "key": content_key,
            "title": filename or "document.docx",
            "url": _public_document_file_url(document_id, version=content_key),
            "permissions": _document_permissions(review_only=review_only, plain_view=plain_view),
        },
        "documentType": "word",
        "editorConfig": {
            "callbackUrl": _document_callback_url(document_id),
            "lang": "ru",
            "mode": editor_mode,
            "user": {"id": user_id, "name": user_name},
            "customization": {
                "autosave": not read_only,
                "forcesave": not read_only,
                "compactToolbar": False,
                "review": _review_customization(review_only=review_only, plain_view=plain_view),
            },
        },
    }
    token = sign_config_token(config)
    if token:
        config["token"] = token
    return {
        "documentServerUrl": settings.onlyoffice_document_server_url.rstrip("/"),
        "config": config,
    }


def _draft_callback_url(draft_id: str) -> str:
    base = settings.onlyoffice_public_api_base.rstrip("/")
    return f"{base}/documents/onlyoffice-draft/{draft_id}/onlyoffice-callback"


def build_draft_editor_config(
    *,
    draft_id: str,
    filename: str,
    content_key: str,
    user_id: str = "create-user",
    user_name: str = "Юрист",
    mode: str = "edit",
) -> dict[str, Any]:
    if not onlyoffice_available():
        raise ValueError("OnlyOffice is not configured")

    is_view = mode == "view"
    config: dict[str, Any] = {
        "document": {
            "fileType": "docx",
            "key": content_key,
            "title": filename or "contract.docx",
            "url": _public_draft_url(draft_id),
            "permissions": {
                "edit": not is_view,
                "review": not is_view,
                "comment": not is_view,
                "download": True,
            },
        },
        "documentType": "word",
        "editorConfig": {
            "callbackUrl": _draft_callback_url(draft_id),
            "lang": "ru",
            "mode": mode,
            "user": {"id": user_id, "name": user_name},
            "customization": {
                "autosave": not is_view,
                "forcesave": not is_view,
                "compactToolbar": False,
                "toolbar": mode == "edit",
                "review": (
                    {"reviewDisplay": "markup"}
                    if is_view
                    else {"trackChanges": True, "reviewDisplay": "markup"}
                ),
            },
        },
    }
    token = sign_config_token(config)
    if token:
        config["token"] = token
    return {
        "documentServerUrl": settings.onlyoffice_document_server_url.rstrip("/"),
        "config": config,
    }


def build_template_editor_config(
    *,
    template_id: str,
    tenant_id: uuid.UUID,
    filename: str,
    content_key: str,
    user_id: str = "legal-user",
    user_name: str = "Юрист",
) -> dict[str, Any]:
    if not onlyoffice_available():
        raise ValueError("OnlyOffice is not configured")

    config: dict[str, Any] = {
        "document": {
            "fileType": "docx",
            "key": content_key,
            "title": filename or "template.docx",
            "url": _public_file_url(template_id, tenant_id),
        },
        "documentType": "word",
        "editorConfig": {
            "callbackUrl": _callback_url(template_id, tenant_id),
            "lang": "ru",
            "mode": "edit",
            "user": {"id": user_id, "name": user_name},
            "customization": {
                "autosave": True,
                "forcesave": True,
                "compactToolbar": False,
            },
        },
    }
    token = sign_config_token(config)
    if token:
        config["token"] = token
    return {
        "documentServerUrl": settings.onlyoffice_document_server_url.rstrip("/"),
        "config": config,
    }


def should_save_callback(status: int | None) -> bool:
    return status in (2, 6)


async def download_edited_document(download_url: str) -> bytes:
    async with httpx.AsyncClient(timeout=120.0, follow_redirects=True) as client:
        resp = await client.get(download_url)
        resp.raise_for_status()
        return resp.content


def apply_callback_file_to_template(
    db,
    template_id: uuid.UUID,
    tenant_id: uuid.UUID,
    file_data: bytes,
    filename: str | None = None,
    callback_key: str | None = None,
) -> bool:
    import hashlib

    from src.services.legal_templates import (
        get_template,
        get_template_docx_bytes,
        upload_template_docx,
    )

    tpl = get_template(db, str(template_id), tenant_id)
    session_key = (tpl or {}).get("onlyoffice_session_key")
    if callback_key and session_key and callback_key != session_key:
        logger.info(
            "Ignoring stale OnlyOffice callback for template %s (session %s, callback %s)",
            template_id,
            session_key,
            callback_key,
        )
        return False

    existing = get_template_docx_bytes(db, str(template_id), tenant_id)
    if existing and hashlib.sha256(existing).digest() == hashlib.sha256(file_data).digest():
        return False

    upload_template_docx(
        db,
        template_id,
        tenant_id,
        file_data,
        filename or "template.docx",
    )
    return True
