"""Natural-language briefs, Gemini structured output, and provider resilience."""

import asyncio
import json
from datetime import date

import httpx
import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.rate_limit import limiter
from app.routers import plan as plan_router
from app.services import ai_itinerary, llm_provider
from app.services.llm_provider import GeminiProvider

TODAY = date(2026, 12, 5)
_REAL_ASYNC_CLIENT = httpx.AsyncClient


# --- Provider payload -------------------------------------------------------

def _provider(monkeypatch) -> GeminiProvider:
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")
    monkeypatch.setenv("GEMINI_MODEL", "gemini-test")
    return GeminiProvider()


def test_json_schema_enables_structured_output(monkeypatch):
    schema = {"type": "object", "properties": {"a": {"type": "string"}}}
    payload = _provider(monkeypatch)._payload(
        [{"role": "user", "content": "hi"}],
        {"json_schema": schema, "thinking_level": "low", "max_output_tokens": 900},
    )
    config = payload["generationConfig"]
    assert config["responseMimeType"] == "application/json"
    assert config["responseJsonSchema"] == schema
    assert config["thinkingConfig"] == {"thinkingLevel": "low"}
    assert config["maxOutputTokens"] == 900


def test_plain_requests_do_not_force_json(monkeypatch):
    payload = _provider(monkeypatch)._payload([{"role": "user", "content": "hi"}], {})
    assert "generationConfig" not in payload


class _FakeClientFactory:
    """Replace httpx.AsyncClient inside the provider with a scripted transport."""

    def __init__(self, handler):
        self.handler = handler
        self.requests: list[httpx.Request] = []

    def __call__(self, *args, **kwargs):
        def record(request: httpx.Request) -> httpx.Response:
            self.requests.append(request)
            return self.handler(request, len(self.requests))

        return _REAL_ASYNC_CLIENT(transport=httpx.MockTransport(record))


def _ok(text: str) -> httpx.Response:
    return httpx.Response(200, json={
        "candidates": [{"content": {"parts": [{"text": text}]}, "finishReason": "STOP"}],
    })


def test_schema_rejection_falls_back_once_without_optional_settings(monkeypatch):
    def handler(request, count):
        body = json.loads(request.content)
        if "responseJsonSchema" in body["generationConfig"]:
            return httpx.Response(400, json={"error": {"message": "Unsupported schema"}})
        return _ok('{"ok": true}')

    factory = _FakeClientFactory(handler)
    monkeypatch.setattr(llm_provider.httpx, "AsyncClient", factory)
    provider = _provider(monkeypatch)

    result = asyncio.run(provider.generate_completion(
        [{"role": "user", "content": "hi"}],
        json_schema={"type": "object"}, thinking_level="low",
    ))

    assert result == '{"ok": true}'
    assert len(factory.requests) == 2
    retried = json.loads(factory.requests[1].content)["generationConfig"]
    assert retried["responseMimeType"] == "application/json"
    assert "thinkingConfig" not in retried


def test_thought_parts_are_not_returned_as_answer(monkeypatch):
    def handler(request, count):
        return httpx.Response(200, json={"candidates": [{"content": {"parts": [
            {"text": "internal reasoning", "thought": True},
            {"text": "Final answer"},
        ]}}]})

    monkeypatch.setattr(llm_provider.httpx, "AsyncClient", _FakeClientFactory(handler))
    result = asyncio.run(_provider(monkeypatch).generate_completion([{"role": "user", "content": "hi"}]))
    assert result == "Final answer"


def test_stream_retries_transient_error_before_first_chunk(monkeypatch):
    async def no_sleep(_):
        return None

    def handler(request, count):
        if count == 1:
            return httpx.Response(503, text="overloaded")
        event = {"candidates": [{"content": {"parts": [{"text": "Hello"}]}}]}
        return httpx.Response(200, text=f"data: {json.dumps(event)}\n\n")

    factory = _FakeClientFactory(handler)
    monkeypatch.setattr(llm_provider.httpx, "AsyncClient", factory)
    monkeypatch.setattr(llm_provider.asyncio, "sleep", no_sleep)
    provider = _provider(monkeypatch)

    async def collect():
        return [chunk async for chunk in provider.stream_completion([{"role": "user", "content": "hi"}])]

    assert asyncio.run(collect()) == ["Hello"]
    assert len(factory.requests) == 2


# --- Brief parsing ------------------------------------------------------------

def _fake_generate(result: dict):
    async def fake(messages, **kwargs):
        assert kwargs["json_schema"] is ai_itinerary.BRIEF_SCHEMA
        assert "untrusted" in messages[0]["content"]
        return json.dumps(result)
    return fake


