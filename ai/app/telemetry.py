"""A log of every question the assistants answer, and readers' thumbs up/down, in a small SQLite file.

For each question: which assistant, the question (optional, LOG_QUESTION_TEXT), which passages were retrieved
and their scores, whether any were relevant, how long the first word and the whole answer took, the tokens
used (including prompt cache reads and writes), the estimated cost, and any error. Login cookies and the
admin's or client's data are never stored. Rows older than LOG_RETENTION_DAYS are deleted.

`uv run python -m app.report` summarizes it.
"""

import json
import sqlite3
import threading
import time
from datetime import UTC, datetime, timedelta
from pathlib import Path

from .models import cache_tokens, cost_of

SCHEMA = """
CREATE TABLE IF NOT EXISTS question (
    id TEXT PRIMARY KEY,
    created_at TEXT NOT NULL,          -- UTC, ISO 8601
    assistant TEXT NOT NULL,           -- public, client or admin
    model TEXT,
    question TEXT,                     -- NULL when LOG_QUESTION_TEXT=false
    retrieved TEXT NOT NULL,           -- JSON: [{source, section, vector, keyword, rerank}]
    had_sources INTEGER NOT NULL,      -- 0 when nothing relevant was found (the assistant says it doesn't know)
    first_token_ms INTEGER,
    total_ms INTEGER,
    input_tokens INTEGER,              -- all input, including cache reads and writes
    output_tokens INTEGER,
    cache_read_tokens INTEGER,
    cache_write_tokens INTEGER,
    cost_usd REAL,
    error TEXT,
    guardrail TEXT,                    -- the check that blocked something, e.g. answer:personal_info
    guard_cost_usd REAL,               -- what the guard checks cost
    catalog_filter TEXT,               -- the catalog limits applied, e.g. "products in Hardwood priced at most $5.00"
    filter_cost_usd REAL               -- what turning the question into those limits cost
);
CREATE INDEX IF NOT EXISTS question_created_at ON question (created_at);
CREATE TABLE IF NOT EXISTS feedback (
    question_id TEXT PRIMARY KEY REFERENCES question (id) ON DELETE CASCADE,
    rating TEXT NOT NULL CHECK (rating IN ('up', 'down')),
    created_at TEXT NOT NULL
);
"""

MAX_QUESTION_CHARS = 500


def now() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds")


PRUNE_EVERY_SECONDS = 86_400


class QuestionLog:
    """Thread-safe; one connection shared by the app. path=None turns logging off."""

    def __init__(self, path: Path | None, keep_question_text: bool = True, retention_days: int = 90):
        self.keep_question_text = keep_question_text
        self.retention_days = retention_days
        self.lock = threading.Lock()
        self.db = None
        if path:
            Path(path).parent.mkdir(parents=True, exist_ok=True)
            self.db = sqlite3.connect(path, check_same_thread=False)
            self.db.row_factory = sqlite3.Row
            self.db.execute("PRAGMA foreign_keys = ON")
            self.db.executescript(SCHEMA)
            self._add_missing_columns()
            self.prune()
        self.pruned_at = time.monotonic()

    def _add_missing_columns(self) -> None:
        """Logs created before a column existed get it added (SQLite's CREATE TABLE IF NOT EXISTS won't)."""
        existing = {row["name"] for row in self.db.execute("PRAGMA table_info(question)")}
        for column, kind in (
            ("guardrail", "TEXT"),
            ("guard_cost_usd", "REAL"),
            ("catalog_filter", "TEXT"),
            ("filter_cost_usd", "REAL"),
        ):
            if column not in existing:
                self.db.execute(f"ALTER TABLE question ADD COLUMN {column} {kind}")
        self.db.commit()

    @property
    def enabled(self) -> bool:
        return self.db is not None

    def record(
        self,
        *,
        id: str,
        assistant: str,
        model: str | None,
        question: str,
        hits: list,
        first_token_ms: int | None,
        total_ms: int | None,
        usage: dict | None,
        error: str | None,
        guardrail: str | None = None,
        guard_usage: list[tuple[str, dict]] = (),
        catalog_filter: str | None = None,
        filter_usage: tuple[str, dict] | None = None,
    ) -> None:
        if not self.enabled:
            return
        if time.monotonic() - self.pruned_at > PRUNE_EVERY_SECONDS:  # a long-running service still forgets old rows
            self.pruned_at = time.monotonic()
            self.prune()
        read, write = cache_tokens(usage) if usage else (None, None)
        retrieved = [
            {
                "source": h.source,
                "section": h.document.metadata.get("section", ""),
                "vector": _round(h.vector),
                "keyword": _round(h.keyword),
                "rerank": _round(h.rerank),
            }
            for h in hits
        ]
        row = {
            "id": id,
            "created_at": now(),
            "assistant": assistant,
            "model": model,
            "question": question[:MAX_QUESTION_CHARS] if self.keep_question_text else None,
            "retrieved": json.dumps(retrieved),
            "had_sources": int(bool(hits)),
            "first_token_ms": first_token_ms,
            "total_ms": total_ms,
            "input_tokens": usage.get("input_tokens") if usage else None,
            "output_tokens": usage.get("output_tokens") if usage else None,
            "cache_read_tokens": read,
            "cache_write_tokens": write,
            "cost_usd": cost_of(model, usage),
            "error": error,
            "guardrail": guardrail,
            "guard_cost_usd": round(sum(cost_of(m, u) or 0 for m, u in guard_usage), 6) if guard_usage else None,
            "catalog_filter": catalog_filter,
            "filter_cost_usd": cost_of(*filter_usage) if filter_usage else None,
        }
        columns = ", ".join(row)
        placeholders = ", ".join(f":{name}" for name in row)
        with self.lock:
            self.db.execute(f"INSERT INTO question ({columns}) VALUES ({placeholders})", row)
            self.db.commit()

    def feedback(self, question_id: str, rating: str) -> bool:
        """Saves (or changes) a reader's rating of an answer. False if there's no such answer."""
        if not self.enabled:
            return False
        with self.lock:
            if not self.db.execute("SELECT 1 FROM question WHERE id = ?", (question_id,)).fetchone():
                return False
            self.db.execute(
                "INSERT INTO feedback VALUES (?, ?, ?) ON CONFLICT (question_id) "
                "DO UPDATE SET rating = excluded.rating, created_at = excluded.created_at",
                (question_id, rating, now()),
            )
            self.db.commit()
        return True

    def prune(self) -> int:
        """Deletes questions (and their feedback) older than the retention period."""
        if not self.enabled or self.retention_days <= 0:
            return 0
        cutoff = (datetime.now(UTC) - timedelta(days=self.retention_days)).isoformat(timespec="seconds")
        with self.lock:
            deleted = self.db.execute("DELETE FROM question WHERE created_at < ?", (cutoff,)).rowcount
            self.db.commit()
        return deleted

    def rows(self, sql: str, params: tuple = ()) -> list[sqlite3.Row]:
        with self.lock:
            return self.db.execute(sql, params).fetchall()


def _round(value: float | None) -> float | None:
    return None if value is None else round(value, 3)
