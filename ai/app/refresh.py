"""Keeps the index current without a manual rebuild: the catalog is re-read from the website, and edited guides in
ai/knowledge are re-indexed. Only what changed is replaced."""

import asyncio
import logging
from pathlib import Path

from .knowledge import fetch_catalog, guides_signature, load_guides
from .store import replace_catalog, replace_guides

log = logging.getLogger("assistant")


def refresh_catalog(store, catalog_url: str) -> None:
    """Brings the catalog in the index up to date with the website (prices, new or removed products).
    Keeps the current one if the server can't be reached."""
    documents = fetch_catalog(catalog_url)
    if documents is not None and replace_catalog(store, documents):
        log.info("Catalog updated in the index (%d products).", len(documents))


def refresh_guides(store, knowledge_dir: Path) -> None:
    """Re-indexes the guides if any changed (only the guide passages are replaced)."""
    documents = load_guides(knowledge_dir)
    if replace_guides(store, documents):
        log.info("Guides updated in the index (%d passages).", len(documents))


async def keep_catalog_fresh(store, catalog_url: str, minutes: float) -> None:
    while True:
        await asyncio.sleep(minutes * 60)
        try:
            await asyncio.to_thread(refresh_catalog, store, catalog_url)
        except Exception:  # keep refreshing even if one attempt fails
            log.exception("Catalog refresh failed")


async def keep_guides_fresh(store, knowledge_dir: Path, seconds: float) -> None:
    """Watches ai/knowledge, so an edited guide is used within seconds without running app.ingest."""
    last = guides_signature(knowledge_dir)
    while True:
        await asyncio.sleep(seconds)
        try:
            current = guides_signature(knowledge_dir)
            if current != last:
                await asyncio.to_thread(refresh_guides, store, knowledge_dir)
                last = current
        except Exception:
            log.exception("Guide refresh failed")