def test_brief_is_parsed_into_planning_fields(monkeypatch):
    monkeypatch.setattr(ai_itinerary, "generate_completion", _fake_generate({
        "status": "ready",
        "destination": "Kyoto, Japan",
        "origin": "Kochi",
        "start_date": "2027-03-10",
        "days": 5,
        "travelers": 2,
        "budget": "premium",
        "interests": ["temples", "food"],
        "notes": "Slow mornings",
    }))
    parsed = asyncio.run(ai_itinerary.parse_travel_brief("Kyoto for 5 days in March with my partner", TODAY))
    assert parsed == {
        "destination": "Kyoto, Japan",
        "origin": "Kochi",
        "start_date": date(2027, 3, 10),
        "days": 5,
        "travelers": 2,
        "budget": "premium",
        "interests": ["temples", "food"],
        "notes": "Slow mornings",
    }


def test_brief_defaults_and_ignores_past_dates(monkeypatch):
    monkeypatch.setattr(ai_itinerary, "generate_completion", _fake_generate({
        "status": "ready", "destination": "Lisbon, Portugal", "days": 3,
        "start_date": "2020-01-01", "travelers": 0, "budget": "cheap", "interests": [],
    }))
    parsed = asyncio.run(ai_itinerary.parse_travel_brief("Three days in Lisbon please", TODAY))
    assert parsed["start_date"] is None
    assert parsed["travelers"] == 1
    assert parsed["budget"] == "moderate"
    assert parsed["interests"] == ["culture", "food", "sightseeing"]
    assert parsed["origin"] is None


@pytest.mark.parametrize("result, question", [
    ({"status": "needs_clarification", "question": "Which Springfield?"}, "Which Springfield"),
    ({"status": "ready", "destination": "Rome, Italy"}, "How many days"),
    ({"status": "ready", "destination": "Rome, Italy", "days": 45}, "up to 30 days"),
])
def test_brief_asks_one_question_when_details_are_missing(monkeypatch, result, question):
    monkeypatch.setattr(ai_itinerary, "generate_completion", _fake_generate(result))
    with pytest.raises(ai_itinerary.BriefClarificationError, match=question):
        asyncio.run(ai_itinerary.parse_travel_brief("Somewhere nice for a while", TODAY))


# --- Endpoint -----------------------------------------------------------------

def _itinerary(days: int) -> dict:
    return ai_itinerary._validate_itinerary({
        "summary": "A relaxed plan.",
        "estimated_budget": "Estimate: USD 150-250 per person per day",
        "itinerary": [{
            "day": n,
            "theme": f"Day {n} theme",
            "activities": ["Morning: Walk the old town", "Evening: Dinner nearby"],
            "highlights": [f"Highlight {n}", "Shared highlight"],
            "cultural_insight": "Greet shopkeepers.",
            "local_secrets": "Go early.",
            "travel_tips": "Carry cash.",
        } for n in range(1, days + 1)],
    }, "Kyoto, Japan", days, "Kochi", "premium")


@pytest.fixture(autouse=True)
def _reset_limits():
    limiter.reset()
    yield
    limiter.reset()


def test_brief_endpoint_returns_a_plan(monkeypatch):
    async def fake_parse(brief, today):
        return {
            "destination": "Kyoto, Japan", "origin": None, "start_date": date(2027, 3, 10),
            "days": 2, "travelers": 2, "budget": "premium", "interests": ["temples"], "notes": None,
        }

    async def fake_generate(**kwargs):
        assert kwargs["resolved_destination"] == "Kyoto, Japan"
        assert kwargs["departure_date"] == "2027-03-10"
        assert kwargs["return_date"] == "2027-03-11"
        return _itinerary(2)

    monkeypatch.setattr(plan_router, "parse_travel_brief", fake_parse)
    monkeypatch.setattr(plan_router, "generate_dynamic_itinerary", fake_generate)

    response = TestClient(app).post("/api/plan/brief", json={"brief": "Kyoto for two days in March"})
    assert response.status_code == 200, response.text
    data = response.json()
    assert data["destination"] == "Kyoto, Japan"
    assert data["from_city"] == "Not specified"
    assert data["total_days"] == 2
    assert data["travelers"] == 2
    assert data["highlights"] == ["Highlight 1", "Shared highlight", "Highlight 2"]
    assert data["itinerary"][0]["travel_tips"] == "Carry cash."
    assert data["verified"] is False


def test_brief_endpoint_returns_clarification_as_422(monkeypatch):
    async def fake_parse(brief, today):
        raise ai_itinerary.BriefClarificationError("How many days will the trip last?")

    monkeypatch.setattr(plan_router, "parse_travel_brief", fake_parse)
    response = TestClient(app).post("/api/plan/brief", json={"brief": "Somewhere warm"})
    assert response.status_code == 422
    assert response.json()["detail"] == "How many days will the trip last?"


def test_brief_endpoint_rejects_unknown_fields():
    response = TestClient(app).post(
        "/api/plan/brief", json={"brief": "Kyoto for two days", "user_id": "x"}
    )
    assert response.status_code == 422


def test_api_responses_carry_security_headers():
    response = TestClient(app).get("/api/ai-status")
    assert response.headers["x-content-type-options"] == "nosniff"
    assert response.headers["x-frame-options"] == "DENY"
    assert response.headers["cache-control"] == "no-store"
