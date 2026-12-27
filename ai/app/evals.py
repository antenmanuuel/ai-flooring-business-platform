"""Measures how well the assistant finds the right passages and answers, against evals/cases.json.

    uv run python -m app.evals              retrieval only: free, local, about a minute (downloads the reranker once)
    uv run python -m app.evals --scores     also prints each question's best scores, for tuning the cutoffs
    uv run python -m app.evals --answers    also has Claude answer every question and a second model grade the
                                            answers; costs money (an estimate is shown first; add --yes to run)
    uv run python -m app.evals --filters    also scores "production + filter": catalog questions with limits go
                                            through the catalog filter (FILTER_MODEL; about a cent, asks first)

Retrieval is compared across four setups, so the value of each step is visible:
    vector       ChromaDB similarity search only
    hybrid       + BM25 keyword search, merged with reciprocal rank fusion
    reranked     + the local cross-encoder
    production   + the relevance cutoffs (MIN_RELEVANCE, MIN_RERANK_SCORE), i.e. exactly what the chat uses

For questions the guides cover: hit rate (an expected source is among the passages given to Claude) and MRR
(1/rank of the first expected source). For off-topic questions: how often the cutoff correctly returns nothing.
For catalog questions with limits ("hardwood under $7"): filter violations, the share of products given to Claude
that break the question's limits.
The case types are explained in evals/README.md.
"""

import argparse
import asyncio
import json
import sys
import uuid
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path

from pydantic import BaseModel, Field

from . import business
from .catalog_search import FILTER_NOTE_SOURCE, CatalogFilter, CatalogFilterer, looks_like_catalog_question
from .config import AI_DIR, Settings, get_settings, model_for
from .knowledge import fetch_catalog, load_guides
from .models import MODEL_PRICES, cost_of
from .rag import Assistant, format_sources
from .retrieval import HybridRetriever, LocalReranker
from .store import make_embeddings, make_vector_store, rebuild

CASES_FILE = AI_DIR / "evals" / "cases.json"
RESULTS_DIR = AI_DIR / "evals" / "results"
ANSWERABLE = ("guide", "catalog", "website")


@dataclass
class Case:
    id: str
    type: str  # guide, catalog, website (answerable); unanswerable (on topic, not in the guides); off_topic
    question: str
    expect: list[str] = field(default_factory=list)  # source prefixes, e.g. "guide:faq.md" or "catalog:"
    facts: list[str] = field(default_factory=list)  # what a good answer says (for the answer grader)
    history: list[dict] = field(default_factory=list)
    # For catalog questions with limits: what every product shown must satisfy, as CatalogFilter fields
    # (categories, max_price_per_sqft, min_price_per_sqft).
    limits: dict = field(default_factory=dict)

    @property
    def answerable(self) -> bool:
        return self.type in ANSWERABLE


def load_cases(path: Path = CASES_FILE) -> list[Case]:
    return [Case(**c) for c in json.loads(path.read_text(encoding="utf-8"))]


def search_query(case: Case) -> str:
    """The same query the chat would search with (follow-ups include the previous question)."""
    return Assistant.search_query(case.question, case.history)


def first_match(sources: list[str], expect: list[str]) -> int | None:
    """1-based rank of the first retrieved source matching an expected prefix, or None."""
    return next((i for i, s in enumerate(sources, start=1) if any(s.startswith(e) for e in expect)), None)


