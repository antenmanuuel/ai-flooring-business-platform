"""Builds the service's parts from the settings: the Claude models, the retriever, the guardrails, the question log
and the three assistants."""

from .catalog_search import CatalogFilterer
from .config import Settings, model_for
from .guardrails import Guardrails
from .models import can_disable_thinking
from .rag import AdminAssistant, Assistant, ClientAssistant
from .retrieval import HybridRetriever, LocalReranker
from .telemetry import QuestionLog

# Effort levels at which Claude accepts thinking={"type": "disabled"}.
_EFFORTS_ALLOWING_NO_THINKING = ("", "low", "medium", "high")


def make_llm(settings: Settings, model: str | None = None):
    """Claude through LangChain. Thinking is billed as output tokens, so it's kept low (AI_EFFORT), and turned off
    entirely on models that allow it (app/models.py)."""
    from langchain_anthropic import ChatAnthropic

    model = model or settings.ai_model
    options = {"effort": settings.ai_effort} if settings.ai_effort else {}
    if can_disable_thinking(model) and settings.ai_effort in _EFFORTS_ALLOWING_NO_THINKING:
        options["thinking"] = {"type": "disabled"}
    return ChatAnthropic(model=model, max_tokens=settings.ai_max_tokens, api_key=settings.anthropic_api_key, **options)


def make_retriever(settings: Settings, store) -> HybridRetriever:
    reranker = None
    if settings.rerank_model:
        reranker = LocalReranker(settings.rerank_model, str(settings.embedding_cache_dir))
    return HybridRetriever(
        store,
        top_k=settings.top_k,
        candidates=settings.retrieval_candidates,
        keyword_search=settings.keyword_search,
        reranker=reranker,
        min_relevance=settings.min_relevance,
        min_rerank_score=settings.min_rerank_score,
    )


def make_guardrails(settings: Settings) -> Guardrails | None:
    """The guard checks call Claude directly through the official Anthropic SDK (not LangChain)."""
    if not settings.guardrails:
        return None
    from anthropic import AsyncAnthropic

    return Guardrails(
        AsyncAnthropic(api_key=settings.anthropic_api_key),
        settings.guard_model,
        check_public_answers=settings.guard_public_answers,
    )


def make_catalog_filterer(settings: Settings) -> CatalogFilterer | None:
    """Turns catalog questions into ChromaDB metadata filters with LangChain structured output (FILTER_MODEL)."""
    if not settings.catalog_filter:
        return None
    return CatalogFilterer(make_llm(settings, settings.filter_model), settings.filter_model)


def make_question_log(settings: Settings) -> QuestionLog:
    return QuestionLog(settings.assistant_db, settings.log_question_text, settings.log_retention_days)


def make_assistants(settings: Settings, retriever: HybridRetriever) -> dict[str, Assistant]:
    """The public, client and admin assistants, each with its own model (PUBLIC_MODEL, CLIENT_MODEL, ADMIN_MODEL)
    and sharing the retriever and guardrails."""
    guardrails = make_guardrails(settings)
    filterer = make_catalog_filterer(settings)
    assistants = {}
    for cls in (Assistant, ClientAssistant, AdminAssistant):
        model = model_for(settings, cls.name)
        assistants[cls.name] = cls(
            retriever, make_llm(settings, model), settings.prompt_cache, model, guardrails, catalog_filterer=filterer
        )
    return assistants
