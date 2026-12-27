import asyncio

from langchain_core.embeddings import DeterministicFakeEmbedding
from langchain_core.messages import AIMessage
from test_api import parse_sse

from app.catalog_search import CatalogFilter, CatalogFilterer, looks_like_catalog_question
from app.knowledge import product_to_document
from app.rag import Assistant
from app.retrieval import HybridRetriever
from app.store import make_vector_store, rebuild

PRODUCTS = [
    {"productId": 2, "name": "Natural White Oak", "category": "Hardwood", "unitPrice": 7.5, "pricingUnit": "sq ft"},
    {
        "productId": 4,
        "name": "Hand-Scraped Hickory",
        "category": "Engineered wood",
        "unitPrice": 6.25,
        "pricingUnit": "sq ft",
    },
    {
        "productId": 5,
        "name": "Coastal Gray LVP",
        "category": "Vinyl plank",
        "unitPrice": 48,
        "pricingUnit": "box",
        "coveragePerBox": 20,
    },  # $2.40 per sq ft
    {"productId": 9, "name": "Plush Berber Carpet", "category": "Carpet", "unitPrice": 3.75, "pricingUnit": "sq ft"},
    {"productId": 10, "name": "Oak Stair Nosing", "category": "Hardwood", "unitPrice": 30, "pricingUnit": "piece"},
]
CATEGORIES = ["Carpet", "Engineered wood", "Hardwood", "Vinyl plank"]


def make_retriever(settings) -> HybridRetriever:
    store = make_vector_store(settings, DeterministicFakeEmbedding(size=64), persist=False)
    guide = product_to_document(PRODUCTS[0]).model_copy(
        update={"page_content": "Sweep hardwood often.", "metadata": {"source": "guide:care.md", "title": "Care"}}
    )
    rebuild(store, [guide] + [product_to_document(p) for p in PRODUCTS])
    return HybridRetriever(store, top_k=10, min_relevance=-1.0)


class FakeStructured:
    """Stands in for llm.with_structured_output(...): returns the given filter and records the prompts."""

    def __init__(self, parsed=None, error=None):
        self.parsed, self.error, self.prompts = parsed, error, []

    async def ainvoke(self, prompt):
        self.prompts.append(prompt)
        if self.error:
            raise self.error
        usage = {"input_tokens": 300, "output_tokens": 40, "total_tokens": 340}
        return {"parsed": self.parsed, "raw": AIMessage(content="", usage_metadata=usage)}


class FakeLLM:
    def __init__(self, structured):
        self.structured = structured

    def with_structured_output(self, schema, method, include_raw):
        assert schema is CatalogFilter and method == "json_schema" and include_raw
        return self.structured


def filterer(parsed=None, error=None) -> tuple[CatalogFilterer, FakeStructured]:
    structured = FakeStructured(parsed, error)
    return CatalogFilterer(FakeLLM(structured), "claude-haiku-5-5"), structured


def test_only_product_and_price_questions_get_the_extra_call():
    assert looks_like_catalog_question("Do you have hardwood under $5?")
    assert looks_like_catalog_question("what's your cheapest vinyl")
    assert not looks_like_catalog_question("How do I reset my password?")
    assert not looks_like_catalog_question("Do you work in Ann Arbor?")


def test_cleaned_keeps_real_categories_and_sensible_prices():
    raw = CatalogFilter(
        about_products=True, categories=["hardwood", "Bamboo"], max_price_per_sqft=3, min_price_per_sqft=6
    )
    cleaned = raw.cleaned(CATEGORIES)
    assert cleaned.categories == ["Hardwood"]  # matched without case; "Bamboo" isn't sold
    assert (cleaned.min_price_per_sqft, cleaned.max_price_per_sqft) == (3, 6)  # swapped into order
    assert CatalogFilter(about_products=False, categories=["Hardwood"]).cleaned(CATEGORIES) is None
    assert CatalogFilter(about_products=True, max_price_per_sqft=0).cleaned(CATEGORIES) is None  # nothing left


