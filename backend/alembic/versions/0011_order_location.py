"""Заказ: точка доставки на карте (широта и долгота, необязательно)

Revision ID: 0011
Revises: 0010
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0011"
down_revision: str | Sequence[str] | None = "0010"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("orders", sa.Column("lat", sa.Float(), nullable=True))
    op.add_column("orders", sa.Column("lng", sa.Float(), nullable=True))


def downgrade() -> None:
    op.drop_column("orders", "lng")
    op.drop_column("orders", "lat")
