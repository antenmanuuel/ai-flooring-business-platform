from langchain_core.documents import Document
from langchain_core.embeddings import Embeddings

from app.retrieval import BM25, HybridRetriever, tokenize
from app.store import make_vector_store, rebuild


def doc(text: str, source: str, title: str = "") -> Document:
    return Document(text, metadata={"source": source, "title": title or source, "section": ""})


DOCS = [
    doc("Sweep or vacuum hardwood floors often and clean with a damp mop.", "guide:hardwood-care.md"),
    doc("Grout lines in tile should be sealed once a year.", "guide:tile-care.md"),
    doc("Herringbone and chevron patterns take longer to install.", "guide:installation-process.md"),
    doc(
        "Product: Natural White Oak\nCategory: Hardwood\nMaterial price: $7.50 per sq ft",
        "catalog:2",
        "Natural White Oak",
    ),
]


class TopicEmbeddings(Embeddings):
    """Tiny controllable embeddings: one dimension per topic word, so similarity is predictable."""

    TOPICS = ["hardwood", "tile", "herringbone", "oak", "weather"]

    def embed_documents(self, texts):
        return [self.embed_query(t) for t in texts]

    def embed_query(self, text):
        words = set(tokenize(text))
        vector = [1.0 if topic in words else 0.0 for topic in self.TOPICS]
        return vector if any(vector) else [0.0, 0.0, 0.0, 0.0, 0.01]


class FakeReranker:
    """Scores a passage by how many of the question's words it contains; records what it was asked."""

    def __init__(self):
        self.calls = []

    def score(self, query, texts):
        self.calls.append((query, texts))
        words = set(tokenize(query))
        return [float(len(words & set(tokenize(t)))) - 1 for t in texts]


def make_store(settings, docs=DOCS):
    store = make_vector_store(settings, TopicEmbeddings(), persist=False)
    rebuild(store, docs)
    return store


def test_tokenize_drops_stopwords_and_light_stems():
    assert tokenize("How do I clean the floors when cleaning?") == ["clean", "floor", "clean"]


def test_bm25_ranks_exact_words():
    results = BM25(DOCS).search("herringbone pattern", k=3)
    assert results[0][0].metadata["source"] == "guide:installation-process.md"
    assert BM25(DOCS).search("spaceship", k=3) == []


def test_hybrid_merges_vector_and_keyword_results(settings):
    retriever = HybridRetriever(make_store(settings), top_k=2, min_relevance=0.0)
    hits = retriever.search("natural white oak price")
    assert hits[0].source == "catalog:2"
    assert hits[0].vector is not None and hits[0].keyword is not None  # found by both searches
    assert hits[0].fused > hits[-1].fused


def test_keyword_search_can_be_turned_off(settings):
    retriever = HybridRetriever(make_store(settings), top_k=4, keyword_search=False, min_relevance=0.0)
    assert all(h.keyword is None for h in retriever.search("herringbone"))


def test_off_topic_questions_get_no_sources(settings):
    retriever = HybridRetriever(make_store(settings), top_k=4, min_relevance=0.5)
    assert retriever.search("will it rain tomorrow?") == []
    assert retriever.search("how do I care for hardwood?") != []


def test_reranker_orders_and_filters_candidates(settings):
    reranker = FakeReranker()
    retriever = HybridRetriever(
        make_store(settings), top_k=4, reranker=reranker, min_relevance=0.0, min_rerank_score=0.5
    )
    hits = retriever.search("seal tile grout")
    assert [h.source for h in hits] == ["guide:tile-care.md"]  # the others score below 0.5
    assert hits[0].rerank == 2.0 and reranker.calls[0][0] == "seal tile grout"


def test_keyword_index_follows_changes_to_the_collection(settings):
    store = make_store(settings)
    retriever = HybridRetriever(store, top_k=4, min_relevance=0.0)
    assert not any(h.source == "guide:faq.md" for h in retriever.search("warranty"))
    store.add_documents([doc("Our warranty covers installation for two years.", "guide:faq.md")], ids=["faq"])
    assert retriever.search("warranty")[0].source == "guide:faq.md"
