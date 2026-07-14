"""Legal trade contract normalized schema.

Revision ID: 002
Revises: 001
Create Date: 2026-06-17
"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "002"
down_revision: Union[str, None] = "001"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "legal_trade_contracts",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("tenant_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("extraction_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("extractions.id")),
        sa.Column("contract_number", sa.String(100)),
        sa.Column("contract_date", sa.Date),
        sa.Column("operation_type", sa.String(20)),
        sa.Column("contract_subtype", sa.String(30)),
        sa.Column("tender_number", sa.String(50)),
        sa.Column("commodity_group", sa.String(100)),
        sa.Column("total_amount", sa.Float),
        sa.Column("currency", sa.String(10), server_default="KZT"),
        sa.Column("incoterms", sa.String(20)),
        sa.Column("payment_method", sa.String(50)),
        sa.Column("valid_from", sa.Date),
        sa.Column("valid_until", sa.Date),
        sa.Column("status", sa.String(20), server_default="active"),
        sa.Column("language", sa.String(5)),
        sa.Column("fields_json", postgresql.JSONB, server_default="{}"),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
        schema="legal",
    )
    op.create_index("ix_legal_trade_tenant_contract", "legal_trade_contracts", ["tenant_id", "contract_number"], schema="legal")

    op.create_table(
        "legal_contract_parties",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("contract_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("legal.legal_trade_contracts.id"), nullable=False),
        sa.Column("role", sa.String(20), nullable=False),
        sa.Column("name", sa.String(255)),
        sa.Column("bin", sa.String(12)),
        sa.Column("iin", sa.String(12)),
        sa.Column("rnn", sa.String(20)),
        sa.Column("address", sa.Text),
        sa.Column("country", sa.String(100)),
        sa.Column("bank_account", sa.String(34)),
        sa.Column("bank_name", sa.String(255)),
        sa.Column("contact_email", sa.String(255)),
        sa.Column("vendor_number", sa.String(50)),
        sa.Column("requisites_json", postgresql.JSONB, server_default="{}"),
        schema="legal",
    )

    op.create_table(
        "legal_contract_lines",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("contract_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("legal.legal_trade_contracts.id"), nullable=False),
        sa.Column("line_no", sa.Integer, server_default="1"),
        sa.Column("commodity", sa.String(100)),
        sa.Column("grade_class", sa.String(50)),
        sa.Column("quantity", sa.Float),
        sa.Column("unit", sa.String(20)),
        sa.Column("unit_price", sa.Float),
        sa.Column("line_amount", sa.Float),
        sa.Column("currency", sa.String(10)),
        sa.Column("origin_country", sa.String(100)),
        sa.Column("delivery_point", sa.String(255)),
        sa.Column("specifications_json", postgresql.JSONB, server_default="{}"),
        schema="legal",
    )

    op.create_table(
        "legal_contract_deadlines",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("contract_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("legal.legal_trade_contracts.id"), nullable=False),
        sa.Column("deadline_type", sa.String(30), nullable=False),
        sa.Column("due_date", sa.Date),
        sa.Column("due_date_end", sa.Date),
        sa.Column("description", sa.Text),
        schema="legal",
    )

    op.create_table(
        "legal_contract_conditions",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("contract_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("legal.legal_trade_contracts.id"), nullable=False),
        sa.Column("condition_type", sa.String(30), nullable=False),
        sa.Column("text", sa.Text),
        sa.Column("value", sa.String(255)),
        schema="legal",
    )

    op.create_table(
        "legal_payment_terms",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("contract_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("legal.legal_trade_contracts.id"), nullable=False),
        sa.Column("tranche_no", sa.Integer, server_default="1"),
        sa.Column("amount_pct", sa.Float),
        sa.Column("amount_value", sa.Float),
        sa.Column("currency", sa.String(10)),
        sa.Column("days_after_event", sa.Integer),
        sa.Column("trigger_event", sa.String(100)),
        schema="legal",
    )


def downgrade() -> None:
    op.drop_table("legal_payment_terms", schema="legal")
    op.drop_table("legal_contract_conditions", schema="legal")
    op.drop_table("legal_contract_deadlines", schema="legal")
    op.drop_table("legal_contract_lines", schema="legal")
    op.drop_table("legal_contract_parties", schema="legal")
    op.drop_index("ix_legal_trade_tenant_contract", table_name="legal_trade_contracts", schema="legal")
    op.drop_table("legal_trade_contracts", schema="legal")
