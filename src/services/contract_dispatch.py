"""Dispatch contracts to counterparties (stub integrations)."""
from __future__ import annotations

import uuid

from sqlalchemy.orm import Session

from src.models.contract_workflow import ContractDispatchLog


CHANNELS = ("email", "diadoc", "sbis")


def dispatch_to_counterparty(
    db: Session,
    document_id: uuid.UUID,
    channel: str = "email",
    recipient: str | None = None,
    contract_id: uuid.UUID | None = None,
    notes: str | None = None,
) -> dict:
    if channel not in CHANNELS:
        raise ValueError(f"Unsupported channel: {channel}")
    log = ContractDispatchLog(
        document_id=document_id,
        contract_id=contract_id,
        channel=channel,
        recipient=recipient,
        status="sent",
        notes=notes or f"Stub dispatch via {channel}",
    )
    db.add(log)
    db.flush()
    return {
        "id": str(log.id),
        "channel": channel,
        "status": log.status,
        "recipient": recipient,
        "message": "Документ зарегистрирован для отправки (stub)",
    }
