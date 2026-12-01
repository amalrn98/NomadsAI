"""Fetch destination reference material from Wikipedia's public API."""

from typing import Any

import httpx

API = "https://en.wikipedia.org/w/api.php"


def fetch_top_attractions(city: str, max_items: int = 8) -> list[dict[str, str]]:
    """Return brief encyclopedia extracts for likely attractions in a city."""
    query = f"{city} landmarks OR attractions OR points of interest"
    params: dict[str, Any] = {
        "action": "query",
        "format": "json",
        "prop": "extracts",
        "exintro": 1,
        "explaintext": 1,
        "generator": "search",
        "gsrsearch": query,
        "gsrlimit": max_items,
    }
    response = httpx.get(API, params=params, timeout=15.0)
    response.raise_for_status()
    data = response.json()
    pages = data.get("query", {}).get("pages", {})

    items: list[dict[str, str]] = []
    for page in pages.values():
        title = page.get("title")
        extract = (page.get("extract") or "").strip()
        if title and extract:
            items.append({"title": title, "extract": extract})

    return items[:max_items]
