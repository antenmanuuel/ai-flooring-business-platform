"""Settings for the AI assistant, read from environment variables or ai/.env (see .env.example)."""

from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

AI_DIR = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=AI_DIR / ".env", extra="ignore")

    # Claude. Without a key the service still starts, and the chat says it isn't set up yet.
    anthropic_api_key: str | None = None
    # The model for each assistant. Empty = AI_MODEL. Chosen with `uv run python -m app.evals --answers --model ...`
    # (see evals/README.md): on the 32 test questions Claude Haiku 5.5 passed 31 to 32 at $0.00012 an answer,
    # Claude Opus 5.5 30 at $0.006. So Haiku answers the high-traffic public and client chats; Anna's assistant,
    # which drafts messages to clients (not covered by the evals) and gets little traffic, keeps Opus.
    ai_model: str = "claude-opus-5-5"
    public_model: str = "claude-haiku-5-5"
    client_model: str = "claude-haiku-5-5"
    admin_model: str = ""
    # How hard the model thinks before answering (low, medium, high). Thinking is billed as output tokens, and these
    # are short answers from given passages, so low is enough. Claude Haiku models skip thinking entirely.
    ai_effort: str = "low"
    ai_max_tokens: int = 1024

    # Where the knowledge comes from.
    knowledge_dir: Path = AI_DIR / "knowledge"
    catalog_url: str = "http://localhost:5050/api/products"
    # The admin assistant reads live data here, forwarding the admin's login cookie.
    admin_api_url: str = "http://localhost:5050/api/admin"
    # The client assistant reads the logged-in client's own requests here, forwarding their cookie.
    client_api_url: str = "http://localhost:5050/api/client"

    # ChromaDB, persisted on disk so restarts don't re-embed everything.
    chroma_dir: Path = AI_DIR / ".chroma"
    chroma_collection: str = "anna_flooring"
    embedding_model: str = "BAAI/bge-small-en-v1.5"
    embedding_cache_dir: Path = AI_DIR / ".fastembed"
    # How often the catalog is re-read from the website so prices and products stay current (0 = never).
    catalog_refresh_minutes: float = 10
    # How often ai/knowledge is checked for edited, added or removed guides, which are then re-indexed
    # (0 = never; rebuild with `uv run python -m app.ingest` instead).
    guides_check_seconds: float = 30

    # Retrieval (app/retrieval.py). Passages given to Claude per question (3 found the right guide as often as 4
    # in the evals, with less text to pay for):
    top_k: int = 3
    # Candidates taken from each search (vector and keyword) before merging and reranking.
    retrieval_candidates: int = 10
    # BM25 keyword search alongside vector search (better for product names and exact terms).
    keyword_search: bool = True
    # A local cross-encoder that rereads each candidate with the question (FastEmbed, about 80 MB, downloaded
    # on first use). Empty = no reranking.
    rerank_model: str = "Xenova/ms-marco-MiniLM-L-6-v2"
    # Relevance cutoffs, tuned with `uv run python -m app.evals --scores` (see evals/README.md). A question
    # whose best vector match is under min_relevance gets no sources (off-topic questions scored 0.49 to 0.64,
    # covered ones 0.63 to 0.86). With the reranker, passages scoring under min_rerank_score are dropped; off by
    # default, because this small cross-encoder scores paraphrased questions very low ("Do you install in Ann
    # Arbor?" vs "we work across Metro Detroit"), so any cutoff that stopped noise also lost good answers.
    min_relevance: float = 0.6
    min_rerank_score: float | None = None

    # Guardrails (app/guardrails.py): pattern checks plus a Claude check of each question and answer in the public
    # and client chats, through the Anthropic SDK on GUARD_MODEL. Off = the answering model's own rules only.
    guardrails: bool = True
    guard_model: str = "claude-haiku-5-5"
    # Claude's check of the finished answer in the public chat. Off by default: that prompt holds no personal data and
    # its question was already checked, so the pattern checks cover it, and the extra call made answers about twice
    # as slow (about 1 s more). The client chat, whose prompt holds the client's data, always gets it.
    guard_public_answers: bool = False

    # Catalog filters (app/catalog_search.py): questions that look like they're about products or prices are turned
    # into limits (category, price per sq ft) by FILTER_MODEL, and ChromaDB applies them to the products' metadata.
    catalog_filter: bool = True
    filter_model: str = "claude-haiku-5-5"

    # Prompt caching: the fixed part of the system prompt (rules and live data) is cached by Claude for
    # 5 minutes, so follow-up questions cost less.
    prompt_cache: bool = True

    # The question log (app/telemetry.py): every question's sources, scores, timing, tokens and cost, plus
    # readers' thumbs up/down. Summarize with `uv run python -m app.report`. Empty = no log.
    assistant_db: Path | None = AI_DIR / ".data" / "assistant.sqlite3"
    # Store the question text (useful to see what people ask; turn off if that's too personal).
    log_question_text: bool = True
    log_retention_days: int = 90
    # The model that grades answers in `uv run python -m app.evals --answers`.
    eval_judge_model: str = "claude-haiku-5-5"

    # Limits for a public chat.
    max_question_chars: int = 1000
    max_history_messages: int = 6
    # Each earlier message is cut to this length; the guardrails check the same text Claude gets.
    max_history_chars: int = 1000
    rate_limit_per_minute: int = 10
    rate_limit_per_day: int = 100
    # Questions per day for the whole site (public and client chats together), whoever asks: a ceiling on
    # the Claude bill. Anna's chat isn't counted.
    site_daily_question_limit: int = 1000
    # Proxies in front of this service that add to X-Forwarded-For: 1 for nginx (Docker) or Vite (dev);
    # 2 if a load balancer sits in front of nginx.
    trusted_proxy_hops: int = 1
    # Anna's assistant is only for a logged-in admin, so its limits are higher.
    admin_rate_limit_per_minute: int = 30
    admin_rate_limit_per_day: int = 500
    # Thumbs up/down per visitor per minute.
    feedback_rate_limit_per_minute: int = 30


def model_for(settings: Settings, assistant: str) -> str:
    """The model an assistant ("public", "client" or "admin") uses."""
    return getattr(settings, f"{assistant}_model") or settings.ai_model


def get_settings() -> Settings:
    return Settings()
