"""User tenant access for cross-company roles.

Revision ID: 007
Revises: 006
Create Date: 2026-06-28
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "007"
down_revision: Union[str, None] = "006"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "user_tenant_access",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("tenant_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
    )
    op.create_index("ix_user_tenant_access_user_id", "user_tenant_access", ["user_id"])
    op.create_index("ix_user_tenant_access_tenant_id", "user_tenant_access", ["tenant_id"])
    op.create_unique_constraint("uq_user_tenant_access", "user_tenant_access", ["user_id", "tenant_id"])


def downgrade() -> None:
    op.drop_constraint("uq_user_tenant_access", "user_tenant_access", type_="unique")
    op.drop_index("ix_user_tenant_access_tenant_id", table_name="user_tenant_access")
    op.drop_index("ix_user_tenant_access_user_id", table_name="user_tenant_access")
    op.drop_table("user_tenant_access")
