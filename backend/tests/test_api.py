from fastapi.testclient import TestClient

from app.main import app
from app.routers import plan as plan_router


def test_health():
    client = TestClient(app)
    response = client.get("/healthz")
    assert response.status_code == 200
    assert response.json()["status"] == "ok"


def test_itinerary_plan_contract(monkeypatch):
    async def fake_generate_dynamic_itinerary(**kwargs):
        assert kwargs["destination"] == "Barcelona, Spain"
        assert kwargs["days"] == 2
        return {
            "summary": "A two-day Barcelona itinerary",
            "itinerary": [
                {"day": 1, "theme": "Architecture", "activities": [{"title": "Sagrada Familia"}]},
                {"day": 2, "theme": "Old Town", "activities": [{"title": "Gothic Quarter"}]},
            ],
            "highlights": ["Sagrada Familia", "Gothic Quarter", "Park Guell"],
            "estimated_budget": "Medium",
            "cultural_insights": "Catalan culture and local customs.",
            "local_recommendations": "Explore neighborhood markets.",
            "travel_tips": "Use public transport.",
            "ai_provider": "gemini",
            "sources": [{"title": "Visitor information", "url": "https://example.com", "snippet": "Reference"}],
            "retrieved_at": "2026-11-24T10:00:00+00:00",
            "data_status": "ai_generated_with_unverified_search_context",
            "verified": False,
            "data_notice": "Verify details before travel.",
        }

    monkeypatch.setattr(plan_router, "generate_dynamic_itinerary", fake_generate_dynamic_itinerary)
    client = TestClient(app)
    payload = {
        "from_city": "Kochi, India",
        "destination": "Barcelona, Spain",
        "departure_date": "2026-12-01",
        "return_date": "2026-12-02",
        "travelers": 2,
        "budget": "medium",
        "interests": ["culture", "food"],
    }

    response = client.post("/api/plan/", json=payload)
    assert response.status_code == 200, response.text
    data = response.json()
    assert data["destination"] == payload["destination"]
    assert data["total_days"] == 2
    assert len(data["itinerary"]) == 2
    assert data["ai_provider"] == "gemini"
    assert data["verified"] is False
    assert data["data_status"] == "ai_generated_with_unverified_search_context"
    assert data["sources"][0]["url"] == "https://example.com"
    assert data["retrieved_at"] == "2026-11-24T10:00:00+00:00"


def test_signals():
    client = TestClient(app)
    response = client.get("/api/signals/?destination=Barcelona,%20Spain")
    assert response.status_code == 200, response.text
    assert isinstance(response.json(), list)




def test_legacy_itinerary_routes_are_removed():
    client = TestClient(app)
    assert client.post("/api/itineraries/plan", json={}).status_code == 404
    assert client.get("/api/itineraries/surprise").status_code == 404
    assert client.get("/api/itineraries/destinations").status_code == 404


def test_ambiguous_destination_returns_clarification_to_client(monkeypatch):
    from app.services.ai_itinerary import DestinationClarificationError

    async def fake_generate_dynamic_itinerary(**kwargs):
        raise DestinationClarificationError("Which Springfield do you mean?")

    monkeypatch.setattr(plan_router, "generate_dynamic_itinerary", fake_generate_dynamic_itinerary)
    client = TestClient(app)
    payload = {
        "from_city": "Kochi, India",
        "destination": "Springfield",
        "departure_date": "2026-12-01",
        "return_date": "2026-12-02",
        "travelers": 1,
        "budget": "medium",
        "interests": ["culture"],
    }

    response = client.post("/api/plan/", json=payload)
    assert response.status_code == 422
    assert response.json()["detail"] == "Which Springfield do you mean?"