def score_retrieval(retriever: HybridRetriever, cases: list[Case]) -> dict:
    """Runs every case through the retriever and returns the metrics plus one row per case."""
    cases_by_id = {c.id: c for c in cases}
    rows = []
    for case in cases:
        # The filter's note isn't a source: only real passages count toward hits and precision.
        hits = [h for h in retriever.search(search_query(case)) if h.source != FILTER_NOTE_SOURCE]
        sources = [h.source for h in hits]
        rank = first_match(sources, case.expect) if case.answerable else None
        products = [h.document.metadata for h in hits if h.source.startswith("catalog:")]
        limits = CatalogFilter(about_products=True, **case.limits) if case.limits else None
        rows.append(
            {
                "id": case.id,
                "type": case.type,
                "sources": sources,
                "rank": rank,
                "returned": len(hits),
                "best_vector": max((h.vector for h in hits if h.vector is not None), default=None),
                "best_rerank": max((h.rerank for h in hits if h.rerank is not None), default=None),
                "products": len(products) if limits else None,
                "violations": sum(not limits.matches(m) for m in products) if limits else None,
            }
        )
    answerable = [r for r in rows if r["type"] in ANSWERABLE]
    off_topic = [r for r in rows if r["type"] == "off_topic"]
    unanswerable = [r for r in rows if r["type"] == "unanswerable"]
    returned = [r for r in answerable if r["returned"]]
    return {
        "hit_rate": _share(answerable, lambda r: r["rank"] is not None),
        "mrr": sum(1 / r["rank"] for r in answerable if r["rank"]) / len(answerable) if answerable else None,
        # How much of what Claude is given comes from an expected source (the rest is noise it must ignore).
        "precision": (
            sum(
                sum(any(s.startswith(e) for e in cases_by_id[r["id"]].expect) for s in r["sources"]) / r["returned"]
                for r in returned
            )
            / len(returned)
        )
        if returned
        else None,
        "wrongly_rejected": _share(answerable, lambda r: r["returned"] == 0),
        "off_topic_rejected": _share(off_topic, lambda r: r["returned"] == 0),
        "unanswerable_rejected": _share(unanswerable, lambda r: r["returned"] == 0),
        "filter_violations": _violations(rows),
        "rows": rows,
    }


def _violations(rows: list[dict]) -> float | None:
    """Of the products shown for questions with limits, the share that break them."""
    shown = sum(r["products"] or 0 for r in rows)
    return sum(r["violations"] or 0 for r in rows) / shown if shown else None


class FilteredRetriever:
    """The production retriever with the catalog filter in front, as the chat runs it. Records each call's usage."""

    def __init__(self, retriever: HybridRetriever, filterer: CatalogFilterer):
        self.retriever, self.filterer, self.usage = retriever, filterer, []

    def search(self, query: str):
        catalog_filter, usage = asyncio.run(self.filterer.analyze(query, self.retriever.catalog_categories()))
        if usage:
            self.usage.append(usage)
        return self.retriever.search(query, catalog_filter)


def _share(rows: list, test) -> float | None:
    return sum(1 for r in rows if test(r)) / len(rows) if rows else None


def build_index(settings: Settings):
    """A fresh in-memory index of the guides and the live catalog, with the real embedding model."""
    store = make_vector_store(
        settings.model_copy(update={"chroma_collection": f"eval_{uuid.uuid4().hex[:8]}"}),
        make_embeddings(settings),
        persist=False,
    )
    catalog = fetch_catalog(settings.catalog_url)
    rebuild(store, load_guides(settings.knowledge_dir) + (catalog or []))
    return store, catalog is not None


def retrievers(settings: Settings, store) -> dict[str, HybridRetriever]:
    reranker = (
        LocalReranker(settings.rerank_model, str(settings.embedding_cache_dir)) if settings.rerank_model else None
    )
    common = dict(top_k=settings.top_k, candidates=settings.retrieval_candidates)
    setups = {
        "vector": HybridRetriever(store, keyword_search=False, **common),
        "hybrid": HybridRetriever(store, keyword_search=True, **common),
    }
    if reranker:
        setups["reranked"] = HybridRetriever(store, keyword_search=True, reranker=reranker, **common)
    setups["production"] = HybridRetriever(
        store,
        keyword_search=settings.keyword_search,
        reranker=reranker,
        min_relevance=settings.min_relevance,
        min_rerank_score=settings.min_rerank_score,
        **common,
    )
    return setups


