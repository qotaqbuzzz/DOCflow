"""Multi-step contract approval workflow."""
from __future__ import annotations

import json
import uuid
from datetime import datetime, timezone
from pathlib import Path

from sqlalchemy.orm import Session

from src.models.contract_workflow import (
    ContractApprovalInstance,
    ContractApprovalLog,
    ContractApprovalTask,
)
from src.models.orm import Document
from src.models.enums import DocumentStatus

_ROUTES_DIR = Path(__file__).resolve().parents[2] / "docs" / "approval_routes"


def load_route(route_id: str = "legal_default") -> dict:
    path = _ROUTES_DIR / f"{route_id}.json"
    if not path.is_file():
        return {"id": route_id, "steps": [{"role": "lawyer", "label": "Юрист"}]}
    return json.loads(path.read_text())


def start_approval(db: Session, document_id: uuid.UUID, tenant_id: uuid.UUID, route_id: str = "legal_default") -> ContractApprovalInstance:
    existing = db.query(ContractApprovalInstance).filter(
        ContractApprovalInstance.document_id == document_id,
        ContractApprovalInstance.status == "in_progress",
    ).first()
    if existing:
        return existing

    route = load_route(route_id)
    instance = ContractApprovalInstance(
        document_id=document_id,
        tenant_id=tenant_id,
        route_id=route.get("id", route_id),
        status="in_progress",
        current_step=0,
    )
    db.add(instance)
    db.flush()

    for idx, step in enumerate(route.get("steps", [])):
        db.add(ContractApprovalTask(
            instance_id=instance.id,
            step_index=idx,
            role=step.get("role", "reviewer"),
            label=step.get("label", step.get("role", "Reviewer")),
            status="pending" if idx == 0 else "waiting",
        ))

    db.add(ContractApprovalLog(
        instance_id=instance.id,
        actor="system",
        action="started",
        comment=f"Route {route_id}",
    ))
    doc = db.query(Document).filter(Document.id == document_id).first()
    if doc:
        doc.status = DocumentStatus.PENDING_APPROVAL if hasattr(DocumentStatus, "PENDING_APPROVAL") else "pending_approval"
    db.flush()
    return instance


def get_pending_tasks(
    db: Session,
    tenant_id: uuid.UUID | None = None,
    role: str | None = None,
) -> list[dict]:
    q = db.query(ContractApprovalTask).join(ContractApprovalInstance).filter(
        ContractApprovalTask.status == "pending",
        ContractApprovalInstance.status == "in_progress",
    )
    if tenant_id:
        q = q.filter(ContractApprovalInstance.tenant_id == tenant_id)
    if role:
        q = q.filter(ContractApprovalTask.role == role)
    result = []
    for task in q.all():
        inst = db.query(ContractApprovalInstance).filter(ContractApprovalInstance.id == task.instance_id).first()
        result.append({
            "task_id": str(task.id),
            "document_id": str(inst.document_id) if inst else None,
            "role": task.role,
            "label": task.label,
            "step_index": task.step_index,
        })
    return result


def complete_task(db: Session, task_id: uuid.UUID, actor: str, action: str = "approved", comment: str | None = None) -> dict:
    task = db.query(ContractApprovalTask).filter(ContractApprovalTask.id == task_id).first()
    if not task:
        raise ValueError("Task not found")
    if task.status != "pending":
        raise ValueError("Task is not pending")

    task.status = "approved" if action == "approved" else "rejected"
    task.actor = actor
    task.comment = comment
    task.completed_at = datetime.now(timezone.utc)

    instance = db.query(ContractApprovalInstance).filter(ContractApprovalInstance.id == task.instance_id).first()
    db.add(ContractApprovalLog(
        instance_id=instance.id,
        task_id=task.id,
        actor=actor,
        action=action,
        comment=comment,
    ))

    if action == "rejected":
        instance.status = "rejected"
        instance.completed_at = datetime.now(timezone.utc)
        doc = db.query(Document).filter(Document.id == instance.document_id).first()
        if doc:
            doc.status = DocumentStatus.REJECTED
        db.flush()
        return {"status": "rejected", "document_id": str(instance.document_id)}

    next_task = db.query(ContractApprovalTask).filter(
        ContractApprovalTask.instance_id == instance.id,
        ContractApprovalTask.step_index == task.step_index + 1,
    ).first()
    if next_task:
        next_task.status = "pending"
        instance.current_step = next_task.step_index
        db.flush()
        return {"status": "in_progress", "document_id": str(instance.document_id), "next_step": next_task.label}

    instance.status = "approved"
    instance.completed_at = datetime.now(timezone.utc)
    doc = db.query(Document).filter(Document.id == instance.document_id).first()
    if doc:
        doc.status = DocumentStatus.DRAFT
    db.flush()
    return {"status": "approved", "document_id": str(instance.document_id), "ready_for_final_review": True}


def approval_sheet(db: Session, document_id: uuid.UUID) -> list[dict]:
    instance = db.query(ContractApprovalInstance).filter(
        ContractApprovalInstance.document_id == document_id,
    ).order_by(ContractApprovalInstance.created_at.desc()).first()
    if not instance:
        return []
    logs = db.query(ContractApprovalLog).filter(
        ContractApprovalLog.instance_id == instance.id,
    ).order_by(ContractApprovalLog.created_at).all()
    return [
        {
            "actor": log.actor,
            "action": log.action,
            "comment": log.comment,
            "created_at": str(log.created_at),
        }
        for log in logs
    ]
