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



def test_known_destination_typo_is_normalised():
    from app.services.ai_itinerary import _normalise_destination

    assert _normalise_destination("Kaula Lumpur") == "Kuala Lumpur"


def test_unrelated_search_results_are_rejected():
    from app.services.ai_itinerary import _is_destination_relevant

    assert not _is_destination_relevant(
        {"title": "Kaula Lūʻau at Ko Olina", "href": "https://luaukaula.com/"},
        "Kuala Lumpur",
    )
    assert _is_destination_relevant(
        {"title": "Kuala Lumpur visitor information", "href": "https://example.com/kuala-lumpur"},
        "Kuala Lumpur",
    )
