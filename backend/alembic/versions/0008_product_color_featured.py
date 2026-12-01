"""Товар: цвет и показ в баннере-карусели на главной

Revision ID: 0008
Revises: 0007
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0008"
down_revision: str | Sequence[str] | None = "0007"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("products", sa.Column("color", sa.String(16), server_default="", nullable=False))
    op.add_column("products", sa.Column("featured", sa.Boolean(), server_default="false",
                                        nullable=False))


def downgrade() -> None:
    op.drop_column("products", "featured")
    op.drop_column("products", "color")
