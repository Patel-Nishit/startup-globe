"""Copies data/app.db (readers' submissions and ideas) to data/backups/, keeps the newest 14,
and uploads the copy to S3 when BACKUP_S3 is set (for example s3://my-bucket/startup-globe).

Run once a day: deploy/startup-globe-backup.timer does that on the server. `python backup.py --test` checks itself.
"""
import os
import sqlite3
import subprocess
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path

from main import read_env

HERE = Path(__file__).parent
KEEP = 14


def backup(db=HERE / "data" / "app.db", folder=HERE / "data" / "backups", keep=KEEP):
    """A consistent copy even while the site writes to the database, using SQLite's own backup."""
    folder.mkdir(parents=True, exist_ok=True)
    copy = folder / f"app-{datetime.now(timezone.utc):%Y-%m-%d-%H%M}.db"
    with sqlite3.connect(db) as source, sqlite3.connect(copy) as target:
        source.backup(target)
    for old in sorted(folder.glob("app-*.db"))[:-keep]:
        old.unlink()
    return copy


def upload(copy):
    bucket = os.environ.get("BACKUP_S3", "").rstrip("/")
    if bucket:
        # The server's IAM role (or `aws configure`) gives the access; no keys live in this repo.
        subprocess.run(["aws", "s3", "cp", str(copy), f"{bucket}/{copy.name}", "--only-show-errors"], check=True)


if __name__ == "__main__":
    if "--test" in sys.argv:
        with tempfile.TemporaryDirectory() as tmp:
            db = Path(tmp) / "app.db"
            with sqlite3.connect(db) as c:
                c.execute("CREATE TABLE t (x)")
                c.execute("INSERT INTO t VALUES (42)")
            for _ in range(3):
                copy = backup(db, Path(tmp) / "b", keep=2)
            assert len(list((Path(tmp) / "b").glob("app-*.db"))) <= 2
            assert sqlite3.connect(copy).execute("SELECT x FROM t").fetchone() == (42,)
        print("backup ok")
    else:
        read_env()
        copy = backup()
        upload(copy)
        print(f"Backed up to {copy}")
