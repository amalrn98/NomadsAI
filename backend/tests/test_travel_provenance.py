from app.services.ai_itinerary import _normalise_search_sources


def test_search_references_require_https_and_keep_provenance():
    sources = _normalise_search_sources(
        [
            {"title": "Official visitor guide", "href": "https://visit.example.org/guide", "snippet": "Check visitor details."},
            {"title": "Insecure link", "href": "http://example.org/guide", "snippet": "Do not include."},
            {"title": "Credential URL", "href": "https://user:pass@example.org/guide", "snippet": "Do not include."},
            {"title": "Malformed URL", "href": "https://", "snippet": "Do not include."},
        ],
        "2026-12-01T00:00:00+00:00",
    )
    assert len(sources) == 1
    assert sources[0]["id"] == "search-1"
    assert sources[0]["source_type"] == "search_engine_reference"
    assert sources[0]["verified"] is False
    assert sources[0]["freshness_status"] == "unverified"
    assert sources[0]["retrieved_at"] == "2026-12-01T00:00:00+00:00"
    assert sources[0]["url"] == "https://visit.example.org/guide"


def test_missing_publication_date_is_not_assumed_fresh():
    sources = _normalise_search_sources(
        [{"title": "Reference", "href": "https://example.org", "snippet": "Text"}],
        "2026-12-01T00:00:00+00:00",
    )
    assert sources[0]["published_at"] is None
    assert sources[0]["freshness_status"] == "unverified"
