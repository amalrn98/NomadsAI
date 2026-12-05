"""Source-linked travel news.

NomadsAI does not serve pre-filled travel catalogues. This endpoint returns only
live search results, labelled as unverified, and only when online_mode is set
(so an anonymous GET never triggers an outbound search by default).
"""

from datetime import datetime, timedelta, timezone
import logging
from typing import List, Optional
import asyncio

from fastapi import APIRouter, Query, Request, Response

from ..rate_limit import limiter
from ..services.web_search import search_news

router = APIRouter()
logger = logging.getLogger(__name__)
LIVE_NOTICE = "Search result only. Open the source and verify details before relying on them."
MAX_NEWS_AGE = timedelta(days=30)


def _sort_key(item: dict) -> float:
    date_str = item.get("date")
    if isinstance(date_str, str):
        try:
            return datetime.fromisoformat(date_str.replace("Z", "+00:00")).timestamp()
        except (TypeError, ValueError, OverflowError):
            pass
    return 0.0


@router.get("/")
@limiter.limit("30/minute")
async def get_signals(
    request: Request,
    response: Response,
    destination: Optional[str] = Query(None, max_length=160),
    region: Optional[str] = Query(None, max_length=80),
    limit: int = Query(50, ge=1, le=200),
    online_mode: bool = False,
):
    """Return recent, source-linked travel news for a destination or region."""
    place = (destination or region or "").strip()
    if not online_mode or not place:
        return []

    query = f"{place} travel events festival {datetime.now(timezone.utc).year}"
    retrieved_at = datetime.now(timezone.utc).isoformat()
    try:
        news_items = await asyncio.wait_for(
            asyncio.to_thread(search_news, query, max_results=min(limit, 10)),
            timeout=12,
        )
    except Exception as exc:
        logger.warning("Online travel-news search failed: %s", type(exc).__name__)
        return []

    # News dates are publication dates, so keep recent articles rather than future ones.
    oldest = datetime.now(timezone.utc).date() - MAX_NEWS_AGE
    results: List[dict] = []
    for news_item in news_items:
        url = news_item.get("href")
        if not isinstance(url, str) or not url.startswith("https://"):
            continue
        date_str = news_item.get("date")
        if isinstance(date_str, str) and date_str:
            try:
                if datetime.fromisoformat(date_str.replace("Z", "+00:00")).date() < oldest:
                    continue
            except (TypeError, ValueError):
                pass
        results.append({
            "type": "news",
            **news_item,
            "data_status": "live_search_result",
            "source_name": news_item.get("source") or "DuckDuckGo News",
            "source_url": url,
            "retrieved_at": retrieved_at,
            "is_live": True,
            "verified": False,
            "data_notice": LIVE_NOTICE,
        })

    results.sort(key=_sort_key, reverse=True)
    return results[:limit]
