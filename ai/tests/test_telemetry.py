import json

from langchain_core.documents import Document

from app.models import MODEL_PRICES, Prices, cost_of
from app.retrieval import Hit
from app.telemetry import QuestionLog


def record(log: QuestionLog, id: str, **overrides):
    hit = Hit(
        Document("Sweep often.", metadata={"source": "guide:hardwood-care.md", "section": "Everyday cleaning"}),
        vector=0.8123,
        keyword=3.21,
        rerank=5.5,
    )
    values = dict(
        id=id,
        assistant="public",
        model="claude-opus-5-5",
        question="How do I clean hardwood?",
        hits=[hit],
        first_token_ms=900,
        total_ms=2400,
        usage={"input_tokens": 1000, "output_tokens": 100},
        error=None,
    )
    log.record(**(values | overrides))


def test_cost_counts_cache_reads_and_writes_at_their_own_prices():
    prices = Prices(input=4, output=20, cache_read=0.2, cache_write=5)
    # 1,000 input tokens, of which 600 were read from the cache and 200 written to it; 100 output tokens.
    usage = {
        "input_tokens": 1000,
        "output_tokens": 100,
        "input_token_details": {"cache_read": 600, "cache_creation": 200},
    }
    assert prices.cost(usage) == round((200 * 4 + 600 * 0.2 + 200 * 5 + 100 * 20) / 1e6, 6)
    assert prices.cost(None) is None


def test_cost_uses_each_models_price():
    usage = {"input_tokens": 1_000_000, "output_tokens": 0}
    assert cost_of("claude-haiku-5-5", usage) == 0.10 and cost_of("claude-opus-5-5", usage) == 4.0
    assert cost_of("some-unknown-model", usage) is None and set(MODEL_PRICES) >= {"claude-sonnet-5-5"}


def test_records_questions_with_their_sources_and_cost(tmp_path):
    log = QuestionLog(tmp_path / "log.sqlite3")
    record(log, "a1")
    [row] = log.rows("SELECT * FROM question")
    assert row["question"] == "How do I clean hardwood?" and row["had_sources"] == 1
    assert json.loads(row["retrieved"]) == [
        {
            "source": "guide:hardwood-care.md",
            "section": "Everyday cleaning",
            "vector": 0.812,
            "keyword": 3.21,
            "rerank": 5.5,
        }
    ]
    assert row["cost_usd"] == round((1000 * 4 + 100 * 20) / 1e6, 6)


def test_question_text_is_optional_and_truncated(tmp_path):
    log = QuestionLog(tmp_path / "log.sqlite3", keep_question_text=False)
    record(log, "a1")
    assert log.rows("SELECT question FROM question")[0]["question"] is None

    log = QuestionLog(tmp_path / "other.sqlite3")
    record(log, "a2", question="x" * 2000)
    assert len(log.rows("SELECT question FROM question")[0]["question"]) == 500


def test_feedback_only_for_known_answers(tmp_path):
    log = QuestionLog(tmp_path / "log.sqlite3")
    record(log, "a1")
    assert log.feedback("a1", "down") is True
    assert log.feedback("missing", "up") is False


def test_old_questions_and_their_feedback_are_deleted(tmp_path):
    log = QuestionLog(tmp_path / "log.sqlite3", retention_days=30)
    record(log, "old")
    log.feedback("old", "up")
    log.rows("UPDATE question SET created_at = '2000-01-01T00:00:00+00:00'")
    record(log, "new")
    assert log.prune() == 1
    assert [r["id"] for r in log.rows("SELECT id FROM question")] == ["new"]
    assert log.rows("SELECT * FROM feedback") == []


def test_logging_can_be_turned_off():
    log = QuestionLog(None)
    record(log, "a1")  # does nothing
    assert log.enabled is False and log.feedback("a1", "up") is False
