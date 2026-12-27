"""Catalog questions with limits ("hardwood under $8 a sq ft"): Claude turns the question into a filter, and
ChromaDB applies it to the products' metadata (the self-query pattern).

Vector and keyword search match meaning and words, not numbers, so on their own they happily return a $7.50
hardwood for "under $5". With a filter, only products that really match are given to Claude, plus a short note
saying what was searched for, so "nothing matches" is an answer it can give instead of suggesting something else.

Claude is only asked when a question looks like it's about products or prices (looks_like_catalog_question), so
most questions cost nothing extra.
"""

import logging
import re

from langchain_core.documents import Document
from pydantic import BaseModel, Field

log = logging.getLogger(__name__)

FILTER_NOTE_SOURCE = "catalog:search"  # the note's source, so it can be told apart from real products

# Words that suggest a question about what's sold or what it costs; anything else skips the filter step.
_CATALOG_HINT = re.compile(
    r"\$|\d|\b(price|prices|priced|cost|costs|cheap|cheaper|cheapest|afford|budget|expensive|under|below|less than|"
    r"over|above|between|per square|sq ?ft|square f(oo|ee)t|hardwood|wood|oak|hickory|vinyl|lvp|plank|laminate|tile|"
    r"tiles|porcelain|ceramic|carpet|berber|stone|marble|product|products|flooring options|sell|carry|offer)\b",
    re.IGNORECASE,
)


def looks_like_catalog_question(text: str) -> bool:
    return bool(_CATALOG_HINT.search(text))


class CatalogFilter(BaseModel):
    """What the reader asked for, as limits on the catalog. Empty limits mean "no filter"."""

    about_products: bool = Field(description="True only if the question asks which products are sold or what they cost")
    categories: list[str] = Field(
        default_factory=list,
        description="Catalog categories the reader asked for, copied exactly from the list given; empty for any",
    )
    max_price_per_sqft: float | None = Field(
        default=None, description="Highest material price per square foot in dollars, if the reader gave one"
    )
    min_price_per_sqft: float | None = Field(
        default=None, description="Lowest material price per square foot in dollars, if the reader gave one"
    )

    @property
    def is_empty(self) -> bool:
        return not self.categories and self.max_price_per_sqft is None and self.min_price_per_sqft is None

    def where(self) -> dict:
        """The ChromaDB metadata filter. Products sold per piece or roll have no price per sq ft, so a price limit
        leaves them out."""
        conditions: list[dict] = [{"kind": "catalog"}]
        if self.categories:
            conditions.append({"category": {"$in": self.categories}})
        if self.max_price_per_sqft is not None:
            conditions.append({"price_per_sqft": {"$lte": self.max_price_per_sqft}})
        if self.min_price_per_sqft is not None:
            conditions.append({"price_per_sqft": {"$gte": self.min_price_per_sqft}})
        return conditions[0] if len(conditions) == 1 else {"$and": conditions}

    def matches(self, metadata: dict) -> bool:
        """The same test in Python, for passages found by keyword search (which doesn't go through ChromaDB)."""
        if metadata.get("kind") != "catalog":
            return True  # guides aren't filtered
        if self.categories and metadata.get("category") not in self.categories:
            return False
        price = metadata.get("price_per_sqft")
        if self.max_price_per_sqft is not None and (price is None or price > self.max_price_per_sqft):
            return False
        return not (self.min_price_per_sqft is not None and (price is None or price < self.min_price_per_sqft))

    def describe(self) -> str:
        parts = []
        if self.categories:
            parts.append("in " + ", ".join(self.categories))
        if self.min_price_per_sqft is not None and self.max_price_per_sqft is not None:
            parts.append(f"priced ${self.min_price_per_sqft:.2f} to ${self.max_price_per_sqft:.2f} per sq ft")
        elif self.max_price_per_sqft is not None:
            parts.append(f"priced at most ${self.max_price_per_sqft:.2f} per sq ft")
        elif self.min_price_per_sqft is not None:
            parts.append(f"priced at least ${self.min_price_per_sqft:.2f} per sq ft")
        return "products " + " and ".join(parts)

    def cleaned(self, categories: list[str]) -> "CatalogFilter | None":
        """Keeps only real categories (matched without regard to case) and sensible prices; None when nothing is
        left to filter on, so the normal search runs."""
        if not self.about_products:
            return None
        known = {c.lower(): c for c in categories}
        low = self.min_price_per_sqft if self.min_price_per_sqft and self.min_price_per_sqft > 0 else None
        high = self.max_price_per_sqft if self.max_price_per_sqft and self.max_price_per_sqft > 0 else None
        if low is not None and high is not None and low > high:
            low, high = high, low
        result = CatalogFilter(
            about_products=True,
            categories=sorted({known[c.lower()] for c in self.categories if c.lower() in known}),
            max_price_per_sqft=high,
            min_price_per_sqft=low,
        )
        return None if result.is_empty else result


def filter_note(
    catalog_filter: CatalogFilter, matching: list[str], catalog_size: int, alternatives: list[str] = ()
) -> Document:
    """A passage telling Claude what was searched for and which products (by name) matched, so it can say when
    nothing does. alternatives: when nothing matched, what is sold in the asked-for categories, with prices."""
    names = ", ".join(matching) or "none"
    text = (
        f"Catalog search for {catalog_filter.describe()}. "
        f"Matching products: {names} ({len(matching)} of the {catalog_size} products in the catalog). "
        "Products sold per piece or roll have no price per square foot and aren't included in price limits."
    )
    if not matching and alternatives:
        text += f" Sold in those categories instead: {', '.join(alternatives)}."
    text += " Tell the reader the result in plain words, without mentioning this search."
    return Document(
        page_content=text, metadata={"source": FILTER_NOTE_SOURCE, "title": "Catalog search", "section": ""}
    )


PROMPT = """You turn a question to a flooring store's website assistant into catalog search limits.

Catalog categories (copy these exactly): {categories}
Prices are material prices per square foot.

Rules:
- about_products is true only when the question asks which flooring products are sold, recommends some, or asks
  what they cost. Questions about installation, care, the website or anything else are false.
- categories: only those the reader asked for. "wood" can mean Hardwood and Engineered wood; "tile" every tile
  category. Leave it empty for "any flooring" and for properties like "waterproof" or "pet friendly".
- Prices: "under $5" -> max 5; "over $3" -> min 3; "between $3 and $6" -> both. Words without a number ("cheap",
  "budget") give no price.
- Use earlier messages only to understand a follow-up like "what about under $4?".

Question: {question}"""


class CatalogFilterer:
    """Asks Claude for a CatalogFilter. llm: a LangChain chat model; it's given the schema with
    with_structured_output (JSON schema mode)."""

    def __init__(self, llm, model: str):
        self.model = model
        self.structured = llm.with_structured_output(CatalogFilter, method="json_schema", include_raw=True)

    async def analyze(self, question: str, categories: list[str]) -> tuple[CatalogFilter | None, dict | None]:
        """The filter (None for no filter) and the call's token usage. Any failure means no filter: the normal
        search still answers."""
        if not categories or not looks_like_catalog_question(question):
            return None, None
        try:
            result = await self.structured.ainvoke(PROMPT.format(categories=", ".join(categories), question=question))
        except Exception:
            log.warning("The catalog filter call failed; searching without a filter", exc_info=True)
            return None, None
        usage = getattr(result.get("raw"), "usage_metadata", None)
        parsed = result.get("parsed")
        if not isinstance(parsed, CatalogFilter):
            return None, usage
        return parsed.cleaned(categories), usage