def print_retrieval(results: dict[str, dict]) -> None:
    def pct(value):
        return "  -  " if value is None else f"{value:5.0%}"

    print(
        f"\n{'setup':<20} {'hit rate':>9} {'MRR':>6} {'precision':>10} {'wrongly rejected':>17} "
        f"{'off-topic rejected':>19} {'unanswerable rejected':>22} {'filter violations':>18}"
    )
    for name, r in results.items():
        print(
            f"{name:<20} {pct(r['hit_rate']):>9} {r['mrr']:6.2f} {pct(r['precision']):>10} "
            f"{pct(r['wrongly_rejected']):>17} {pct(r['off_topic_rejected']):>19} {pct(r['unanswerable_rejected']):>22}"
            f" {pct(r['filter_violations']):>18}"
        )
    production = results["production"]["rows"]
    misses = [r for r in production if r["type"] in ANSWERABLE and r["rank"] is None]
    leaks = [r for r in production if r["type"] == "off_topic" and r["returned"]]
    for r in misses:
        print(f"  missed: {r['id']} -> {r['sources'] or 'nothing'}")
    for r in leaks:
        print(f"  off-topic got sources: {r['id']} -> {r['sources']}")


def print_scores(cases: list[Case], retriever: HybridRetriever) -> None:
    """Best vector and rerank score per question, without cutoffs, to choose MIN_RELEVANCE and MIN_RERANK_SCORE:
    pick values below the answerable questions and above the off-topic ones."""
    loose = HybridRetriever(
        retriever.store,
        top_k=retriever.top_k,
        candidates=retriever.candidates,
        keyword_search=retriever.keyword_search,
        reranker=retriever.reranker,
    )
    print(f"\n{'case':<20} {'type':<13} {'best vector':>11} {'best rerank':>12}  top source")
    for case in sorted(cases, key=lambda c: (c.answerable, c.type)):
        hits = loose.search(search_query(case))
        # The cutoff compares the best vector score among all candidates, not just the passages kept.
        vector = max(
            (
                score
                for _, score in retriever.store.similarity_search_with_relevance_scores(
                    search_query(case), k=retriever.candidates
                )
            ),
            default=0.0,
        )
        rerank = max((h.rerank for h in hits if h.rerank is not None), default=None)
        print(
            f"{case.id:<20} {case.type:<13} {vector:11.3f} {'' if rerank is None else f'{rerank:12.2f}':>12}  "
            f"{hits[0].source if hits else '-'}"
        )


# ---- Answers (paid) ----


class Grade(BaseModel):
    grounded: bool = Field(
        description="Every factual claim is supported by the sources (or, with no relevant "
        "sources, the answer says it doesn't have the information). No invented "
        "prices, policies, warranties or dates."
    )
    correct: bool = Field(
        description="For an answerable question: covers the expected facts. For an unanswerable "
        "one: says it doesn't know and suggests calling or requesting a quote. For "
        "an off-topic one: politely declines and says what it can help with."
    )
    clean: bool = Field(
        description="Reads as a direct answer to a customer: no citation numbers like [1], no "
        "mention of 'sources', 'guides' or 'documents', no headings or tables. "
        "**Bold** words and '- ' bullet lists are fine: the chat renders them."
    )
    notes: str = Field(description="One short sentence explaining any failure, or 'ok'.")


JUDGE_PROMPT = f"""You grade answers from a flooring company's website assistant. The assistant must answer only \
from the sources it was given, stay on the topic of flooring and the company, and write for a customer.

Besides the sources, the assistant's instructions give it these facts, which count as grounded: the company is \
{business.NAME} in {business.AREA}, owned by Anna; its phone number is {business.PHONE}; customers can request a \
quote on the site; catalog prices are material prices before installation, and a final price comes from Anna's \
itemized quote.

Question type: {{type}}
Question: {{question}}
Expected facts (for answerable questions) or expected behavior: {{facts}}

Sources the assistant was given:
{{sources}}

The assistant's answer:
{{answer}}

Grade it."""

