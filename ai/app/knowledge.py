"""Turns the assistant's sources into LangChain Documents:
- the Markdown guides in ai/knowledge, split into chunks by heading
- the live product catalog, one Document per product, from the Spring Boot API
"""

import logging
import re
from pathlib import Path

import httpx
from langchain_core.documents import Document
from langchain_text_splitters import MarkdownHeaderTextSplitter, RecursiveCharacterTextSplitter

log = logging.getLogger(__name__)

_HEADERS = [("#", "title"), ("##", "section")]
_header_splitter = MarkdownHeaderTextSplitter(headers_to_split_on=_HEADERS, strip_headers=False)
# Sections longer than this are split again, with some overlap so sentences aren't cut off from context.
_size_splitter = RecursiveCharacterTextSplitter(chunk_size=900, chunk_overlap=120)


def load_guides(knowledge_dir: Path) -> list[Document]:
    """Splits every guide by its headings, then by size. Each chunk remembers its file, title and section."""
    chunks: list[Document] = []
    for path in sorted(knowledge_dir.glob("*.md")):
        # HTML comments (like the "starter content" note) are for editors, not the assistant.
        text = re.sub(r"<!--.*?-->", "", path.read_text(encoding="utf-8"), flags=re.S)
        sections = _header_splitter.split_text(text)
        title = next(
            (s.metadata["title"] for s in sections if "title" in s.metadata), path.stem.replace("-", " ").title()
        )
        for doc in _size_splitter.split_documents(sections):
            doc.metadata = {
                "source": f"guide:{path.name}",
                "title": title,
                "section": doc.metadata.get("section", ""),
            }
            chunks.append(doc)
    return chunks


def guides_signature(knowledge_dir: Path) -> tuple:
    """Names, sizes and modification times of the guides: changes when one is added, edited or removed.
    Cheap enough to check every few seconds."""
    return tuple((p.name, p.stat().st_size, p.stat().st_mtime_ns) for p in sorted(knowledge_dir.glob("*.md")))


def product_to_document(product: dict) -> Document:
    """One catalog product as text the retriever can match ('oak hardwood under $8') and Claude can quote."""
    unit = product.get("pricingUnit") or "sq ft"
    lines = [
        f"Product: {product['name']}",
        f"Category: {product['category']}",
        f"Material price: ${float(product['unitPrice']):.2f} per {unit} (before installation)",
    ]
    if product.get("coveragePerBox"):
        lines.append(f"Coverage: {float(product['coveragePerBox']):g} sq ft per box")
    price = float(product["unitPrice"])
    metadata = {
        "source": f"catalog:{product['productId']}",
        "title": product["name"],
        "section": "Catalog",
        # For catalog filters (app/catalog_search.py): ChromaDB compares these, so "under $5" is exact.
        "kind": "catalog",
        "category": product["category"],
        "unit_price": price,
        "pricing_unit": unit,
    }
    per_sqft = price_per_sqft(price, unit, product.get("coveragePerBox"))
    if per_sqft is not None:  # ChromaDB metadata can't hold None, so the key is left out
        metadata["price_per_sqft"] = per_sqft
    return Document(page_content="\n".join(lines), metadata=metadata)


def price_per_sqft(price: float, unit: str, coverage_per_box) -> float | None:
    """The material price per square foot: as is for sq ft products, the box price over its coverage for boxes,
    and None for products sold per piece or roll (no fair comparison)."""
    if unit == "sq ft":
        return round(price, 2)
    if unit == "box" and coverage_per_box and float(coverage_per_box) > 0:
        return round(price / float(coverage_per_box), 2)
    return None


def fetch_catalog(catalog_url: str) -> list[Document] | None:
    """The current catalog from GET /api/products, or None (and logs why) if the server can't be reached
    or answers with something unexpected. An empty list means the catalog really is empty."""
    try:
        response = httpx.get(catalog_url, timeout=10)
        response.raise_for_status()
    except httpx.HTTPError as err:
        log.warning("Could not load the catalog from %s (%s).", catalog_url, err)
        return None
    try:
        return [product_to_document(p) for p in response.json()]
    except (KeyError, TypeError, ValueError) as err:
        log.warning("The catalog from %s isn't in the expected format (%r).", catalog_url, err)
        return None


def load_catalog(catalog_url: str) -> list[Document]:
    """The current catalog, or [] if it can't be loaded (the index is then built from the guides only)."""
    return fetch_catalog(catalog_url) or []
