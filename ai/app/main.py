"""The assistant's HTTP API (FastAPI).
    POST /api/assistant/chat         public assistant: {message, history?} -> Server-Sent Events (app/streaming.py)
    POST /api/assistant/admin/chat   Anna's assistant: same, plus live business data; needs an admin's
                                     login cookie (checked by Spring Boot)
    POST /api/assistant/client/chat  a logged-in client's assistant: same, plus their own quote requests;
                                     needs a client's login cookie (checked by Spring Boot)
    POST /api/assistant/feedback     {id, rating: "up" | "down"}: a reader's rating of one answer -> 204
    GET  /api/assistant/health       status, index size, models and features
Run from ai/:  uv run uvicorn app.main:app --port 8000 --reload
"""

import asyncio
import logging
from contextlib import asynccontextmanager
from typing import Literal

import httpx
from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field, field_validator

from . import business
from .admin_data import AdminAccessError, AdminDataSource
from .client_data import ClientAccessError, ClientDataSource
from .components import make_assistants, make_question_log, make_retriever
from .config import Settings, get_settings, model_for
from .knowledge import load_catalog, load_guides
from .limits import RateLimiter, check_all, client_key, login_subject
from .rag import Assistant
from .refresh import keep_catalog_fresh, keep_guides_fresh, refresh_catalog, refresh_guides
from .store import count, make_embeddings, make_vector_store, rebuild
from .streaming import stream_response

log = logging.getLogger("assistant")

# app.state attribute for each assistant
ASSISTANT_ATTRS = {"public": "assistant", "client": "client_assistant", "admin": "admin_assistant"}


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


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Builds whatever the app (or a test) hasn't provided, and starts the background refreshers."""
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
        for name, assistant in make_assistants(settings, app.state.retriever).items():
            setattr(app.state, ASSISTANT_ATTRS[name], assistant)
    if not hasattr(app.state, "admin_source"):
        app.state.admin_source = AdminDataSource(settings.admin_api_url)
    if not hasattr(app.state, "client_source"):
        app.state.client_source = ClientDataSource(settings.client_api_url)

    tasks = []
    if settings.catalog_refresh_minutes > 0:
        tasks.append(
            asyncio.create_task(
                keep_catalog_fresh(app.state.store, settings.catalog_url, settings.catalog_refresh_minutes)
            )
        )
    if settings.guides_check_seconds > 0:
        tasks.append(
            asyncio.create_task(
                keep_guides_fresh(app.state.store, settings.knowledge_dir, settings.guides_check_seconds)
            )
        )
    yield
    for task in tasks:
        task.cancel()