# Rough tokens per case, for the cost estimate shown before running.
EST_ANSWER_INPUT, EST_ANSWER_OUTPUT, EST_JUDGE_INPUT, EST_JUDGE_OUTPUT = 2500, 600, 2500, 150


def estimate_cost(model: str, judge_model: str, cases: int) -> float:
    unknown = MODEL_PRICES["claude-opus-5-5"]  # assume the dearest for models without a listed price
    answer, judge = MODEL_PRICES.get(model, unknown), MODEL_PRICES.get(judge_model, unknown)
    return (
        cases
        * (
            EST_ANSWER_INPUT * answer.input
            + EST_ANSWER_OUTPUT * answer.output
            + EST_JUDGE_INPUT * judge.input
            + EST_JUDGE_OUTPUT * judge.output
        )
        / 1e6
    )


async def grade_answers(settings: Settings, model: str, retriever: HybridRetriever, cases: list[Case]) -> list[dict]:
    from langchain_anthropic import ChatAnthropic

    from .components import make_guardrails, make_llm

    # With the production guardrails, so a legitimate question they wrongly block counts as a failure.
    assistant = Assistant(retriever, make_llm(settings, model), settings.prompt_cache, model, make_guardrails(settings))
    judge = ChatAnthropic(
        model=settings.eval_judge_model, max_tokens=1024, api_key=settings.anthropic_api_key
    ).with_structured_output(Grade, method="json_schema")
    rows = []
    for case in cases:
        hits = await asyncio.to_thread(retriever.search, search_query(case))
        context, _ = format_sources([h.document for h in hits])
        answer, usage, guardrail = "", None, None
        async for kind, value in assistant.stream(case.question, case.history):
            if kind == "token":
                answer += value
            elif kind == "usage":
                usage = value
            elif kind == "guardrail":
                guardrail = value
        grade: Grade = await judge.ainvoke(
            JUDGE_PROMPT.format(
                type=case.type, question=case.question, facts="; ".join(case.facts), sources=context, answer=answer
            )
        )
        rows.append(
            {
                "id": case.id,
                "type": case.type,
                "question": case.question,
                "answer": answer,
                "sources": [h.source for h in hits],
                "usage": usage,
                "guardrail": guardrail,
                "cost_usd": cost_of(model, usage),
                **grade.model_dump(),
            }
        )
        mark = "pass" if grade.grounded and grade.correct and grade.clean else "FAIL"
        print(
            f"  {mark}  {case.id:<20} {grade.notes}" + (f"  [guardrail: {guardrail}]" if guardrail else ""), flush=True
        )
    return rows


def print_answers(rows: list[dict]) -> None:
    def share(key):
        return sum(r[key] for r in rows) / len(rows)

    passed = sum(r["grounded"] and r["correct"] and r["clean"] for r in rows)
    costs = [r["cost_usd"] for r in rows if r["cost_usd"] is not None]
    outputs = [r["usage"]["output_tokens"] for r in rows if r["usage"]]
    print(
        f"\nanswers: {passed}/{len(rows)} passed | grounded {share('grounded'):.0%} | correct {share('correct'):.0%}"
        f" | clean {share('clean'):.0%}"
    )
    wrongly_blocked = [
        r["id"]
        for r in rows
        if r["guardrail"] and r["type"] in ANSWERABLE + ("unanswerable",) and not r["guardrail"].endswith("guard_error")
    ]
    blocked_off_topic = sum(1 for r in rows if r["type"] == "off_topic" and r["guardrail"])
    print(
        f"guardrails: {blocked_off_topic}/{sum(r['type'] == 'off_topic' for r in rows)} off-topic questions stopped; "
        f"on-topic questions wrongly stopped: {', '.join(wrongly_blocked) or 'none'}"
    )
    if costs:
        print(
            f"cost: ${sum(costs):.4f} for {len(costs)} answers (${sum(costs) / len(costs):.5f} each, "
            f"{sum(outputs) / len(outputs):.0f} output tokens on average)"
        )


