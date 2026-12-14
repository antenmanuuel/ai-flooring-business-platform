import asyncio

from langchain_core.documents import Document
from langchain_core.language_models import BaseChatModel
from langchain_core.messages import AIMessageChunk
from langchain_core.outputs import ChatGenerationChunk

from app.rag import NO_SOURCES, Assistant, format_sources


def test_sources_are_numbered_for_the_prompt_and_listed_for_the_ui():
    docs = [
        Document(
            "Sweep often.",
            metadata={"source": "guide:hardwood-care.md", "title": "Hardwood care", "section": "Everyday cleaning"},
        ),
        Document("Product: Gray Plank", metadata={"source": "catalog:3", "title": "Gray Plank", "section": "Catalog"}),
    ]
    context, sources = format_sources(docs)
    assert context.startswith("[1] Hardwood care - Everyday cleaning\nSweep often.")
    assert "[2] Gray Plank - Catalog\nProduct: Gray Plank" in context
    assert [(s.number, s.title, s.kind) for s in sources] == [
        (1, "Hardwood care", "guide"),
        (2, "Gray Plank", "catalog"),
    ]
    assert format_sources([]) == (NO_SOURCES, [])


def test_messages_hold_cached_rules_then_sources_history_and_question(retriever, fake_llm):
    history = [{"role": "user", "content": "Hi"}, {"role": "assistant", "content": "Hello!"}]
    messages = Assistant(retriever, fake_llm).build_messages(
        "How do I clean oak?", history, "[1] Hardwood care\nSweep often."
    )
    assert [m.type for m in messages] == ["system", "human", "ai", "human"]
    rules, sources = messages[0].content
    assert "only the numbered sources" in rules["text"] and rules["cache_control"] == {"type": "ephemeral"}
    assert sources["text"] == "SOURCES\n[1] Hardwood care\nSweep often." and "cache_control" not in sources
    assert messages[-1].content == "How do I clean oak?"


def test_prompt_caching_can_be_turned_off(retriever, fake_llm):
    rules, _ = Assistant(retriever, fake_llm, cache_prompt=False).build_messages("Hi", [], "x")[0].content
    assert "cache_control" not in rules


def test_stream_sends_hits_and_sources_first_then_the_answer_then_usage(retriever, fake_llm):
    async def collect():
        return [e async for e in Assistant(retriever, fake_llm).stream("How do I clean hardwood?", [])]

    events = asyncio.run(collect())
    assert [k for k, _ in events[:2]] == ["hits", "sources"] and len(events[1][1]) == 3
    assert "".join(v for k, v in events if k == "token") == "Sweep often and use a damp mop [1]."
    assert events[-1] == ("usage", None)  # the fake model reports no usage


class UsageReportingModel(BaseChatModel):
    """Streams like ChatAnthropic: input tokens arrive with the first chunk, output tokens with the last."""

    @property
    def _llm_type(self) -> str:
        return "usage-fake"

    def _generate(self, messages, stop=None, run_manager=None, **kwargs):
        raise NotImplementedError

    def _stream(self, messages, stop=None, run_manager=None, **kwargs):
        start = {
            "input_tokens": 900,
            "output_tokens": 0,
            "total_tokens": 900,
            "input_token_details": {"cache_read": 600, "cache_creation": 0},
        }
        end = {"input_tokens": 0, "output_tokens": 40, "total_tokens": 40}
        yield ChatGenerationChunk(message=AIMessageChunk(content="Use a damp ", usage_metadata=start))
        yield ChatGenerationChunk(message=AIMessageChunk(content="mop.", usage_metadata=end))


def test_stream_adds_up_token_usage(retriever):
    async def collect():
        return [e async for e in Assistant(retriever, UsageReportingModel()).stream("Clean?", [])]

    events = asyncio.run(collect())
    assert "".join(v for k, v in events if k == "token") == "Use a damp mop."
    kind, usage = events[-1]
    assert kind == "usage" and usage["input_tokens"] == 900 and usage["output_tokens"] == 40
    assert usage["input_token_details"]["cache_read"] == 600


def test_follow_up_questions_also_search_the_previous_question(retriever, fake_llm):
    history = [
        {"role": "user", "content": "Which floors suit basements?"},
        {"role": "assistant", "content": "Vinyl or tile."},
    ]
    query = Assistant(retriever, fake_llm).search_query("What about kitchens?", history)
    assert query == "Which floors suit basements?\nWhat about kitchens?"
