"""actors.rooms_new_seen, so the "New" badge on the editor's rooms button shows once per account

The same pattern as tutorial_seen (0012): saved on the account, not in the browser, so on a
shared school computer every student still gets the badge. GET /me now answers it and
POST /me/rooms-new-seen sets it when the student first presses the rooms button.

Revision ID: 0014
Revises: 0013
Create Date: 2026-11-24

"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0014"
down_revision: str | None = "0013"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # false for everyone already on the roster: nobody has pressed the rooms button since the badge was added
    op.add_column("actors", sa.Column("rooms_new_seen", sa.Boolean(), nullable=False, server_default=sa.false()))


def downgrade() -> None:
    op.drop_column("actors", "rooms_new_seen")
