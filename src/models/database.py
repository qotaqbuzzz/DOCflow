from sqlalchemy import create_engine, event
from sqlalchemy.orm import DeclarativeBase, sessionmaker

from src.config import settings

connect_args = {"check_same_thread": False} if settings.database_url.startswith("sqlite") else {}
engine = create_engine(settings.database_url, pool_pre_ping=True, connect_args=connect_args)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


class Base(DeclarativeBase):
    pass


def _ensure_sqlite_columns():
    if not settings.database_url.startswith("sqlite"):
        return
    from sqlalchemy import inspect, text
    insp = inspect(engine)
    if "legal_contract_parties" in insp.get_table_names():
        cols = {c["name"] for c in insp.get_columns("legal_contract_parties")}
        if "counterparty_id" not in cols:
            with engine.begin() as conn:
                conn.execute(text("ALTER TABLE legal_contract_parties ADD COLUMN counterparty_id BLOB"))
    if "documents" in insp.get_table_names():
        cols = {c["name"] for c in insp.get_columns("documents")}
        with engine.begin() as conn:
            if "created_by_name" not in cols:
                conn.execute(text("ALTER TABLE documents ADD COLUMN created_by_name VARCHAR(255)"))
            if "created_by_user_id" not in cols:
                conn.execute(text("ALTER TABLE documents ADD COLUMN created_by_user_id BLOB"))
            if "final_pdf_uri" not in cols:
                conn.execute(text("ALTER TABLE documents ADD COLUMN final_pdf_uri VARCHAR(1024)"))
            if "final_pdf_checksum" not in cols:
                conn.execute(text("ALTER TABLE documents ADD COLUMN final_pdf_checksum VARCHAR(64)"))
            if "final_pdf_filename" not in cols:
                conn.execute(text("ALTER TABLE documents ADD COLUMN final_pdf_filename VARCHAR(512)"))
            if "final_pdf_generated_at" not in cols:
                conn.execute(text("ALTER TABLE documents ADD COLUMN final_pdf_generated_at DATETIME"))
    if "users" in insp.get_table_names():
        cols = {c["name"] for c in insp.get_columns("users")}
        if "password_hash" not in cols:
            with engine.begin() as conn:
                conn.execute(text("ALTER TABLE users ADD COLUMN password_hash VARCHAR(255)"))

    if "user_tenant_access" not in insp.get_table_names():
        with engine.begin() as conn:
            conn.execute(text(
                "CREATE TABLE IF NOT EXISTS user_tenant_access ("
                "id BLOB PRIMARY KEY, user_id BLOB NOT NULL, tenant_id BLOB NOT NULL, "
                "created_at DATETIME DEFAULT CURRENT_TIMESTAMP)"
            ))
            conn.execute(text(
                "CREATE UNIQUE INDEX IF NOT EXISTS uq_user_tenant_access "
                "ON user_tenant_access (user_id, tenant_id)"
            ))




def _repair_validation_errors():
    if not settings.database_url.startswith("sqlite"):
        return
    db = SessionLocal()
    try:
        from src.models.orm import Extraction
        changed = False
        for ext in db.query(Extraction).all():
            errors = ext.validation_errors or []
            if not errors:
                continue
            normalized = []
            fixed = False
            for item in errors:
                if isinstance(item, str):
                    normalized.append({"message": item})
                    fixed = True
                else:
                    normalized.append(item)
            if fixed:
                ext.validation_errors = normalized
                changed = True
        if changed:
            db.commit()
    finally:
        db.close()

def init_db():
    import src.models.orm  # noqa: F401
    import src.models.legal_trade  # noqa: F401
    import src.models.counterparty  # noqa: F401
    import src.models.contract_workflow  # noqa: F401
    from src.models.orm import UserTenantAccess  # noqa: F401
    Base.metadata.create_all(bind=engine)
    _ensure_sqlite_columns()
    _repair_validation_errors()


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
