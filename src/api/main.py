import logging

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from starlette.middleware.base import BaseHTTPMiddleware

from src.api.routes import router
from src.api.auth_routes import router as auth_router
from src.config import settings

logging.basicConfig(level=logging.INFO)



class JwtScopeMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request, call_next):
        from src.models.database import SessionLocal
        from src.services.auth import user_from_token
        from src.services.request_scope import reset_request_scope, set_request_scope

        auth = request.headers.get("authorization")
        tokens = None
        if auth and auth.lower().startswith("bearer "):
            token = auth.split(" ", 1)[1].strip()
            db = SessionLocal()
            try:
                user = user_from_token(db, token)
                tokens = set_request_scope(user.id, user.role)
            except HTTPException:
                pass
            finally:
                db.close()
        try:
            return await call_next(request)
        finally:
            if tokens is not None:
                reset_request_scope(tokens)


app = FastAPI(
    title="KZ SME Document Workflow",
    description="Agentic document-to-database pipeline for Kazakhstan SMEs",
    version="0.1.0",
)

app.add_middleware(JwtScopeMiddleware)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(router)
app.include_router(auth_router)


@app.on_event("startup")
def on_startup():
    from src.models.database import SessionLocal, init_db
    from src.models.orm import Tenant
    from src.services.inbox_watcher import watcher

    init_db()

    db = SessionLocal()
    try:
        if not db.query(Tenant).filter(Tenant.bin == settings.default_tenant_bin).first():
            db.add(Tenant(
                bin=settings.default_tenant_bin,
                name="Demo TOO Almaty",
                industry="trade",
                allow_cloud_llm=settings.allow_cloud_llm,
            ))
            db.commit()
        else:
            tenant = db.query(Tenant).filter(Tenant.bin == settings.default_tenant_bin).first()
            if tenant and tenant.allow_cloud_llm != settings.allow_cloud_llm:
                tenant.allow_cloud_llm = settings.allow_cloud_llm
                db.commit()
    finally:
        db.close()

    db = SessionLocal()
    try:
        from src.models.orm import Tenant
        from src.services.tenant_access import ensure_user_tenant_access_rows
        from src.services.tenant_cleanup import DEMO_SEED_BINS, cleanup_disposable_tenants
        from src.services.user_seed import ensure_missing_demo_users

        ensure_user_tenant_access_rows(db)
        from src.services.auth import ensure_default_admin_credentials
        creds = ensure_default_admin_credentials(db)
        stats = cleanup_disposable_tenants(db)
        repaired = 0
        for demo_bin in DEMO_SEED_BINS:
            tenant = db.query(Tenant).filter(Tenant.bin == demo_bin).first()
            if tenant:
                repaired += ensure_missing_demo_users(db, tenant.id)
        if stats["tenants_removed"] or stats.get("cloned_users_trimmed") or repaired or creds:
            db.commit()
            logging.info(
                "Cleanup: %d test tenants, %d users removed, %d cloned users trimmed",
                stats["tenants_removed"],
                stats["users_removed"],
                stats.get("cloned_users_trimmed", 0),
            )
    finally:
        db.close()

    db = SessionLocal()
    try:
        from src.services.user_seed import seed_all_tenant_users
        seed_all_tenant_users(db)
        db.commit()
    finally:
        db.close()

    db = SessionLocal()
    try:
        from src.services.document_scope import backfill_document_creators
        from src.services.company_profile import seed_default_company_profiles
        updated = backfill_document_creators(db)
        seeded = seed_default_company_profiles(db)
        if updated or seeded:
            db.commit()
    finally:
        db.close()

    db = SessionLocal()
    try:
        from src.services.schema_registry import seed_builtin_datasets
        seed_builtin_datasets(db)
    finally:
        db.close()

    db = SessionLocal()
    try:
        from src.models.legal_trade import LegalContractParty
        from scripts.backfill_counterparties import backfill
        if db.query(LegalContractParty).filter(LegalContractParty.counterparty_id.is_(None)).count():
            backfill(db)
    finally:
        db.close()

    watcher.start()


@app.on_event("shutdown")
def on_shutdown():
    from src.services.inbox_watcher import watcher
    watcher.stop()


@app.get("/")
def root():
    from src.services.folder_ingest import inbox_status
    inbox = inbox_status()
    return {
        "service": "KZ SME Document Workflow",
        "dev_mode": settings.dev_mode,
        "docs": "/docs",
        "inbox_dir": inbox["inbox_dir"],
        "pending_files": inbox["pending_count"],
    }
