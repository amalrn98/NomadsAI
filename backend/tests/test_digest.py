import asyncio
import json

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from app.auth import get_current_user
from app.main import app
from app.routers import digest as digest_router

USER = {"id": "d8a2c13b-5e77-4f01-8c29-8e71f55b7a44", "email": "traveler@example.com", "email_confirmed_at": "2026-11-23T10:00:00Z"}


def _sign_in(user=USER):
    app.dependency_overrides[get_current_user] = lambda: user


def _sign_out():
    app.dependency_overrides.clear()


def test_digest_uses_live_news_and_excludes_sample_fixtures(monkeypatch):
    captured, sent = {}, {}

    async def fake_get_signals(**kwargs):
        captured.update(kwargs)
        return [
            {"data_status": "sample", "title": "Stale sample flight", "source_url": None},
            {"data_status": "live_search_result", "title": "Regional travel update",
             "source_name": "Example News", "snippet": "A source-linked update.",
             "source_url": "https://example.com/travel"},
        ]

    monkeypatch.setattr(digest_router, "get_signals", fake_get_signals)
    monkeypatch.setattr(digest_router, "send_email", lambda **kwargs: sent.update(kwargs))
    _sign_in()
    try:
        response = TestClient(app).post(
            "/api/digest/send", json={"region": "Europe"},
            headers={"Idempotency-Key": "digest-test-0001"},
        )
    finally:
        _sign_out()
    assert response.status_code == 200, response.text
    assert response.json() == {"sent": True, "included_items": 1}
    assert captured["destination"] == "Europe"
    assert captured["online_mode"] is True
    assert "Regional travel update" in sent["body"]
    assert "Stale sample flight" not in sent["body"]
    assert "https://example.com/travel" in sent["body"]
    assert sent["to"] == "traveler@example.com"


def test_digest_requires_sign_in():
    response = TestClient(app).post("/api/digest/send", json={"region": "Europe"})
    assert response.status_code == 401


def test_digest_ignores_client_supplied_recipient(monkeypatch):
    sent = {}
    async def fake_get_signals(**kwargs):
        return []
    monkeypatch.setattr(digest_router, "get_signals", fake_get_signals)
    monkeypatch.setattr(digest_router, "send_email", lambda **kwargs: sent.update(kwargs))
    _sign_in()
    try:
        response = TestClient(app).post(
            "/api/digest/send", json={"email": "victim@example.org", "region": "Asia"},
            headers={"Idempotency-Key": "digest-test-0002"},
        )
    finally:
        _sign_out()
    assert response.status_code == 200, response.text
    assert sent["to"] == "traveler@example.com"


def test_digest_rejects_unverified_account_email():
    _sign_in({"id": USER["id"], "email": None})
    try:
        response = TestClient(app).post(
            "/api/digest/send", json={}, headers={"Idempotency-Key": "digest-test-0003"}
        )
    finally:
        _sign_out()
    assert response.status_code == 400


def test_digest_account_quota_is_shared_and_limited(monkeypatch):
    class FakeRedisClient:
        def __init__(self):
            self.count, self.expirations, self.closed = 0, [], False
        async def eval(self, script, numkeys, key, seconds):
            self.count += 1
            if self.count == 1:
                self.expirations.append((key, seconds))
            return self.count
        async def aclose(self):
            self.closed = True
    fake = FakeRedisClient()
    class FakeRedis:
        @classmethod
        def from_url(cls, uri, decode_responses=True):
            assert uri == "redis://test"
            return fake
    monkeypatch.setenv("RATE_LIMIT_STORAGE_URI", "redis://test")
    monkeypatch.setattr(digest_router, "Redis", FakeRedis)
    async def run():
        for _ in range(3):
            await digest_router._enforce_account_quota(USER["id"])
        with pytest.raises(HTTPException) as exc:
            await digest_router._enforce_account_quota(USER["id"])
        return exc.value.status_code
    assert asyncio.run(run()) == 429
    assert fake.expirations == [(f"nomadsai:digest:user:{USER['id']}:hour", 3600)]
    assert fake.closed is True


