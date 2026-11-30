"""Товар: для кого (мужчинам / женщинам / детям / унисекс) — разделы витрины

Revision ID: 0006
Revises: 0005
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0006"
down_revision: str | Sequence[str] | None = "0005"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("products", sa.Column("audience", sa.String(16), server_default="", nullable=False))
    op.create_index("ix_products_audience", "products", ["audience"])


def downgrade() -> None:
    op.drop_index("ix_products_audience", table_name="products")
    op.drop_column("products", "audience")
