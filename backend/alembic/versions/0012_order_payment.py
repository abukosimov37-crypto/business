"""Заказ: способ оплаты (при получении / Alif Mobi) и отметка «покупатель оплатил»

Revision ID: 0012
Revises: 0011
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0012"
down_revision: str | Sequence[str] | None = "0011"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("orders", sa.Column("pay_method", sa.String(8), nullable=False,
                                      server_default="cod"))
    op.add_column("orders", sa.Column("pay_claimed_at", sa.DateTime(timezone=True),
                                      nullable=True))


def downgrade() -> None:
    op.drop_column("orders", "pay_claimed_at")
    op.drop_column("orders", "pay_method")
