"""Заказ: согласие покупателя на обработку персональных данных (когда и какая редакция)

Revision ID: 0010
Revises: 0009
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0010"
down_revision: str | Sequence[str] | None = "0009"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("orders", sa.Column("consent_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("orders", sa.Column("consent_version", sa.String(16), nullable=True))


def downgrade() -> None:
    op.drop_column("orders", "consent_version")
    op.drop_column("orders", "consent_at")
