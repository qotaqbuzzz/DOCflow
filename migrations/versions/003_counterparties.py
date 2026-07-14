"""Counterparty master registry and contract party links.

Revision ID: 003
Revises: 002
Create Date: 2026-06-17
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "003"
down_revision: Union[str, None] = "002"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "counterparties",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("tenant_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("legal_name", sa.String(255)),
        sa.Column("short_name", sa.String(255)),
        sa.Column("entity_type", sa.String(50)),
        sa.Column("bin", sa.String(12)),
        sa.Column("iin", sa.String(12)),
        sa.Column("country", sa.String(100)),
        sa.Column("contact_email", sa.String(255)),
        sa.Column("contact_phone", sa.String(50)),
        sa.Column("legal_address", sa.Text),
        sa.Column("bank_account", sa.String(34)),
        sa.Column("bank_name", sa.String(255)),
        sa.Column("swift", sa.String(11)),
        sa.Column("vendor_number", sa.String(50)),
        sa.Column("fields_json", postgresql.JSONB, server_default="{}"),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.UniqueConstraint("tenant_id", "bin", name="uq_counterparty_tenant_bin"),
    )
    op.create_index("ix_counterparties_tenant_name", "counterparties", ["tenant_id", "legal_name"])

    op.create_table(
        "counterparty_sources",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("counterparty_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("counterparties.id"), nullable=False),
        sa.Column("document_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("documents.id")),
        sa.Column("extraction_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("extractions.id")),
        sa.Column("source_category", sa.String(30), nullable=False),
        sa.Column("source_role", sa.String(30)),
        sa.Column("observed_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
    )
    op.create_index("ix_counterparty_sources_cp", "counterparty_sources", ["counterparty_id"])

    op.add_column(
        "legal_contract_parties",
        sa.Column("counterparty_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("counterparties.id")),
        schema="legal",
    )


def downgrade() -> None:
    op.drop_column("legal_contract_parties", "counterparty_id", schema="legal")
    op.drop_index("ix_counterparty_sources_cp", table_name="counterparty_sources")
    op.drop_table("counterparty_sources")
    op.drop_index("ix_counterparties_tenant_name", table_name="counterparties")
    op.drop_table("counterparties")
