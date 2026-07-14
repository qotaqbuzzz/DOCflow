"""Electronic signature provider abstraction (stub for NCA RK / Kaspi Sign)."""
from __future__ import annotations

import uuid
from dataclasses import dataclass


@dataclass
class SignatureResult:
    ok: bool
    provider: str
    signature_id: str | None = None
    message: str = ""


class SignatureProvider:
    name = "stub"

    def sign_document(self, document_id: uuid.UUID, signer: str, comment: str | None = None) -> SignatureResult:
        return SignatureResult(
            ok=True,
            provider=self.name,
            signature_id=f"stub-sig-{document_id.hex[:12]}",
            message="Подпись зарегистрирована (stub). Подключите НУЦ РК для production.",
        )


def get_signature_provider(name: str = "stub") -> SignatureProvider:
    return SignatureProvider()
