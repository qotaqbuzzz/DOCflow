from logging.config import fileConfig

from alembic import context
from sqlalchemy import engine_from_config, pool, text

from src.config import settings
from src.models.database import Base
from src.models.legal_trade import (  # noqa: F401
    LegalContractCondition, LegalContractDeadline, LegalContractLine,
    LegalContractParty, LegalPaymentTerm, LegalTradeContract,
)
from src.models.orm import (  # noqa: F401
    AccountingInvoice, AuditEvent, BankPayment, CustomRecord,
    Document, Extraction, ExtractionJob, HrContract, LegalContract,
    SchemaRegistry, Tenant,
)

config = context.config
config.set_main_option("sqlalchemy.url", settings.database_url)
if config.config_file_name is not None:
    fileConfig(config.config_file_name)

target_metadata = Base.metadata


def run_migrations_offline():
    url = config.get_main_option("sqlalchemy.url")
    context.configure(url=url, target_metadata=target_metadata, literal_binds=True)
    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online():
    connectable = engine_from_config(
        config.get_section(config.config_ini_section, {}),
        prefix="sqlalchemy.",
        poolclass=pool.NullPool,
    )
    with connectable.connect() as connection:
        for schema in ("accounting", "hr", "legal", "bank", "custom"):
            connection.execute(text(f"CREATE SCHEMA IF NOT EXISTS {schema}"))
        connection.commit()
        context.configure(connection=connection, target_metadata=target_metadata)
        with context.begin_transaction():
            context.run_migrations()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