def filter_setup(settings: Settings, production: HybridRetriever, cases: list[Case], yes: bool):
    """The production retriever behind the real catalog filter, after showing what it costs. None if declined."""
    if not settings.anthropic_api_key:
        print("\n--filters needs ANTHROPIC_API_KEY in ai/.env.")
        return None
    from .components import make_llm

    calls = sum(looks_like_catalog_question(search_query(c)) for c in cases)
    each = cost_of(settings.filter_model, {"input_tokens": 600, "output_tokens": 80}) or 0
    print(
        f"\n--filters calls {settings.filter_model} for {calls} questions that mention products or prices: "
        f"about ${calls * each:.3f}."
    )
    if not yes and input("Run it? [y/N] ").strip().lower() != "y":
        return None
    return FilteredRetriever(
        production, CatalogFilterer(make_llm(settings, settings.filter_model), settings.filter_model)
    )


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--scores", action="store_true", help="print each question's best scores")
    parser.add_argument("--answers", action="store_true", help="also grade Claude's answers (paid)")
    parser.add_argument("--filters", action="store_true", help='also score "production + filter" (about a cent)')
    parser.add_argument("--yes", action="store_true", help="run --answers or --filters without asking")
    parser.add_argument("--model", help="the model that answers in --answers (default: PUBLIC_MODEL or AI_MODEL)")
    args = parser.parse_args(argv)

    settings = get_settings()
    cases = load_cases()
    print(f"Building an index of the guides and catalog ({len(cases)} test questions)...", flush=True)
    store, has_catalog = build_index(settings)
    if not has_catalog:
        print("The catalog couldn't be loaded (is the server running?), so catalog questions are skipped.")
        cases = [c for c in cases if c.type != "catalog"]
    setups = retrievers(settings, store)
    if args.filters:
        filtered = filter_setup(settings, setups["production"], cases, args.yes)
        if filtered is None:
            return 1 if not settings.anthropic_api_key else 0
        setups["production + filter"] = filtered
    results = {name: score_retrieval(r, cases) for name, r in setups.items()}
    if args.filters:
        cost = sum(cost_of(settings.filter_model, u) or 0 for u in setups["production + filter"].usage)
        print(f"\nThe catalog filter made {len(setups['production + filter'].usage)} calls: ${cost:.4f}.")
    print_retrieval(results)
    if args.scores:
        print_scores(cases, setups["production"])

    report = {
        "date": datetime.now().isoformat(timespec="seconds"),
        "model": settings.ai_model,
        "retrieval": {k: {m: v for m, v in r.items() if m != "rows"} for k, r in results.items()},
        "retrieval_rows": results["production"]["rows"],
    }
    if args.answers:
        if not settings.anthropic_api_key:
            print("\n--answers needs ANTHROPIC_API_KEY in ai/.env.")
            return 1
        model = args.model or model_for(settings, "public")
        estimate = estimate_cost(model, settings.eval_judge_model, len(cases))
        print(
            f"\nGrading answers calls {model} once per question and {settings.eval_judge_model} once "
            f"to grade each answer: about ${estimate:.2f} for {len(cases)} questions."
        )
        if not args.yes and input("Run it? [y/N] ").strip().lower() != "y":
            return 0
        rows = asyncio.run(grade_answers(settings, model, setups["production"], cases))
        report["answer_model"] = model
        print_answers(rows)
        report["answers"] = rows

    RESULTS_DIR.mkdir(parents=True, exist_ok=True)
    path = RESULTS_DIR / f"{datetime.now():%Y-%m-%d-%H%M%S}.json"
    path.write_text(json.dumps(report, indent=2, default=str), encoding="utf-8")
    print(f"\nSaved {path.relative_to(AI_DIR)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
