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
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path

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
    guardrail TEXT,                    -- the check that blocked something, e.g. answer:personal_info (app/guardrails.py)
    guard_cost_usd REAL                -- what the guard checks cost
);
CREATE INDEX IF NOT EXISTS question_created_at ON question (created_at);
CREATE TABLE IF NOT EXISTS feedback (
    question_id TEXT PRIMARY KEY REFERENCES question (id) ON DELETE CASCADE,
    rating TEXT NOT NULL CHECK (rating IN ('up', 'down')),
    created_at TEXT NOT NULL
);
"""

MAX_QUESTION_CHARS = 500


@dataclass(frozen=True)
class Prices:
    """US dollars per million tokens: input, output, cache reads, 5-minute cache writes (1.25x input)."""

    input: float
    output: float
    cache_read: float
    cache_write: float

    def cost(self, usage: dict | None) -> float | None:
        """The cost of one answer from LangChain usage metadata, whose input_tokens includes cached tokens."""
        if not usage:
            return None
        read, write = cache_tokens(usage)
        plain_input = max((usage.get("input_tokens") or 0) - read - write, 0)
        total = (plain_input * self.input + (usage.get("output_tokens") or 0) * self.output
                 + read * self.cache_read + write * self.cache_write)
        return round(total / 1_000_000, 6)


# Published prices (November 2026). Claude Haiku 5.5's are for prompts up to 100K tokens; its cache prices follow
# the usual 0.1x read / 1.25x write rule. Models not listed get no cost estimate.
MODEL_PRICES = {
    "claude-opus-5-5": Prices(4.0, 20.0, 0.20, 5.0),
    "claude-sonnet-5-5": Prices(2.0, 10.0, 0.10, 2.5),
    "claude-haiku-5-5": Prices(0.10, 0.50, 0.01, 0.125),
}


def cost_of(model: str | None, usage: dict | None) -> float | None:
    prices = MODEL_PRICES.get(model or "")
    return prices.cost(usage) if prices else None


def cache_tokens(usage: dict) -> tuple[int, int]:
    """(cache reads, cache writes) from LangChain usage metadata."""
    details = usage.get("input_token_details") or {}
    write = (details.get("cache_creation") or 0) + (details.get("ephemeral_5m_input_tokens") or 0) \
        + (details.get("ephemeral_1h_input_tokens") or 0)
    return details.get("cache_read") or 0, write


def now() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds")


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

    def _add_missing_columns(self) -> None:
        """Logs created before a column existed get it added (SQLite's CREATE TABLE IF NOT EXISTS won't)."""
        existing = {row["name"] for row in self.db.execute("PRAGMA table_info(question)")}
        for column, kind in (("guardrail", "TEXT"), ("guard_cost_usd", "REAL")):
            if column not in existing:
                self.db.execute(f"ALTER TABLE question ADD COLUMN {column} {kind}")
        self.db.commit()

    @property
    def enabled(self) -> bool:
        return self.db is not None

    def record(self, *, id: str, assistant: str, model: str | None, question: str, hits: list,
               first_token_ms: int | None, total_ms: int | None, usage: dict | None, error: str | None,
               guardrail: str | None = None, guard_usage: list[tuple[str, dict]] = ()) -> None:
        if not self.enabled:
            return
        read, write = cache_tokens(usage) if usage else (None, None)
        retrieved = [{"source": h.source, "section": h.document.metadata.get("section", ""),
                      "vector": _round(h.vector), "keyword": _round(h.keyword), "rerank": _round(h.rerank)}
                     for h in hits]
        row = (id, now(), assistant, model, question[:MAX_QUESTION_CHARS] if self.keep_question_text else None,
               json.dumps(retrieved), int(bool(hits)), first_token_ms, total_ms,
               usage.get("input_tokens") if usage else None, usage.get("output_tokens") if usage else None,
               read, write, cost_of(model, usage), error, guardrail,
               round(sum(cost_of(m, u) or 0 for m, u in guard_usage), 6) if guard_usage else None)
        with self.lock:
            self.db.execute(
                "INSERT INTO question (id, created_at, assistant, model, question, retrieved, had_sources, first_token_ms, "
                "total_ms, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, cost_usd, error, "
                "guardrail, guard_cost_usd) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", row)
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
                (question_id, rating, now()))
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
