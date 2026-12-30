"""Finds the passages an answer should come from: hybrid search, reranking and a relevance cutoff.

1. Vector search in ChromaDB (meaning: "keep my floor shiny" finds the cleaning guide).
2. Keyword search with BM25 over the same documents (exact words: product names, "herringbone", "R-1002").
3. The two lists are merged with reciprocal rank fusion, so a passage found by both ranks first.
4. A small cross-encoder (FastEmbed, run locally) rereads each candidate together with the question and
   scores how well it answers it; the best few are kept.
5. If nothing is relevant enough, nothing is returned, and the assistant says it doesn't know instead of
   answering from loosely related text.
6. With a catalog filter (app/catalog_search.py), products that don't match it are dropped, ChromaDB adds the
   ones that do (a metadata-filtered search), and a note saying what matched comes first.
"""

import math
import re
from collections import Counter
from dataclasses import dataclass

from langchain_core.documents import Document
from langchain_core.vectorstores import VectorStore

from .catalog_search import CatalogFilter, filter_note

_WORD = re.compile(r"[a-z0-9]+")
_STOPWORDS = frozenset(
    [
        "a",
        "an",
        "and",
        "are",
        "as",
        "at",
        "be",
        "but",
        "by",
        "can",
        "do",
        "does",
        "for",
        "from",
        "how",
        "i",
        "if",
        "in",
        "into",
        "is",
        "it",
        "its",
        "my",
        "of",
        "on",
        "or",
        "so",
        "that",
        "the",
        "their",
        "there",
        "these",
        "this",
        "to",
        "was",
        "we",
        "what",
        "when",
        "where",
        "which",
        "who",
        "why",
        "will",
        "with",
        "you",
        "your",
    ]
)
# Reciprocal rank fusion constant: 60 is the value from the original paper and the usual default.
RRF_K = 60


def _stem(word: str) -> str:
    """A very light stemmer, so "cleaning", "cleans" and "cleaned" all match "clean"."""
    for suffix in ("ing", "ed", "es", "s"):
        if len(word) > len(suffix) + 3 and word.endswith(suffix):
            return word[: -len(suffix)]
    return word


def tokenize(text: str) -> list[str]:
    return [_stem(w) for w in _WORD.findall(text.lower()) if w not in _STOPWORDS]


class BM25:
    """Okapi BM25 keyword ranking over a fixed list of documents (small enough to keep in memory)."""

    def __init__(self, documents: list[Document], k1: float = 1.5, b: float = 0.75):
        self.documents = documents
        self.k1, self.b = k1, b
        self.terms = [Counter(tokenize(d.page_content + " " + d.metadata.get("title", ""))) for d in documents]
        self.lengths = [sum(t.values()) for t in self.terms]
        self.average_length = (sum(self.lengths) / len(self.lengths)) if documents else 0
        frequency = Counter(term for t in self.terms for term in t)
        n = len(documents)
        self.idf = {term: math.log(1 + (n - f + 0.5) / (f + 0.5)) for term, f in frequency.items()}

    def search(self, query: str, k: int) -> list[tuple[Document, float]]:
        words = set(tokenize(query))
        scored = []
        for doc, terms, length in zip(self.documents, self.terms, self.lengths, strict=True):
            score = 0.0
            for word in words & terms.keys():
                tf = terms[word]
                score += (
                    self.idf[word]
                    * tf
                    * (self.k1 + 1)
                    / (tf + self.k1 * (1 - self.b + self.b * length / (self.average_length or 1)))
                )
            if score > 0:
                scored.append((doc, score))
        scored.sort(key=lambda pair: pair[1], reverse=True)
        return scored[:k]


class LocalReranker:
    """A cross-encoder (ms-marco-MiniLM-L-6-v2, about 80 MB) run locally with FastEmbed. Unlike the embedding
    model, it reads the question and a passage together, so it judges relevance much more precisely; it's only
    run on the few candidates the searches found. Scores are unbounded (above 0 is usually relevant)."""

    def __init__(self, model_name: str, cache_dir: str):
        from fastembed.rerank.cross_encoder import TextCrossEncoder  # not loaded by tests

        self.model = TextCrossEncoder(model_name=model_name, cache_dir=cache_dir)

    def score(self, query: str, texts: list[str]) -> list[float]:
        return [float(s) for s in self.model.rerank(query, texts)] if texts else []


@dataclass
class Hit:
    """One retrieved passage and why it was picked (the scores are logged, not shown to readers)."""

    document: Document
    vector: float | None = None  # cosine relevance from ChromaDB, 0 to 1
    keyword: float | None = None  # BM25 score
    rerank: float | None = None  # cross-encoder score
    fused: float = 0.0  # reciprocal rank fusion of the two searches

    @property
    def source(self) -> str:
        return self.document.metadata.get("source", "")


