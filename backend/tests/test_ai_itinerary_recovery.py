import asyncio
import json

import pytest

from app.services import ai_itinerary


def _valid_model_payload():
    return {
        "summary": "A practical one-day plan.",
        "cultural_insights": "Respect local customs.",
        "local_recommendations": "Use public transport where practical.",
        "travel_tips": "Carry water and verify current conditions.",
        "itinerary": [{
            "day": 1,
            "theme": "Historic centre",
            "activities": ["Visit the museum"],
            "highlights": ["Historic architecture"],
            "cultural_insight": "Observe local etiquette.",
            "local_secrets": "Visit early.",
            "travel_tips": "Check transit times.",
        }],
    }


def test_missing_required_field_gets_one_repair_attempt(monkeypatch):
    calls = []

    async def fake_generate(messages, **kwargs):
        calls.append(messages)
        if len(calls) == 1:
            incomplete = _valid_model_payload()
            incomplete["itinerary"][0].pop("cultural_insight")
            return json.dumps(incomplete)
        return json.dumps(_valid_model_payload())

    monkeypatch.setattr(ai_itinerary, "generate_completion", fake_generate)

    result = asyncio.run(ai_itinerary._generate_validated_itinerary(
        [{"role": "user", "content": "Create a one-day plan."}],
        "Kochi",
        1,
        "Delhi",
        "medium",
    ))

    assert len(calls) == 2
    assert result["destination"] == "Kochi"
    assert result["itinerary"][0]["activities"] == ["Visit the museum"]


def test_invalid_repair_response_fails_closed_after_two_attempts(monkeypatch):
    calls = []

    async def fake_generate(messages, **kwargs):
        calls.append(messages)
        return "not valid JSON"

    monkeypatch.setattr(ai_itinerary, "generate_completion", fake_generate)

    with pytest.raises(ValueError):
        asyncio.run(ai_itinerary._generate_validated_itinerary(
            [{"role": "user", "content": "Create a one-day plan."}],
            "Kochi",
            1,
            "Delhi",
            "medium",
        ))

    assert len(calls) == 2
