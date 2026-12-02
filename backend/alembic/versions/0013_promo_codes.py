"""Промокоды для сайта; в заказе — код и скидка

Revision ID: 0013
Revises: 0012
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0013"
down_revision: str | Sequence[str] | None = "0012"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "promo_codes",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("code", sa.String(32), nullable=False, unique=True),
        sa.Column("percent", sa.Integer(), nullable=True),
        sa.Column("amount_minor", sa.BigInteger(), nullable=True),
        sa.Column("min_total_minor", sa.BigInteger(), nullable=False, server_default="0"),
        sa.Column("expires_on", sa.Date(), nullable=True),
        sa.Column("max_uses", sa.Integer(), nullable=True),
        sa.Column("uses", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("created_by", sa.Integer(), sa.ForeignKey("users.id"), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False,
                  server_default=sa.func.now()),
        sa.CheckConstraint("(percent IS NULL) <> (amount_minor IS NULL)", name="promo_one_kind"),
        sa.CheckConstraint("percent IS NULL OR (percent >= 1 AND percent <= 90)",
                           name="promo_percent_range"),
        sa.CheckConstraint("amount_minor IS NULL OR amount_minor > 0",
                           name="promo_amount_positive"),
    )
    op.add_column("orders", sa.Column("promo_code", sa.String(32), nullable=True))
    op.add_column("orders", sa.Column("discount_minor", sa.BigInteger(), nullable=False,
                                      server_default="0"))


def downgrade() -> None:
    op.drop_column("orders", "discount_minor")
    op.drop_column("orders", "promo_code")
    op.drop_table("promo_codes")
