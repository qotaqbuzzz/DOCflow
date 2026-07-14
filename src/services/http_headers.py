"""HTTP response header helpers."""
from __future__ import annotations

from urllib.parse import quote


def content_disposition_header(filename: str, disposition: str = "inline") -> dict[str, str]:
    """Build a Content-Disposition header safe for Cyrillic and other non-ASCII names."""
    name = (filename or "document").replace("\n", "").replace("\r", "").replace('"', "'")
    ascii_fallback = name.encode("ascii", "ignore").decode().strip()
    if not ascii_fallback or ascii_fallback.startswith("."):
        ext = name.rsplit(".", 1)[-1] if "." in name else ""
        ascii_fallback = f"document.{ext}" if ext else "document"
    encoded = quote(name, safe="")
    value = f'{disposition}; filename="{ascii_fallback}"; filename*=UTF-8\'\'{encoded}'
    return {"Content-Disposition": value}
