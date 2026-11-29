"""analytics_events.visitor_key, so signed-out visitors can be told apart

A random id the visitor's browser makes once and keeps (localStorage), sent on GET /visit/{slug}
and copied by the server onto every event of that visit. It lets the server count visits the
usual way, one per visitor until 30 minutes pass with nothing from them, without an account or
an IP address: a class on one school network is still one visitor per device. Old rows and
browsers that cannot keep it stay NULL.

Revision ID: 0015
Revises: 0014
Create Date: 2026-11-28

"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0015"
down_revision: str | None = "0014"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("analytics_events", sa.Column("visitor_key", sa.String(64), nullable=True))
    # "has this visitor done anything here in the last 30 minutes?", asked on every visit
    op.create_index(
        "ix_analytics_events_project_visitor_occurred_at",
        "analytics_events",
        ["project_id", "visitor_key", "occurred_at"],
    )


def downgrade() -> None:
    op.drop_index("ix_analytics_events_project_visitor_occurred_at", table_name="analytics_events")
    op.drop_column("analytics_events", "visitor_key")
