"""The assistant's HTTP API (FastAPI).
    POST /api/assistant/chat         public assistant: {message, history?} -> Server-Sent Events:
                                     sources, token..., done {id} (or error)
    POST /api/assistant/admin/chat   Anna's assistant: same, plus live business data; needs an admin's
                                     login cookie (checked by Spring Boot)
    POST /api/assistant/client/chat  a logged-in client's assistant: same, plus their own quote requests;
                                     needs a client's login cookie (checked by Spring Boot)
    POST /api/assistant/feedback     {id, rating: "up" | "down"}: a reader's rating of one answer -> 204
    GET  /api/assistant/health       status, index size, whether Claude is configured
Run from ai/:  uv run uvicorn app.main:app --port 8000 --reload
"""
import asyncio
import json
import logging
import time
import uuid
from collections import defaultdict, deque
from contextlib import asynccontextmanager
from dataclasses import asdict
from typing import Literal

import httpx
from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field, field_validator

from .admin_data import AdminAccessError, AdminDataSource
from .client_data import ClientAccessError, ClientDataSource
from .config import Settings, get_settings, model_for
from .knowledge import fetch_catalog, guides_signature, load_catalog, load_guides
from .rag import AdminAssistant, Assistant, ClientAssistant
from .retrieval import HybridRetriever, LocalReranker
from .store import count, make_embeddings, make_vector_store, rebuild, replace_catalog, replace_guides
from .guardrails import Guardrails
from .telemetry import QuestionLog

log = logging.getLogger("assistant")


class ChatMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(max_length=4000)


