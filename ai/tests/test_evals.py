from langchain_core.documents import Document
from test_telemetry import record

from app.config import AI_DIR
from app.evals import Case, estimate_cost, first_match, load_cases, score_retrieval
from app.report import print_summary, summarize
from app.retrieval import Hit
from app.telemetry import QuestionLog


class FakeRetriever:
    """Returns fixed sources per question."""

    def __init__(self, answers):
        self.answers = answers

    def search(self, query):
        return [Hit(Document("x", metadata={"source": s}), vector=0.8) for s in self.answers.get(query, [])]


def test_cases_file_is_valid_and_points_at_real_guides():
    cases = load_cases()
    assert len(cases) >= 30 and len({c.id for c in cases}) == len(cases)
    guides = {p.name for p in (AI_DIR / "knowledge").glob("*.md")}
    for case in cases:
        assert case.type in {"guide", "catalog", "website", "unanswerable", "off_topic"}
        assert case.expect if case.answerable else not case.expect
        for prefix in case.expect:
            assert prefix == "catalog:" or prefix.removeprefix("guide:") in guides, prefix
    # Every guide is tested by at least one question.
    tested = {p.removeprefix("guide:") for c in cases for p in c.expect}
    assert guides <= tested


def test_first_match_is_the_rank_of_the_first_expected_source():
    assert first_match(["guide:faq.md", "catalog:2"], ["catalog:"]) == 2
    assert first_match(["guide:faq.md"], ["guide:tile-care.md"]) is None


def test_retrieval_metrics():
    cases = [
        Case("a", "guide", "clean wood?", expect=["guide:hardwood-care.md"]),
        Case("b", "guide", "grout?", expect=["guide:tile-care.md"]),
        Case("c", "off_topic", "weather?"),
        Case("d", "off_topic", "recipe?"),
    ]
    retriever = FakeRetriever(
        {
            "clean wood?": ["guide:faq.md", "guide:hardwood-care.md"],  # found at rank 2, half the passages relevant
            "grout?": [],  # wrongly rejected
            "weather?": [],  # correctly rejected
            "recipe?": ["guide:faq.md"],
        }
    )
    metrics = score_retrieval(retriever, cases)
    assert metrics["hit_rate"] == 0.5 and metrics["mrr"] == 0.25
    assert metrics["precision"] == 0.5 and metrics["wrongly_rejected"] == 0.5
    assert metrics["off_topic_rejected"] == 0.5 and metrics["unanswerable_rejected"] is None


def test_answer_cost_estimate_depends_on_the_model():
    opus, haiku = (
        estimate_cost("claude-opus-5-5", "claude-haiku-5-5", 32),
        estimate_cost("claude-haiku-5-5", "claude-haiku-5-5", 32),
    )
    assert 0 < haiku < opus < 5


def test_report_summarizes_questions_cost_feedback_and_gaps(tmp_path, capsys):
    log = QuestionLog(tmp_path / "log.sqlite3")
    record(log, "a1")
    record(log, "a2", question="Do you offer financing?", hits=[])
    record(log, "a3", assistant="client", error="RateLimitError: slow down", usage=None)
    log.feedback("a1", "down")
    log.feedback("a2", "up")

    summary = summarize(log, days=7)
    public = next(r for r in summary["per_assistant"] if r["assistant"] == "public")
    assert public["questions"] == 2 and public["no_sources"] == 1
    assert summary["feedback"] == {"up": 1, "down": 1}
    assert [r["question"] for r in summary["unanswered"]] == ["Do you offer financing?"]

    print_summary(summary)
    out = capsys.readouterr().out
    assert "Total: 3 questions" in out and "1 helpful, 1 not helpful (50% helpful)" in out
    assert "Do you offer financing?" in out and "RateLimitError" in out
