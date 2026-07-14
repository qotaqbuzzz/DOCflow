"""Document creator columns.

Revision ID: 006
Revises: 005
Create Date: 2026-06-28
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "006"
down_revision: Union[str, None] = "005"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("documents", sa.Column("created_by_user_id", postgresql.UUID(as_uuid=True), nullable=True))
    op.add_column("documents", sa.Column("created_by_name", sa.String(255), nullable=True))
    op.create_foreign_key(
        "fk_documents_created_by_user_id",
        "documents",
        "users",
        ["created_by_user_id"],
        ["id"],
    )
    op.create_index("ix_documents_created_by_user_id", "documents", ["created_by_user_id"])


def downgrade() -> None:
    op.drop_index("ix_documents_created_by_user_id", table_name="documents")
    op.drop_constraint("fk_documents_created_by_user_id", "documents", type_="foreignkey")
    op.drop_column("documents", "created_by_name")
    op.drop_column("documents", "created_by_user_id")
