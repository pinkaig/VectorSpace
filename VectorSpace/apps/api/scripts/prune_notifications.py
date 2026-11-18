"""Delete student notifications older than the retention period (90 days), seen or not.

The feed only ever shows the newest 20, so old rows slow nothing down; this keeps the table
from growing for ever. There is no scheduled job: whoever owns the database runs it by hand
until the team decides what scheduled jobs and database maintenance look like.

Run from apps/api (the .venv must be active, or call .venv\\Scripts\\python.exe):

    python scripts/prune_notifications.py                # dry run: how many would go
    python scripts/prune_notifications.py --days 120     # a different cutoff
    python scripts/prune_notifications.py --apply        # delete them

Nothing is deleted without --apply. It uses the database in DATABASE_URL (apps/api/.env), so
check the URL it prints before passing --apply against the hosted database.
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

# make `app` importable no matter where the script is launched from
API_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(API_DIR))

from app.config import get_settings
from app.db import SessionLocal
from app.notifications import RETENTION_DAYS, prune


def safe_url(url: str) -> str:
    """The database URL without its password, so this output can be pasted into a chat."""
    if "://" not in url or "@" not in url:
        return url
    scheme, rest = url.split("://", 1)
    credentials, host = rest.split("@", 1)
    user = credentials.split(":", 1)[0]
    return f"{scheme}://{user}:***@{host}" if ":" in credentials else url


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--days", type=int, default=RETENTION_DAYS, help=f"keep this many days (default {RETENTION_DAYS})")
    parser.add_argument("--apply", action="store_true", help="delete; without it nothing is changed")
    args = parser.parse_args()
    if args.days < 1:
        parser.error("--days must be at least 1")

    print(f"database: {safe_url(get_settings().sqlalchemy_database_url)}")
    with SessionLocal() as db:
        count = prune(db, args.days, apply=args.apply)
    if args.apply:
        print(f"deleted {count} notification(s) older than {args.days} days")
    else:
        print(f"{count} notification(s) older than {args.days} days would be deleted (dry run; add --apply)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
