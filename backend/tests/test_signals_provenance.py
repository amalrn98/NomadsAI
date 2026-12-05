from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient

from app.main import app
from app.rate_limit import limiter
from app.routers import signals as signals_router


def setup_function():
    limiter.reset()


def _news(**overrides):
    item = {
        "title": "Example travel event",
        "href": "https://example.com/event",
        "source": "Example News",
        "snippet": "An event announcement.",
        "date": datetime.now(timezone.utc).isoformat(),
    }
    item.update(overrides)
    return item


def test_no_static_catalogue_is_served_without_online_search():
    response = TestClient(app).get("/api/signals/?destination=Example%20City")
    assert response.status_code == 200
    assert response.json() == []


def test_online_news_includes_source_and_retrieval_provenance(monkeypatch):
    monkeypatch.setattr(signals_router, "search_news", lambda query, max_results: [_news()])

    response = TestClient(app).get("/api/signals/?destination=Example%20City&online_mode=true")
    assert response.status_code == 200
    item = response.json()[0]
    assert item["data_status"] == "live_search_result"
    assert item["is_live"] is True
    assert item["verified"] is False
    assert item["source_url"] == "https://example.com/event"
    assert item["source_name"] == "Example News"
    assert item["retrieved_at"]
    assert "verify details" in item["data_notice"].lower()


def test_recent_news_is_kept_and_stale_or_insecure_news_is_dropped(monkeypatch):
    old = (datetime.now(timezone.utc) - timedelta(days=90)).isoformat()
    yesterday = (datetime.now(timezone.utc) - timedelta(days=1)).isoformat()
    monkeypatch.setattr(signals_router, "search_news", lambda query, max_results: [
        _news(title="Yesterday", date=yesterday),
        _news(title="Old", date=old),
        _news(title="Insecure", href="http://example.com/x"),
    ])

    response = TestClient(app).get("/api/signals/?destination=Example%20City&online_mode=true")
    assert [item["title"] for item in response.json()] == ["Yesterday"]


def test_online_news_search_failure_returns_empty_list(monkeypatch):
    def fail_search(query, max_results):
        raise RuntimeError("search provider unavailable")

    monkeypatch.setattr(signals_router, "search_news", fail_search)
    response = TestClient(app).get("/api/signals/?destination=Example%20City&online_mode=true")
    assert response.status_code == 200
    assert response.json() == []
