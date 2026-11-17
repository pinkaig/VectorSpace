"""actors.tutorial_seen, so a student sees the editor's "Getting started" tips once per account

Before this, "seen" was remembered in the browser, so on a shared school computer only the
first student to open the editor got the tips. GET /me now answers it and
POST /me/tutorial-seen sets it when the student closes the tips.

Revision ID: 0012
Revises: 0011
Create Date: 2026-11-16

"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0012"
down_revision: str | None = "0011"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # false for everyone already on the roster: nobody has been shown the tips by the server yet
    op.add_column("actors", sa.Column("tutorial_seen", sa.Boolean(), nullable=False, server_default=sa.false()))


def downgrade() -> None:
    op.drop_column("actors", "tutorial_seen")
