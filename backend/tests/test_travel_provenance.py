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


def _status_for(published_at):
    return _normalise_search_sources(
        [{"title": "Reference", "href": "https://example.org", "date": published_at}],
        "2026-12-01T00:00:00+00:00",
    )[0]["freshness_status"]


def test_recent_publication_is_labelled_recent_but_not_verified():
    assert _status_for("2026-10-15T00:00:00Z") == "recent_unverified"


def test_publication_older_than_a_year_is_labelled_stale():
    assert _status_for("2025-06-01T00:00:00+00:00") == "stale"


def test_unparseable_or_future_publication_date_stays_unverified():
    assert _status_for("last Tuesday") == "unverified"
    assert _status_for("2027-01-01T00:00:00Z") == "unverified"


def test_every_freshness_label_keeps_verified_false():
    for published in ("2026-10-15", "2020-01-01", None, "garbage"):
        source = _normalise_search_sources(
            [{"title": "Reference", "href": "https://example.org", "date": published}],
            "2026-12-01T00:00:00+00:00",
        )[0]
        assert source["verified"] is False
