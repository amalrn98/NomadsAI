import asyncio
import pytest

from app.services.ai_itinerary import _validate_itinerary


def _valid_payload():
    return {
        "summary": "A practical one-day plan.",
        "cultural_insights": "Respect local customs.",
        "local_recommendations": "Use public transport where practical.",
        "travel_tips": "Carry water.",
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


def test_missing_estimated_budget_uses_explicit_unavailable_notice():
    result = _validate_itinerary(_valid_payload(), "Kochi", 1, "Delhi", "medium")

    assert result["estimated_budget"] == (
        "Estimate unavailable. Verify current prices independently before booking."
    )


def test_estimated_budget_is_preserved_when_model_returns_it():
    payload = _valid_payload()
    payload["estimated_budget"] = "INR 8,000 to 12,000, estimate only"

    result = _validate_itinerary(payload, "Kochi", 1, "Delhi", "medium")

    assert result["estimated_budget"] == "INR 8,000 to 12,000, estimate only"


def test_other_required_itinerary_fields_remain_strict():
    payload = _valid_payload()
    payload.pop("summary")

    with pytest.raises(ValueError, match="summary"):
        _validate_itinerary(payload, "Kochi", 1, "Delhi", "medium")

def test_destination_spelling_is_resolved_by_gemini(monkeypatch):
    import json
    from app.services import ai_itinerary

    async def fake_generate_completion(messages, **kwargs):
        assert "Kaula Lumpur" in messages[-1]["content"]
        return json.dumps({"status": "resolved", "destination": "Kuala Lumpur, Malaysia"})

    monkeypatch.setattr(ai_itinerary, "generate_completion", fake_generate_completion)
    assert asyncio.run(ai_itinerary._resolve_destination_with_gemini("Kaula Lumpur")) == "Kuala Lumpur, Malaysia"


def test_ambiguous_destination_requests_clarification(monkeypatch):
    import json
    from app.services import ai_itinerary

    async def fake_generate_completion(messages, **kwargs):
        return json.dumps({"status": "ambiguous", "question": "Which Springfield do you mean?"})

    monkeypatch.setattr(ai_itinerary, "generate_completion", fake_generate_completion)
    with pytest.raises(ai_itinerary.DestinationClarificationError, match="Which Springfield"):
        asyncio.run(ai_itinerary._resolve_destination_with_gemini("Springfield"))


def test_irrelevant_search_result_is_not_asserted_as_verified():
    from app.services.ai_itinerary import _normalise_search_sources

    sources = _normalise_search_sources(
        [{"title": "Kaula Lūʻau at Ko Olina", "href": "https://luaukaula.com/"}],
        "2026-12-01T00:00:00Z",
    )
    assert len(sources) == 1
    assert sources[0]["verified"] is False

def test_missing_top_level_sections_are_derived_from_day_content():
    payload = _valid_payload()
    payload.pop("cultural_insights")
    payload.pop("local_recommendations")
    payload.pop("travel_tips")

    result = _validate_itinerary(payload, "Kochi", 1, "Delhi", "medium")

    assert result["cultural_insights"] == "Observe local etiquette."
    assert result["local_recommendations"] == "Visit early."
    assert result["travel_tips"] == "Check transit times."


def test_explicit_top_level_sections_are_preserved():
    payload = _valid_payload()
    payload["cultural_insights"] = "Respect local customs across the city."

    result = _validate_itinerary(payload, "Kochi", 1, "Delhi", "medium")

    assert result["cultural_insights"] == "Respect local customs across the city."
