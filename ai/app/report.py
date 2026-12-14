"""Summarizes the question log (app/telemetry.py): what people ask, what it costs, and where it falls short.

uv run python -m app.report             the last 7 days
uv run python -m app.report --days 30
"""

import argparse
import json
import sys
from datetime import UTC, datetime, timedelta

from .config import get_settings
from .telemetry import QuestionLog


def summarize(log: QuestionLog, days: int) -> dict:
    since = (datetime.now(UTC) - timedelta(days=days)).isoformat(timespec="seconds")
    per_assistant = [
        dict(r)
        for r in log.rows(
            """SELECT assistant, COUNT(*) AS questions, SUM(had_sources = 0) AS no_sources,
                  SUM(error IS NOT NULL) AS errors,
                  CAST(AVG(first_token_ms) AS INTEGER) AS avg_first_token_ms,
                  CAST(AVG(total_ms) AS INTEGER) AS avg_total_ms,
                  SUM(input_tokens) AS input_tokens, SUM(output_tokens) AS output_tokens,
                  SUM(cache_read_tokens) AS cache_read_tokens,
                  ROUND(SUM(COALESCE(cost_usd, 0) + COALESCE(guard_cost_usd, 0)), 6) AS cost_usd,
                  SUM(guardrail IS NOT NULL AND guardrail NOT LIKE '%guard_error') AS blocked
           FROM question WHERE created_at >= ? GROUP BY assistant ORDER BY questions DESC""",
            (since,),
        )
    ]
    feedback = {
        r["rating"]: r["n"]
        for r in log.rows(
            """SELECT f.rating, COUNT(*) AS n FROM feedback f JOIN question q ON q.id = f.question_id
           WHERE q.created_at >= ? GROUP BY f.rating""",
            (since,),
        )
    }
    disliked = [
        dict(r)
        for r in log.rows(
            """SELECT q.created_at, q.assistant, q.question, q.retrieved
           FROM feedback f JOIN question q ON q.id = f.question_id
           WHERE f.rating = 'down' AND q.created_at >= ? ORDER BY q.created_at DESC LIMIT 10""",
            (since,),
        )
    ]
    unanswered = [
        dict(r)
        for r in log.rows(
            """SELECT created_at, assistant, question FROM question
           WHERE had_sources = 0 AND assistant != 'admin' AND question IS NOT NULL AND created_at >= ?
           ORDER BY created_at DESC LIMIT 10""",
            (since,),
        )
    ]
    blocks = [
        dict(r)
        for r in log.rows(
            """SELECT created_at, assistant, guardrail, question FROM question
           WHERE guardrail IS NOT NULL AND created_at >= ? ORDER BY created_at DESC LIMIT 10""",
            (since,),
        )
    ]
    errors = [
        dict(r)
        for r in log.rows(
            "SELECT created_at, assistant, error FROM question WHERE error IS NOT NULL AND created_at >= ? "
            "ORDER BY created_at DESC LIMIT 5",
            (since,),
        )
    ]
    return {
        "days": days,
        "per_assistant": per_assistant,
        "feedback": feedback,
        "disliked": disliked,
        "unanswered": unanswered,
        "blocks": blocks,
        "errors": errors,
    }


def print_summary(s: dict) -> None:
    print(f"Assistant questions, last {s['days']} days\n")
    if not s["per_assistant"]:
        print("No questions yet.")
        return
    print(
        f"{'assistant':<10} {'questions':>9} {'no sources':>11} {'blocked':>8} {'errors':>7} {'first word':>11} "
        f"{'full answer':>12} {'cache hits':>11} {'cost':>9}"
    )
    for r in s["per_assistant"]:
        cached = (r["cache_read_tokens"] or 0) / r["input_tokens"] if r["input_tokens"] else None
        print(
            f"{r['assistant']:<10} {r['questions']:>9} {r['no_sources']:>11} {r['blocked']:>8} {r['errors']:>7} "
            f"{_seconds(r['avg_first_token_ms']):>11} {_seconds(r['avg_total_ms']):>12} "
            f"{'-' if cached is None else f'{cached:.0%}':>11} {_money(r['cost_usd']):>9}"
        )
    total_cost = sum(r["cost_usd"] or 0 for r in s["per_assistant"])
    total = sum(r["questions"] for r in s["per_assistant"])
    print(f"\nTotal: {total} questions, {_money(total_cost)} ({_money(total_cost / total)} per question)")

    up, down = s["feedback"].get("up", 0), s["feedback"].get("down", 0)
    print(f"Feedback: {up} helpful, {down} not helpful" + (f" ({up / (up + down):.0%} helpful)" if up + down else ""))

    if s["disliked"]:
        print("\nMarked not helpful (check the answer, and whether a guide covers it):")
        for r in s["disliked"]:
            sources = sorted({x["source"] for x in json.loads(r["retrieved"])}) or ["no sources"]
            question = r["question"] or "(text not logged)"
            print(f"  {_local(r['created_at'])} [{r['assistant']}] {question}  <- {', '.join(sources)}")
    if s["unanswered"]:
        print("\nNothing relevant found (topics the guides may be missing):")
        for r in s["unanswered"]:
            print(f"  {_local(r['created_at'])} [{r['assistant']}] {r['question']}")
    if s["blocks"]:
        print("\nStopped by the guardrails (question: before answering; answer or pattern: the answer was withheld):")
        for r in s["blocks"]:
            question = r["question"] or "(text not logged)"
            print(f"  {_local(r['created_at'])} [{r['assistant']}] {r['guardrail']}: {question}")
    if s["errors"]:
        print("\nRecent errors:")
        for r in s["errors"]:
            print(f"  {_local(r['created_at'], 16)} [{r['assistant']}] {r['error']}")


def _seconds(ms: int | None) -> str:
    return "-" if ms is None else f"{ms / 1000:.1f} s"


def _money(dollars: float | None) -> str:
    if dollars is None:
        return "-"
    return f"${dollars:.2f}" if dollars >= 1 else f"${dollars:.4f}"


def _local(created_at: str, length: int = 10) -> str:
    """A logged UTC time in this computer's time zone."""
    return datetime.fromisoformat(created_at).astimezone().isoformat(sep=" ")[:length]


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Summarize the assistant's question log.")
    parser.add_argument("--days", type=int, default=7)
    args = parser.parse_args(argv)
    settings = get_settings()
    if not settings.assistant_db or not settings.assistant_db.exists():
        print(f"No question log yet (expected at {settings.assistant_db}).")
        return 0
    print_summary(summarize(QuestionLog(settings.assistant_db, retention_days=0), args.days))
    return 0


if __name__ == "__main__":
    sys.exit(main())
