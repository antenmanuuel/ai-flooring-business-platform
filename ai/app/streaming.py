"""Streams one answer to the chat as Server-Sent Events, then logs it.

Events: "sources" (once), "token" (pieces of the answer), "replace" (a streamed answer failed a safety check; show
this text instead), then "done" with the answer's id (sent back with a thumbs up or down) or "error"."""

import json
import logging
import time
import uuid
from dataclasses import asdict

from fastapi.responses import StreamingResponse

from .rag import Assistant
from .telemetry import QuestionLog

log = logging.getLogger("assistant")


def sse(event: str, data) -> str:
    return f"event: {event}\ndata: {json.dumps(data)}\n\n"


def stream_response(
    question_log: QuestionLog, assistant: Assistant, question: str, history: list[dict], data: str | None = None
) -> StreamingResponse:
    return StreamingResponse(
        events(question_log, assistant, question, history, data),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


async def events(question_log: QuestionLog, assistant: Assistant, question: str, history: list[dict], data: str | None):
    answer_id = uuid.uuid4().hex
    started = time.monotonic()
    first_token_ms = None
    hits, usage, error, guardrail, guard_usage = [], None, None, None, []
    catalog_filter, filter_usage = None, None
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
            elif kind == "catalog_filter":
                catalog_filter, filter_usage = value
            elif kind == "replace":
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
        log.info(
            "answered assistant=%s sources=%d first_token_ms=%s total_ms=%d tokens=%s/%s%s%s",
            assistant.name,
            len(hits),
            first_token_ms,
            total_ms,
            usage and usage.get("input_tokens"),
            usage and usage.get("output_tokens"),
            f" guardrail={guardrail}" if guardrail else "",
            " error" if error else "",
        )
        # Written directly (one small SQLite insert): this also runs when the reader closes the chat mid-answer,
        # when awaiting could be cancelled.
        try:
            question_log.record(
                id=answer_id,
                assistant=assistant.name,
                model=assistant.model,
                question=question,
                hits=hits,
                first_token_ms=first_token_ms,
                total_ms=total_ms,
                usage=usage,
                error=error,
                guardrail=guardrail,
                guard_usage=guard_usage,
                catalog_filter=catalog_filter.describe() if catalog_filter else None,
                filter_usage=filter_usage,
            )
        except Exception:  # never let logging break a chat
            log.exception("Could not log the question")