def test_digest_account_quota_fails_closed_in_production_without_redis(monkeypatch):
    monkeypatch.setenv("RENDER", "true")
    monkeypatch.delenv("RATE_LIMIT_STORAGE_URI", raising=False)
    monkeypatch.delenv("REDIS_URL", raising=False)
    async def run():
        with pytest.raises(HTTPException) as exc:
            await digest_router._enforce_account_quota(USER["id"])
        return exc.value.status_code
    assert asyncio.run(run()) == 503


def test_digest_failure_logs_do_not_expose_provider_details(monkeypatch, caplog):
    async def fake_get_signals(**kwargs):
        return [{"data_status": "live_search_result", "title": "Travel update",
                 "snippet": "A travel update.", "source_url": "https://example.com/travel"}]
    def fail_send(**kwargs):
        raise RuntimeError("SMTP_PASS=private-provider-secret")
    monkeypatch.setattr(digest_router, "get_signals", fake_get_signals)
    monkeypatch.setattr(digest_router, "send_email", fail_send)
    _sign_in()
    try:
        response = TestClient(app, client=("203.0.113.77", 1234)).post(
            "/api/digest/send", json={}, headers={"Idempotency-Key": "digest-test-0004"}
        )
    finally:
        _sign_out()
    assert response.status_code == 502
    assert "private-provider-secret" not in caplog.text
    assert "SMTP_PASS" not in caplog.text
    assert "RuntimeError" in caplog.text


def test_digest_requires_idempotency_key():
    _sign_in()
    try:
        response = TestClient(app, client=("203.0.113.88", 1234)).post("/api/digest/send", json={})
    finally:
        _sign_out()
    assert response.status_code == 400
    assert "Idempotency-Key" in response.text


class FakeIdempotencyRedis:
    def __init__(self):
        self.values = {}
        self.closed = False
    async def set(self, key, value, nx=False, ex=None):
        if nx and key in self.values:
            return None
        self.values[key] = value
        return True
    async def get(self, key):
        return self.values.get(key)
    async def eval(self, script, numkeys, key, *args):
        current = self.values.get(key)
        if "record.state = 'sending'" in script:
            if not current:
                return 0
            record = json.loads(current)
            token, ttl = args
            if record["token"] != token or record["state"] != "processing":
                return 0
            record["state"] = "sending"
            self.values[key] = json.dumps(record)
            return 1
        if "local completed" in script:
            if not current:
                return 0
            record = json.loads(current)
            token, result, ttl = args
            if record["token"] != token or record["state"] != "sending":
                return 0
            self.values[key] = json.dumps({
                "state": "done", "fingerprint": record["fingerprint"],
                "result": json.loads(result),
            })
            return 1
        if "return redis.call('DEL'" in script:
            if not current:
                return 0
            record = json.loads(current)
            token = args[0]
            if record["token"] != token or record["state"] != "processing":
                return 0
            del self.values[key]
            return 1
        return 0
    async def aclose(self):
        self.closed = True


def _fake_idempotency_redis(monkeypatch):
    fake = FakeIdempotencyRedis()
    class FakeRedis:
        @classmethod
        def from_url(cls, uri, decode_responses=True):
            return fake
    monkeypatch.setenv("RATE_LIMIT_STORAGE_URI", "redis://idempotency-test")
    monkeypatch.setattr(digest_router, "Redis", FakeRedis)
    return fake


