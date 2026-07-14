"""Contract lifecycle — control points and expiring contracts."""
from __future__ import annotations

import uuid
from datetime import date, datetime, timedelta, timezone

from sqlalchemy.orm import Session

from src.models.contract_workflow import ContractControlPoint
from src.models.legal_trade import LegalTradeContract


def list_expiring_contracts(db: Session, days: int = 30, limit: int = 50):
    threshold = date.today() + timedelta(days=days)
    rows = (
        db.query(LegalTradeContract)
        .filter(LegalTradeContract.valid_until.isnot(None))
        .filter(LegalTradeContract.valid_until <= threshold)
        .order_by(LegalTradeContract.valid_until.asc())
        .limit(limit)
        .all()
    )
    return [
        {
            "id": str(r.id),
            "contract_number": r.contract_number,
            "valid_until": str(r.valid_until),
            "days_left": (r.valid_until - date.today()).days if r.valid_until else None,
            "status": r.status,
        }
        for r in rows
    ]


def seed_control_points_from_deadlines(db: Session, contract_id: uuid.UUID, fields: dict) -> int:
    deadlines = fields.get("deadlines") if isinstance(fields.get("deadlines"), list) else []
    count = 0
    for item in deadlines:
        if not isinstance(item, dict):
            continue
        title = item.get("description") or item.get("milestone") or "Контрольная точка"
        due = item.get("due_date") or item.get("date")
        due_dt = None
        if due:
            try:
                due_dt = datetime.fromisoformat(str(due))
            except ValueError:
                due_dt = None
        db.add(ContractControlPoint(
            contract_id=contract_id,
            title=str(title),
            due_date=due_dt,
            status="pending",
        ))
        count += 1
    return count