class HybridRetriever:
    """Vector + keyword search, fused, optionally reranked, with a relevance cutoff (see the module docstring).

    min_relevance: if even the best vector match is below this, the question isn't covered: return nothing.
    min_rerank_score: with a reranker, passages scoring below this are dropped (all of them, if none pass).
    """

    def __init__(
        self,
        store: VectorStore,
        top_k: int = 4,
        candidates: int = 10,
        keyword_search: bool = True,
        reranker: LocalReranker | None = None,
        min_relevance: float = 0.0,
        min_rerank_score: float | None = None,
    ):
        self.store = store
        self.top_k = top_k
        self.candidates = candidates
        self.keyword_search = keyword_search
        self.reranker = reranker
        self.min_relevance = min_relevance
        self.min_rerank_score = min_rerank_score
        self._bm25: BM25 | None = None
        self._bm25_version: tuple | None = None

    def keyword_index(self) -> BM25:
        """BM25 over everything in the collection, rebuilt whenever the collection changes (the catalog and
        guides are refreshed in the background). The collection is a few dozen passages, so reading it back
        for each question is cheap."""
        current = self.store.get(include=["documents", "metadatas"])
        version = tuple(zip(current["ids"], current["documents"], strict=True))
        if version != self._bm25_version:
            documents = [
                Document(page_content=text, metadata=meta or {})
                for text, meta in zip(current["documents"], current["metadatas"], strict=True)
            ]
            self._bm25, self._bm25_version = BM25(documents), version
        return self._bm25

    def catalog_categories(self) -> list[str]:
        """The categories of the products in the index (for the catalog filter prompt)."""
        metadatas = self.store.get(where={"kind": "catalog"}, include=["metadatas"])["metadatas"]
        return sorted({m["category"] for m in metadatas if m and m.get("category")})

    def search(self, query: str, catalog_filter: CatalogFilter | None = None) -> list[Hit]:
        hits: dict[tuple, Hit] = {}

        def hit_for(doc: Document) -> Hit:
            key = (doc.metadata.get("source"), doc.page_content)
            return hits.setdefault(key, Hit(doc))

        vector_results = self.store.similarity_search_with_relevance_scores(query, k=self.candidates)
        for rank, (doc, relevance) in enumerate(vector_results):
            hit = hit_for(doc)
            hit.vector = relevance
            hit.fused += 1 / (RRF_K + rank + 1)
        if self.keyword_search:
            for rank, (doc, score) in enumerate(self.keyword_index().search(query, self.candidates)):
                hit = hit_for(doc)
                hit.keyword = score
                hit.fused += 1 / (RRF_K + rank + 1)

        # The cutoff: a question nothing in the index is close to (the weather, homework) gets no sources. A question
        # with a catalog filter is already known to be about products (Claude made the filter), so it's never cut off:
        # "anything under $3?" may match nothing closely, and the filter's note is then exactly the answer.
        best_vector = max((h.vector for h in hits.values() if h.vector is not None), default=0.0)
        if best_vector < self.min_relevance and catalog_filter is None:
            return []

        note = None
        if catalog_filter is not None:
            # Products found by the filtered ChromaDB search join the candidates; products that break the
            # filter leave them, whichever search found them.
            filtered = self.store.similarity_search_with_relevance_scores(
                query, k=self.candidates, filter=catalog_filter.where()
            )
            for rank, (doc, relevance) in enumerate(filtered):
                hit = hit_for(doc)
                hit.vector = relevance
                hit.fused += 1 / (RRF_K + rank + 1)
            hits = {key: h for key, h in hits.items() if catalog_filter.matches(h.document.metadata)}
            matching = self.store.get(where=catalog_filter.where(), include=["metadatas"])["metadatas"]
            catalog_size = len(self.store.get(where={"kind": "catalog"}, include=[])["ids"])
            alternatives = []
            if not matching and catalog_filter.categories:
                in_categories = {"$and": [{"kind": "catalog"}, {"category": {"$in": catalog_filter.categories}}]}
                alternatives = sorted(
                    f"{m['title']} (${m['unit_price']:.2f} per {m['pricing_unit']})"
                    for m in self.store.get(where=in_categories, include=["metadatas"])["metadatas"]
                )
            note = Hit(
                filter_note(catalog_filter, sorted(m.get("title", "") for m in matching), catalog_size, alternatives)
            )

        ranked = sorted(hits.values(), key=lambda h: h.fused, reverse=True)
        if self.reranker is None:
            return ([note] if note else []) + ranked[: self.top_k]

        scores = self.reranker.score(query, [h.document.page_content for h in ranked])
        for hit, score in zip(ranked, scores, strict=True):
            hit.rerank = score
        ranked.sort(key=lambda h: h.rerank, reverse=True)
        if self.min_rerank_score is not None:
            ranked = [h for h in ranked if h.rerank >= self.min_rerank_score]
        return ([note] if note else []) + ranked[: self.top_k]