def test_idempotency_key_caches_success_and_is_account_scoped(monkeypatch):
    fake = _fake_idempotency_redis(monkeypatch)
    async def run():
        client, key, cached, token = await digest_router._claim_idempotency_key(
            USER["id"], "digest-request-123", "region-europe"
        )
        assert cached is None
        assert token
        assert await client.eval(digest_router._MARK_SENDING_SCRIPT, 1, key, token, 86400) == 1
        assert await client.eval(
            digest_router._COMPLETE_SCRIPT, 1, key, token,
            '{"sent":true,"included_items":2}', 86400,
        ) == 1
        await client.aclose()
        cached_client, cached_key, cached_result, cached_token = await digest_router._claim_idempotency_key(
            USER["id"], "digest-request-123", "region-europe"
        )
        await cached_client.aclose()
        return key, cached_key, cached_result, cached_token
    key, cached_key, result, token = asyncio.run(run())
    assert key == cached_key
    assert result == {"sent": True, "included_items": 2}
    assert token is None
    assert fake.closed


def test_same_idempotency_key_with_changed_payload_is_rejected(monkeypatch):
    _fake_idempotency_redis(monkeypatch)
    async def run():
        client, _, _, _ = await digest_router._claim_idempotency_key(
            USER["id"], "digest-request-456", "region-europe"
        )
        await client.aclose()
        with pytest.raises(HTTPException) as exc:
            await digest_router._claim_idempotency_key(
                USER["id"], "digest-request-456", "region-asia"
            )
        return exc.value.status_code
    assert asyncio.run(run()) == 422


def test_processing_reservation_is_short_lived_and_sending_is_retained(monkeypatch):
    fake = _fake_idempotency_redis(monkeypatch)
    async def run():
        client, key, _, token = await digest_router._claim_idempotency_key(
            USER["id"], "digest-request-789", "region-europe"
        )
        await client.aclose()
        record = json.loads(fake.values[key])
        return record, token
    record, token = asyncio.run(run())
    assert record["state"] == "processing"
    assert token
    assert digest_router.IDEMPOTENCY_PROCESSING_TTL_SECONDS == 600
    assert digest_router.IDEMPOTENCY_TTL_SECONDS == 86400


def test_concurrent_processing_duplicate_is_rejected(monkeypatch):
    _fake_idempotency_redis(monkeypatch)
    async def run():
        client, _, _, _ = await digest_router._claim_idempotency_key(
            USER["id"], "digest-request-999", "region-asia"
        )
        await client.aclose()
        with pytest.raises(HTTPException) as exc:
            await digest_router._claim_idempotency_key(
                USER["id"], "digest-request-999", "region-asia"
            )
        return exc.value.status_code
    assert asyncio.run(run()) == 409


def test_digest_rejects_honeypot():
    _sign_in()
    try:
        response = TestClient(app, client=("203.0.113.200", 1234)).post(
            "/api/digest/send",
            json={"region": "Europe", "website": "https://spam.example"},
            headers={"Idempotency-Key": "honey-pot"},
        )
    finally:
        _sign_out()
    assert response.status_code == 400
    assert "could not be accepted" in response.text


def test_digest_global_daily_quota_is_shared_and_bounded(monkeypatch):
    class FakeRedisClient:
        def __init__(self):
            self.count = 0
            self.keys = []
        async def eval(self, script, numkeys, key, seconds):
            self.keys.append((key, seconds))
            self.count += 1
            return self.count
        async def aclose(self):
            pass
    fake = FakeRedisClient()
    class FakeRedis:
        @classmethod
        def from_url(cls, uri, decode_responses=True):
            return fake
    monkeypatch.setenv("RATE_LIMIT_STORAGE_URI", "redis://global-quota-test")
    monkeypatch.setenv("DIGEST_GLOBAL_DAILY_LIMIT", "50")
    monkeypatch.setattr(digest_router, "Redis", FakeRedis)
    async def run():
        for _ in range(50):
            await digest_router._enforce_global_daily_quota()
        with pytest.raises(HTTPException) as exc:
            await digest_router._enforce_global_daily_quota()
        return exc.value.status_code
    assert asyncio.run(run()) == 429
    assert fake.count == 51
    assert all(key.startswith("nomadsai:digest:global:") for key, _ in fake.keys)
    assert all(ttl == 172800 for _, ttl in fake.keys)

