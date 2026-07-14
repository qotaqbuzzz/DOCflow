"""Initial schema with core and category tables.

Revision ID: 001
Revises:
Create Date: 2026-06-17
"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "001"
down_revision: Union[str, None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    for schema in ("accounting", "tax", "hr", "legal", "bank", "custom"):
        op.execute(f"CREATE SCHEMA IF NOT EXISTS {schema}")

    op.create_table(
        "tenants",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("bin", sa.String(12), unique=True, nullable=False),
        sa.Column("name", sa.String(255), nullable=False),
        sa.Column("industry", sa.String(100)),
        sa.Column("settings_json", postgresql.JSONB, server_default="{}"),
        sa.Column("allow_cloud_llm", sa.Boolean, server_default="false"),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
    )

    op.create_table(
        "schema_registry",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("tenant_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("tenants.id")),
        sa.Column("category", sa.String(50), nullable=False),
        sa.Column("schema_name", sa.String(255), nullable=False),
        sa.Column("schema_json", postgresql.JSONB, nullable=False),
        sa.Column("version", sa.Integer, server_default="1"),
        sa.Column("is_active", sa.Boolean, server_default="true"),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
    )

    op.create_table(
        "documents",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("tenant_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("filename", sa.String(512), nullable=False),
        sa.Column("mime_type", sa.String(128), nullable=False),
        sa.Column("category", sa.String(50)),
        sa.Column("status", sa.String(50), server_default="uploaded"),
        sa.Column("raw_uri", sa.String(1024), nullable=False),
        sa.Column("checksum", sa.String(64), nullable=False),
        sa.Column("page_count", sa.Integer, server_default="1"),
        sa.Column("page_uris", postgresql.JSONB, server_default="[]"),
        sa.Column("embedded_text", sa.Text),
        sa.Column("classification_confidence", sa.Float),
        sa.Column("language", sa.String(10)),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
    )

    op.create_table(
        "extraction_jobs",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("document_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("documents.id"), nullable=False),
        sa.Column("agent", sa.String(100), nullable=False),
        sa.Column("model", sa.String(100)),
        sa.Column("status", sa.String(50), server_default="pending"),
        sa.Column("error_message", sa.Text),
        sa.Column("started_at", sa.DateTime(timezone=True)),
        sa.Column("completed_at", sa.DateTime(timezone=True)),
    )

    op.create_table(
        "extractions",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("document_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("documents.id"), nullable=False),
        sa.Column("job_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("extraction_jobs.id")),
        sa.Column("schema_version", sa.String(50), server_default="1"),
        sa.Column("category", sa.String(50), nullable=False),
        sa.Column("fields_json", postgresql.JSONB, server_default="{}"),
        sa.Column("confidence_json", postgresql.JSONB, server_default="{}"),
        sa.Column("validation_errors", postgresql.JSONB, server_default="[]"),
        sa.Column("ocr_text", sa.Text),
        sa.Column("is_approved", sa.Boolean, server_default="false"),
        sa.Column("approved_by", sa.String(255)),
        sa.Column("approved_at", sa.DateTime(timezone=True)),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
    )

    op.create_table(
        "audit_events",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("entity_type", sa.String(50), nullable=False),
        sa.Column("entity_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("actor", sa.String(255), server_default="system"),
        sa.Column("action", sa.String(50), nullable=False),
        sa.Column("diff_json", postgresql.JSONB),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
    )

    op.create_table(
        "accounting_invoices",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("tenant_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("extraction_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("extractions.id")),
        sa.Column("doc_type", sa.String(50)),
        sa.Column("doc_number", sa.String(100)),
        sa.Column("doc_date", sa.DateTime),
        sa.Column("seller_bin", sa.String(12)),
        sa.Column("buyer_bin", sa.String(12)),
        sa.Column("total", sa.Float),
        sa.Column("vat_amount", sa.Float),
        sa.Column("currency", sa.String(10), server_default="KZT"),
        sa.Column("fields_json", postgresql.JSONB, server_default="{}"),
        schema="accounting",
    )

    op.create_table(
        "bank_payments",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("tenant_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("extraction_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("extractions.id")),
        sa.Column("doc_type", sa.String(50)),
        sa.Column("doc_number", sa.String(100)),
        sa.Column("payment_date", sa.DateTime),
        sa.Column("account_number", sa.String(34)),
        sa.Column("counterparty_bin", sa.String(12)),
        sa.Column("amount", sa.Float),
        sa.Column("purpose", sa.Text),
        sa.Column("currency", sa.String(10), server_default="KZT"),
        sa.Column("fields_json", postgresql.JSONB, server_default="{}"),
        schema="bank",
    )

    op.create_table(
        "legal_contracts",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("tenant_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("extraction_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("extractions.id")),
        sa.Column("doc_type", sa.String(50)),
        sa.Column("doc_number", sa.String(100)),
        sa.Column("doc_date", sa.DateTime),
        sa.Column("party_a_bin", sa.String(12)),
        sa.Column("party_b_bin", sa.String(12)),
        sa.Column("contract_subject", sa.Text),
        sa.Column("contract_amount", sa.Float),
        sa.Column("fields_json", postgresql.JSONB, server_default="{}"),
        schema="legal",
    )

    op.create_table(
        "tax_declarations",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("tenant_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("extraction_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("extractions.id")),
        sa.Column("doc_type", sa.String(50)),
        sa.Column("form_code", sa.String(20)),
        sa.Column("taxpayer_bin", sa.String(12)),
        sa.Column("period", sa.String(20)),
        sa.Column("amount_due", sa.Float),
        sa.Column("fields_json", postgresql.JSONB, server_default="{}"),
        schema="tax",
    )

    op.create_table(
        "hr_contracts",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("tenant_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("extraction_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("extractions.id")),
        sa.Column("doc_type", sa.String(50)),
        sa.Column("employee_iin", sa.String(12)),
        sa.Column("employer_bin", sa.String(12)),
        sa.Column("position", sa.String(255)),
        sa.Column("salary", sa.Float),
        sa.Column("fields_json", postgresql.JSONB, server_default="{}"),
        schema="hr",
    )

    op.create_table(
        "custom_records",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("tenant_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("schema_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("extraction_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("extractions.id")),
        sa.Column("fields_json", postgresql.JSONB, server_default="{}"),
        schema="custom",
    )


def downgrade() -> None:
    op.drop_table("custom_records", schema="custom")
    op.drop_table("hr_contracts", schema="hr")
    op.drop_table("tax_declarations", schema="tax")
    op.drop_table("legal_contracts", schema="legal")
    op.drop_table("bank_payments", schema="bank")
    op.drop_table("accounting_invoices", schema="accounting")
    op.drop_table("audit_events")
    op.drop_table("extractions")
    op.drop_table("extraction_jobs")
    op.drop_table("documents")
    op.drop_table("schema_registry")
    op.drop_table("tenants")
