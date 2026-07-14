from celery import Celery

from src.config import settings

celery_app = Celery("docworkflow", broker=settings.redis_url, backend=settings.redis_url)
celery_app.conf.update(
    task_serializer="json",
    accept_content=["json"],
    result_serializer="json",
    timezone="Asia/Almaty",
    enable_utc=True,
)


@celery_app.task(name="process_document")
def process_document_task(document_id: str):
    from src.agents.orchestrator import Orchestrator
    from src.models.database import SessionLocal

    db = SessionLocal()
    try:
        orchestrator = Orchestrator(db)
        orchestrator.run_pipeline(document_id)
    finally:
        db.close()


@celery_app.task(name="process_upload")
def process_upload_task(tenant_id: str, file_data_b64: str, filename: str, mime_type: str):
    import base64
    from src.agents.orchestrator import Orchestrator
    from src.models.database import SessionLocal

    db = SessionLocal()
    try:
        file_data = base64.b64decode(file_data_b64)
        orchestrator = Orchestrator(db)
        orchestrator.process_upload(tenant_id, file_data, filename, mime_type)
    finally:
        db.close()
