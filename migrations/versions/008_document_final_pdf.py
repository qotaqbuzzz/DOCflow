"""Final PDF artifact for executed contracts.

Revision ID: 008
Revises: 007
Create Date: 2026-07-01
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "008"
down_revision: Union[str, None] = "007"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("documents", sa.Column("final_pdf_uri", sa.String(1024), nullable=True))
    op.add_column("documents", sa.Column("final_pdf_checksum", sa.String(64), nullable=True))
    op.add_column("documents", sa.Column("final_pdf_filename", sa.String(512), nullable=True))
    op.add_column("documents", sa.Column("final_pdf_generated_at", sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    op.drop_column("documents", "final_pdf_generated_at")
    op.drop_column("documents", "final_pdf_filename")
    op.drop_column("documents", "final_pdf_checksum")
    op.drop_column("documents", "final_pdf_uri")
