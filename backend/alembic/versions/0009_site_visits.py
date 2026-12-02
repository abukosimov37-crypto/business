"""Посетители сайта: анонимный учёт по дням для отчётов

Revision ID: 0009
Revises: 0008
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0009"
down_revision: str | Sequence[str] | None = "0008"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "site_visits",
        sa.Column("day", sa.Date(), nullable=False),
        sa.Column("visitor", sa.Uuid(), nullable=False),
        sa.Column("views", sa.Integer(), server_default="1", nullable=False),
        sa.PrimaryKeyConstraint("day", "visitor"),
    )


def downgrade() -> None:
    op.drop_table("site_visits")
