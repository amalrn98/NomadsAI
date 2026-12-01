from app.services import wiki


class FakeResponse:
    def raise_for_status(self):
        return None

    def json(self):
        return {
            "query": {
                "pages": {
                    "1": {"title": "Example Landmark", "extract": "  A notable place.  "},
                    "2": {"title": "Empty Extract", "extract": "  "},
                    "3": {"extract": "Missing title"},
                }
            }
        }


def test_fetch_top_attractions_returns_only_valid_extracts(monkeypatch):
    calls = []
    response = FakeResponse()

    def fake_get(url, *, params, timeout):
        calls.append((url, params, timeout))
        return response

    monkeypatch.setattr(wiki.httpx, "get", fake_get)

    result = wiki.fetch_top_attractions("Example City", max_items=3)

    assert result == [{"title": "Example Landmark", "extract": "A notable place."}]
    assert calls[0][0] == wiki.API
    assert calls[0][1]["gsrsearch"].startswith("Example City ")
    assert calls[0][2] == 15.0