class ChatRequest(BaseModel):
    message: str
    history: list[ChatMessage] = Field(default_factory=list, max_length=20)

    @field_validator("message")
    @classmethod
    def not_blank(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Type a question first.")
        return value


class FeedbackRequest(BaseModel):
    id: str = Field(min_length=1, max_length=64)
    rating: Literal["up", "down"]


class RateLimiter:
    """Limits kept in memory: N questions per minute and per day, per key (a visitor's IP, a login, or
    "all" for the whole site)."""

    SWEEP_EVERY = 1000  # checks between clean-ups of keys with no recent questions

    def __init__(self, per_minute: int, per_day: int,
                 message: str = "You've asked a lot of questions in a short time. Please try again later."):
        self.limits = [(60, per_minute), (86_400, per_day)]
        self.message = message
        self.hits: dict[str, deque[float]] = defaultdict(deque)
        self.checks = 0

    def check(self, key: str) -> str | None:
        """Records a question for this key, or returns why it's refused."""
        now = time.monotonic()
        self.checks += 1
        if self.checks % self.SWEEP_EVERY == 0:
            self.sweep(now)
        hits = self.hits[key]
        while hits and hits[0] < now - 86_400:
            hits.popleft()
        for window, limit in self.limits:
            if sum(1 for t in hits if t >= now - window) >= limit:
                return self.message
        hits.append(now)
        return None

    def sweep(self, now: float) -> None:
        """Forgets keys with nothing in the last day, so a stream of new visitors can't grow memory forever."""
        for key in [k for k, hits in self.hits.items() if not hits or hits[-1] < now - 86_400]:
            del self.hits[key]


def make_llm(settings: Settings, model: str | None = None):
    """Claude through LangChain. Thinking is billed as output tokens, so it's kept low (AI_EFFORT); Claude Haiku
    models skip it entirely (allowed at effort high or below; Claude Opus 5.5 can't turn it off)."""
    from langchain_anthropic import ChatAnthropic

    model = model or settings.ai_model
    options = {"effort": settings.ai_effort} if settings.ai_effort else {}
    if model.startswith("claude-haiku") and settings.ai_effort in ("", "low", "medium", "high"):
        options["thinking"] = {"type": "disabled"}
    return ChatAnthropic(model=model, max_tokens=settings.ai_max_tokens, api_key=settings.anthropic_api_key, **options)


def refresh_catalog(store, catalog_url: str) -> None:
    """Brings the catalog in the index up to date with the website (prices, new or removed products).
    Keeps the current one if the server can't be reached."""
    documents = fetch_catalog(catalog_url)
    if documents is not None and replace_catalog(store, documents):
        log.info("Catalog updated in the index (%d products).", len(documents))


def refresh_guides(store, knowledge_dir) -> None:
    """Re-indexes the guides if any changed (only the guide passages are replaced)."""
    documents = load_guides(knowledge_dir)
    if replace_guides(store, documents):
        log.info("Guides updated in the index (%d passages).", len(documents))


async def keep_catalog_fresh(app: FastAPI, minutes: float) -> None:
    while True:
        await asyncio.sleep(minutes * 60)
        try:
            await asyncio.to_thread(refresh_catalog, app.state.store, app.state.settings.catalog_url)
        except Exception:  # keep refreshing even if one attempt fails
            log.exception("Catalog refresh failed")


async def keep_guides_fresh(app: FastAPI, seconds: float) -> None:
    """Watches ai/knowledge, so an edited guide is used within seconds without running app.ingest."""
    directory = app.state.settings.knowledge_dir
    last = guides_signature(directory)
    while True:
        await asyncio.sleep(seconds)
        try:
            current = guides_signature(directory)
            if current != last:
                await asyncio.to_thread(refresh_guides, app.state.store, directory)
                last = current
        except Exception:
            log.exception("Guide refresh failed")


def make_retriever(settings: Settings, store) -> HybridRetriever:
    reranker = LocalReranker(settings.rerank_model, str(settings.embedding_cache_dir)) if settings.rerank_model else None
    return HybridRetriever(store, top_k=settings.top_k, candidates=settings.retrieval_candidates,
                           keyword_search=settings.keyword_search, reranker=reranker,
                           min_relevance=settings.min_relevance, min_rerank_score=settings.min_rerank_score)


def make_guardrails(settings: Settings) -> Guardrails | None:
    """The guard checks call Claude directly through the official Anthropic SDK (not LangChain)."""
    if not settings.guardrails:
        return None
    from anthropic import AsyncAnthropic

    return Guardrails(AsyncAnthropic(api_key=settings.anthropic_api_key), settings.guard_model,
                      check_public_answers=settings.guard_public_answers)


def make_question_log(settings: Settings) -> QuestionLog:
    return QuestionLog(settings.assistant_db, settings.log_question_text, settings.log_retention_days)


@asynccontextmanager
async def lifespan(app: FastAPI):
    settings = app.state.settings
    if not hasattr(app.state, "store"):
        app.state.store = make_vector_store(settings, make_embeddings(settings))
        if count(app.state.store) == 0:
            # First start: build the index so the assistant works without a separate step.
            docs = load_guides(settings.knowledge_dir) + load_catalog(settings.catalog_url)
            log.info("Indexed %d documents into ChromaDB.", rebuild(app.state.store, docs))
        else:
            # Catch up on anything that changed while the service was stopped.
            await asyncio.to_thread(refresh_catalog, app.state.store, settings.catalog_url)
            await asyncio.to_thread(refresh_guides, app.state.store, settings.knowledge_dir)
    if not hasattr(app.state, "retriever"):
        app.state.retriever = make_retriever(settings, app.state.store)
    if not hasattr(app.state, "question_log"):
        app.state.question_log = make_question_log(settings)
    if not hasattr(app.state, "assistant") and settings.anthropic_api_key:
        guardrails = make_guardrails(settings)
        # Each assistant can use its own model (PUBLIC_MODEL, CLIENT_MODEL, ADMIN_MODEL).
        for attr, cls in (("assistant", Assistant), ("client_assistant", ClientAssistant),
                          ("admin_assistant", AdminAssistant)):
            model = model_for(settings, cls.name)
            setattr(app.state, attr, cls(app.state.retriever, make_llm(settings, model), settings.prompt_cache, model,
                                         guardrails))
    if not hasattr(app.state, "admin_source"):
        app.state.admin_source = AdminDataSource(settings.admin_api_url)
    if not hasattr(app.state, "client_source"):
        app.state.client_source = ClientDataSource(settings.client_api_url)
    # Products, prices and guides change; keep the index current without a manual rebuild.
    tasks = []
    if settings.catalog_refresh_minutes > 0:
        tasks.append(asyncio.create_task(keep_catalog_fresh(app, settings.catalog_refresh_minutes)))
    if settings.guides_check_seconds > 0:
        tasks.append(asyncio.create_task(keep_guides_fresh(app, settings.guides_check_seconds)))
    yield
    for task in tasks:
        task.cancel()


def create_app(settings: Settings | None = None) -> FastAPI:
    app = FastAPI(title="Anna Flooring assistant", lifespan=lifespan)
    app.state.settings = settings or get_settings()
    s = app.state.settings
    app.state.limiter = RateLimiter(s.rate_limit_per_minute, s.rate_limit_per_day)
    app.state.admin_limiter = RateLimiter(s.admin_rate_limit_per_minute, s.admin_rate_limit_per_day)
    app.state.client_limiter = RateLimiter(s.rate_limit_per_minute, s.rate_limit_per_day)
    # A ceiling on questions per day across the public and client chats together, so the Claude bill
    # stays bounded even if many different visitors (or addresses) ask at once. Anna's chat isn't counted.
    app.state.daily_limiter = RateLimiter(
        per_minute=s.site_daily_question_limit, per_day=s.site_daily_question_limit,
        message="The assistant has answered all the questions it can for today. Please try again tomorrow or "
                "call (313) 555-0142.")
    app.state.feedback_limiter = RateLimiter(s.feedback_rate_limit_per_minute, s.feedback_rate_limit_per_minute * 60)

    @app.get("/api/assistant/health")
    def health():
        return {
            "status": "ok",
            "documents": count(app.state.store),
            "llmConfigured": getattr(app.state, "assistant", None) is not None,
            "models": {name: model_for(app.state.settings, name) for name in ("public", "client", "admin")},
            "keywordSearch": app.state.retriever.keyword_search,
            "reranker": app.state.retriever.reranker is not None,
            "guardrails": app.state.settings.guard_model if app.state.settings.guardrails else None,
        }

    @app.post("/api/assistant/chat")
    async def chat(body: ChatRequest, request: Request):
        assistant = ready(app, body, getattr(app.state, "assistant", None))
        refused = app.state.limiter.check(client_key(request, app.state.settings.trusted_proxy_hops)) \
            or app.state.daily_limiter.check("all")
        if refused:
            raise HTTPException(429, refused)
        return stream_response(app, assistant, body.message, history_of(app, body))

    @app.post("/api/assistant/admin/chat")
    async def admin_chat(body: ChatRequest, request: Request):
        return await logged_in_chat(app, body, request, "admin_assistant", app.state.admin_source,
                                    [app.state.admin_limiter])

    @app.post("/api/assistant/client/chat")
    async def client_chat(body: ChatRequest, request: Request):
        return await logged_in_chat(app, body, request, "client_assistant", app.state.client_source,
                                    [app.state.client_limiter, app.state.daily_limiter])

    @app.post("/api/assistant/feedback", status_code=204)
    async def feedback(body: FeedbackRequest, request: Request):
        refused = app.state.feedback_limiter.check(client_key(request, app.state.settings.trusted_proxy_hops))
        if refused:
            raise HTTPException(429, refused)
        saved = await asyncio.to_thread(app.state.question_log.feedback, body.id, body.rating)
        if not saved:
            raise HTTPException(404, "That answer wasn't found.")
        return Response(status_code=204)

    return app


def ready(app: FastAPI, body: ChatRequest, assistant: Assistant | None) -> Assistant:
    """Checks the question's length and that Claude is configured."""
    limit = app.state.settings.max_question_chars
    if len(body.message) > limit:
        raise HTTPException(400, f"Questions can be up to {limit} characters.")
    if assistant is None:
        raise HTTPException(503, "The assistant isn't set up yet.")
    return assistant


async def logged_in_chat(app: FastAPI, body: ChatRequest, request: Request, assistant_name: str, source,
                         limiters: list[RateLimiter]) -> StreamingResponse:
    """The admin and client assistants: forward the login cookie to Spring Boot for the caller's data, which
    also decides access (its 401/403 are passed through), then answer with that data in the prompt."""
    token = request.cookies.get("token")
    if not token:
        raise HTTPException(401, "Not logged in.")
    assistant = ready(app, body, getattr(app.state, assistant_name, None))
    try:
        data = await source.snapshot(token)
    except (AdminAccessError, ClientAccessError) as err:
        raise HTTPException(err.status, str(err))
    except httpx.HTTPError:
        log.exception("Could not read data from the website's server")
        raise HTTPException(503, "The assistant can't reach the website right now. Please try again in a moment.")
    for limiter in limiters:
        key = "all" if limiter is app.state.daily_limiter else token
        refused = limiter.check(key)
        if refused:
            raise HTTPException(429, refused)
    return stream_response(app, assistant, body.message, history_of(app, body), data=data)


def history_of(app: FastAPI, body: ChatRequest) -> list[dict]:
    return [m.model_dump() for m in body.history[-app.state.settings.max_history_messages :]]


def stream_response(app: FastAPI, assistant: Assistant, question: str, history: list[dict],
                    data: str | None = None) -> StreamingResponse:
    return StreamingResponse(events(app, assistant, question, history, data), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


def client_key(request: Request, trusted_proxy_hops: int = 1) -> str:
    """The visitor's IP. Each proxy in front of this service adds the address it received the request from
    to the end of X-Forwarded-For, so with N trusted proxies (TRUSTED_PROXY_HOPS: 1 for nginx or the Vite
    proxy, 2 for a load balancer in front of nginx) the visitor is the Nth entry from the end. Entries
    further left can be made up by the visitor, so they aren't trusted."""
    forwarded = [part.strip() for part in request.headers.get("x-forwarded-for", "").split(",") if part.strip()]
    if forwarded and trusted_proxy_hops > 0:
        return forwarded[-min(trusted_proxy_hops, len(forwarded))]
    return request.client.host if request.client else "unknown"


def sse(event: str, data) -> str:
    return f"event: {event}\ndata: {json.dumps(data)}\n\n"


async def events(app: FastAPI, assistant: Assistant, question: str, history: list[dict], data: str | None):
    """Streams one answer, then logs it (app/telemetry.py). The "done" event carries the answer's id, which the
    chat sends back with a thumbs up or down."""
    answer_id = uuid.uuid4().hex
    started = time.monotonic()
    first_token_ms = None
    hits, usage, error, guardrail, guard_usage = [], None, None, None, []
    try:
        async for kind, value in assistant.stream(question, history, data):
            if kind == "hits":
                hits = value
            elif kind == "usage":
                usage = value
            elif kind == "guardrail":
                guardrail = value
            elif kind == "guard_usage":
                guard_usage = value
            elif kind == "replace":  # a streamed answer failed a check: the chat swaps in this text
                yield sse("replace", {"text": value})
            elif kind == "sources":
                yield sse("sources", [asdict(s) for s in value])
            else:
                if first_token_ms is None:
                    first_token_ms = int((time.monotonic() - started) * 1000)
                yield sse("token", value)
        yield sse("done", {"id": answer_id})
    except Exception as err:  # the stream has started, so errors are reported as an event, not a status code
        log.exception("Chat failed")
        error = f"{type(err).__name__}: {err}"[:500]
        yield sse("error", {"error": "Sorry, something went wrong. Please try again."})
    finally:
        total_ms = int((time.monotonic() - started) * 1000)
        log.info("answered assistant=%s sources=%d first_token_ms=%s total_ms=%d tokens=%s/%s%s%s",
                 assistant.name, len(hits), first_token_ms, total_ms,
                 usage and usage.get("input_tokens"), usage and usage.get("output_tokens"),
                 f" guardrail={guardrail}" if guardrail else "", " error" if error else "")
        # Written directly (one small SQLite insert): this also runs when the reader closes the chat mid-answer,
        # when awaiting could be cancelled.
        try:
            app.state.question_log.record(
                id=answer_id, assistant=assistant.name, model=assistant.model, question=question, hits=hits,
                first_token_ms=first_token_ms, total_ms=total_ms, usage=usage, error=error, guardrail=guardrail,
                guard_usage=guard_usage)
        except Exception:  # never let logging break a chat
            log.exception("Could not log the question")


app = create_app()
