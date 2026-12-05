"""DuckDuckGo search helpers. Results are unverified references, never facts."""

from __future__ import annotations

import asyncio
from typing import Dict, List

from duckduckgo_search import DDGS


def search_text(query: str, max_results: int = 5) -> List[Dict]:
    items: List[Dict] = []
    with DDGS() as ddg:
        for r in ddg.text(query, max_results=max_results, safesearch="moderate"):  # type: ignore
            items.append({
                "title": r.get("title"),
                "href": r.get("href"),
                "snippet": r.get("body") or r.get("snippet") or "",
            })
    return items


def search_news(query: str, max_results: int = 5) -> List[Dict]:
    items: List[Dict] = []
    with DDGS() as ddg:
        for r in ddg.news(query, max_results=max_results, safesearch="moderate"):  # type: ignore
            items.append({
                "title": r.get("title"),
                "href": r.get("url") or r.get("link"),
                "source": r.get("source"),
                "snippet": r.get("body") or r.get("excerpt") or "",
                "date": r.get("date") or r.get("published"),
            })
    return items


async def search_web(query: str, max_results: int = 5, search_type: str = "text") -> List[Dict]:
    """Run the blocking DuckDuckGo client in a worker thread."""
    search = search_news if search_type == "news" else search_text
    return await asyncio.to_thread(search, query, max_results)
