"""One connection per unit of work. A separate file holds the read-only tour."""

import os
import sqlite3
from contextlib import closing, contextmanager
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Generic, TypeVar

from fastapi import HTTPException
from pydantic import BaseModel

ROOT = Path(__file__).resolve().parents[2]


@dataclass(frozen=True)
class Config:
    home: Path
    private: Path
    demo: bool = True
    secure: bool = False
    web: str = "http://localhost:3000"

    @classmethod
    def environment(cls):
        return cls(
            Path(os.getenv("EQUIPSENSE_HOME", ROOT / ".runtime")),
            Path(os.getenv("EQUIPSENSE_PRIVATE", ROOT / ".local-prep")),
            os.getenv("EQUIPSENSE_DEMO", "1") == "1",
            os.getenv("EQUIPSENSE_SECURE", "0") == "1",
            os.getenv("EQUIPSENSE_WEB_URL", "http://localhost:3000").rstrip("/"),
        )

    @property
    def db(self):
        return self.home / "equipsense.sqlite"


def utc():
    return datetime.now(timezone.utc)


def stamp(value=None):
    return (
        (value or utc())
        .astimezone(timezone.utc)
        .isoformat(timespec="microseconds")
        .replace("+00:00", "Z")
    )


@contextmanager
def connection(path: Path, write=False):
    # StreamingResponse can resume a synchronous CSV iterator on a different
    # worker. The connection is still private to one sequential iterator.
    with closing(sqlite3.connect(path, timeout=10, check_same_thread=False)) as db:
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA foreign_keys=ON")
        with db:
            if write:
                db.execute("BEGIN IMMEDIATE")
            yield db


def initialize(path: Path, threshold: float):
    path.parent.mkdir(parents=True, exist_ok=True)
    with connection(path) as db:
        db.execute("PRAGMA journal_mode=WAL")
        db.executescript(Path(__file__).with_name("schema.sql").read_text())
        alarm = max(0.001, min(0.999, threshold))
        db.execute("INSERT OR IGNORE INTO settings VALUES (1,?,?)", (alarm / 2, alarm))


def audit(db, username, action, detail=""):
    db.execute(
        "INSERT INTO audit(created_at,username,action,detail) VALUES (?,?,?,?)",
        (stamp(), username, action, detail),
    )


def one(db, sql, params=(), what="Record"):
    row = db.execute(sql, params).fetchone()
    if row is None:
        raise HTTPException(404, f"{what} not found")
    return dict(row)


T = TypeVar("T")


class Page(BaseModel, Generic[T]):
    items: list[T]
    total: int


def paginate(db, sql, params, limit, offset):
    total = db.execute(f"SELECT count(*) FROM ({sql})", params).fetchone()[0]
    rows = db.execute(sql + " LIMIT ? OFFSET ?", [*params, limit, offset])
    return {"items": [dict(row) for row in rows], "total": total}