def test_where_and_matches_agree():
    f = CatalogFilter(about_products=True, categories=["Hardwood", "Carpet"], max_price_per_sqft=5)
    assert f.where() == {
        "$and": [
            {"kind": "catalog"},
            {"category": {"$in": ["Hardwood", "Carpet"]}},
            {"price_per_sqft": {"$lte": 5}},
        ]
    }
    metas = {p["name"]: product_to_document(p).metadata for p in PRODUCTS}
    assert [name for name, m in metas.items() if f.matches(m)] == ["Plush Berber Carpet"]
    assert f.matches({"source": "guide:care.md"})  # guides aren't filtered
    assert f.describe() == "products in Hardwood, Carpet and priced at most $5.00 per sq ft"


def test_filtered_search_keeps_only_matching_products_and_says_what_matched(settings):
    retriever = make_retriever(settings)
    under_five = CatalogFilter(about_products=True, max_price_per_sqft=5)
    hits = retriever.search("flooring under $5 a square foot", under_five)
    assert hits[0].source == "catalog:search"
    assert (
        "Matching products: Coastal Gray LVP, Plush Berber Carpet (2 of the 5 products" in hits[0].document.page_content
    )
    catalog = {h.source for h in hits[1:] if h.source.startswith("catalog:")}
    assert catalog == {"catalog:5", "catalog:9"}  # never the $7.50 oak, nor the stair nosing sold per piece
    assert "guide:care.md" in {h.source for h in hits}  # guides still come along

    none = retriever.search(
        "hardwood under $3", CatalogFilter(about_products=True, categories=["Hardwood"], max_price_per_sqft=3)
    )
    assert "Matching products: none (0 of the 5" in none[0].document.page_content
    # What is sold in that category is offered instead, with prices.
    assert (
        "Sold in those categories instead: Natural White Oak ($7.50 per sq ft), Oak Stair Nosing ($30.00 per piece)"
        in none[0].document.page_content
    )
    assert not [h for h in none[1:] if h.source.startswith("catalog:")]
    # Without a filter nothing changes.
    assert all(h.source != "catalog:search" for h in retriever.search("hardwood under $3"))


def test_categories_come_from_the_index(settings):
    assert make_retriever(settings).catalog_categories() == CATEGORIES


def test_filterer_asks_claude_with_the_categories_and_cleans_the_answer():
    f, structured = filterer(CatalogFilter(about_products=True, categories=["vinyl plank"], max_price_per_sqft=4))
    result, usage = asyncio.run(f.analyze("Any vinyl under $4?", CATEGORIES))
    assert result.categories == ["Vinyl plank"] and result.max_price_per_sqft == 4
    assert usage["input_tokens"] == 300
    assert "Carpet, Engineered wood, Hardwood, Vinyl plank" in structured.prompts[0]
    assert "Question: Any vinyl under $4?" in structured.prompts[0]


def test_filterer_skips_other_questions_and_survives_errors():
    f, structured = filterer(CatalogFilter(about_products=True, max_price_per_sqft=4))
    assert asyncio.run(f.analyze("How do I reset my password?", CATEGORIES)) == (None, None)
    assert structured.prompts == []  # no call at all
    broken, _ = filterer(error=RuntimeError("overloaded"))
    assert asyncio.run(broken.analyze("hardwood under $5", CATEGORIES)) == (None, None)


def test_the_chat_applies_the_filter_and_logs_it(app, client, settings, fake_llm):
    retriever = make_retriever(settings)
    f, _ = filterer(CatalogFilter(about_products=True, max_price_per_sqft=5))
    app.state.retriever = retriever
    app.state.assistant = Assistant(retriever, fake_llm, catalog_filterer=f)
    response = client.post("/api/assistant/chat", json={"message": "What flooring is under $5 a sq ft?"})
    assert parse_sse(response.text)[-1][0] == "done"
    [row] = app.state.question_log.rows("SELECT retrieved, catalog_filter, filter_cost_usd FROM question")
    assert row["catalog_filter"] == "products priced at most $5.00 per sq ft"
    assert row["filter_cost_usd"] > 0
    assert '"catalog:search"' in row["retrieved"] and '"catalog:2"' not in row["retrieved"]