def create_app(settings: Settings | None = None) -> FastAPI:
    app = FastAPI(title=f"{business.NAME} assistant", lifespan=lifespan)
    app.state.settings = s = settings or get_settings()
    app.state.limiter = RateLimiter(s.rate_limit_per_minute, s.rate_limit_per_day)
    app.state.admin_limiter = RateLimiter(s.admin_rate_limit_per_minute, s.admin_rate_limit_per_day)
    app.state.client_limiter = RateLimiter(s.rate_limit_per_minute, s.rate_limit_per_day)
    # A ceiling on questions per day across the public and client chats together, so the Claude bill
    # stays bounded even if many different visitors (or addresses) ask at once. Anna's chat isn't counted.
    app.state.daily_limiter = RateLimiter(
        per_minute=s.site_daily_question_limit,
        per_day=s.site_daily_question_limit,
        message="The assistant has answered all the questions it can for today. Please try again tomorrow or "
        f"call {business.PHONE}.",
    )
    app.state.feedback_limiter = RateLimiter(s.feedback_rate_limit_per_minute, s.feedback_rate_limit_per_minute * 60)

    @app.get("/api/assistant/health")
    def health():
        settings = app.state.settings
        return {
            "status": "ok",
            "documents": count(app.state.store),
            "llmConfigured": getattr(app.state, "assistant", None) is not None,
            "models": {name: model_for(settings, name) for name in ASSISTANT_ATTRS},
            "keywordSearch": app.state.retriever.keyword_search,
            "reranker": app.state.retriever.reranker is not None,
            "guardrails": settings.guard_model if settings.guardrails else None,
        }

    @app.post("/api/assistant/chat")
    async def chat(body: ChatRequest, request: Request):
        assistant = ready(app, body, "public")
        refused = check_all(
            [
                (app.state.limiter, client_key(request, app.state.settings.trusted_proxy_hops)),
                (app.state.daily_limiter, "all"),
            ]
        )
        if refused:
            raise HTTPException(429, refused)
        return stream_response(app.state.question_log, assistant, body.message, history_of(app, body))

    @app.post("/api/assistant/admin/chat")
    async def admin_chat(body: ChatRequest, request: Request):
        return await logged_in_chat(app, body, request, "admin", app.state.admin_source, [app.state.admin_limiter])

    @app.post("/api/assistant/client/chat")
    async def client_chat(body: ChatRequest, request: Request):
        return await logged_in_chat(
            app, body, request, "client", app.state.client_source, [app.state.client_limiter, app.state.daily_limiter]
        )

    @app.post("/api/assistant/feedback", status_code=204)
    async def feedback(body: FeedbackRequest, request: Request):
        refused = app.state.feedback_limiter.check(client_key(request, app.state.settings.trusted_proxy_hops))
        if refused:
            raise HTTPException(429, refused)
        if not await asyncio.to_thread(app.state.question_log.feedback, body.id, body.rating):
            raise HTTPException(404, "That answer wasn't found.")
        return Response(status_code=204)

    return app


def ready(app: FastAPI, body: ChatRequest, name: str) -> Assistant:
    """The assistant to answer with, after checking the question's length and that Claude is configured."""
    limit = app.state.settings.max_question_chars
    if len(body.message) > limit:
        raise HTTPException(400, f"Questions can be up to {limit} characters.")
    assistant = getattr(app.state, ASSISTANT_ATTRS[name], None)
    if assistant is None:
        raise HTTPException(503, "The assistant isn't set up yet.")
    return assistant


async def logged_in_chat(
    app: FastAPI, body: ChatRequest, request: Request, name: str, source, limiters: list[RateLimiter]
) -> StreamingResponse:
    """The admin and client assistants: forward the login cookie to Spring Boot for the caller's data, which
    also decides access (its 401/403 are passed through), then answer with that data in the prompt."""
    token = request.cookies.get("token")
    if not token:
        raise HTTPException(401, "Not logged in.")
    assistant = ready(app, body, name)
    # Limited by address before Spring Boot is asked, so a flood of requests with made-up cookies can't make it
    # check them all.
    ip = client_key(request, app.state.settings.trusted_proxy_hops)
    refused = check_all([(limiters[0], f"ip:{ip}")])
    if refused:
        raise HTTPException(429, refused)
    try:
        data = await source.snapshot(token)
    except (AdminAccessError, ClientAccessError) as err:
        raise HTTPException(err.status, str(err)) from err
    except httpx.HTTPError as err:
        log.exception("Could not read data from the website's server")
        raise HTTPException(
            503, "The assistant can't reach the website right now. Please try again in a moment."
        ) from err
    # Then per person, by the client id in the login Spring Boot just accepted, so logging in again (a new token)
    # doesn't start the count over.
    user = f"{name}:{login_subject(token) or token}"
    refused = check_all([(limiter, "all" if limiter is app.state.daily_limiter else user) for limiter in limiters])
    if refused:
        raise HTTPException(429, refused)
    return stream_response(app.state.question_log, assistant, body.message, history_of(app, body), data=data)


def history_of(app: FastAPI, body: ChatRequest) -> list[dict]:
    """The latest earlier messages, each cut to MAX_HISTORY_CHARS. The browser sends the history, so it's as
    untrusted as the question: the guardrails check exactly this text, the same that reaches Claude."""
    s = app.state.settings
    return [
        {"role": m.role, "content": m.content[: s.max_history_chars]} for m in body.history[-s.max_history_messages :]
    ]


app = create_app()
