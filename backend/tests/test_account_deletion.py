from fastapi.testclient import TestClient
from fastapi import HTTPException
import pytest

from app.auth import get_current_user
from app.main import app
from app.routers import account as account_router

USER = {"id": "d8a2c13b-5e77-4f01-8c29-8e71f55b7a44", "email": "traveler@example.com"}


class FakeRedis:
    counts = {}
    keys = []

    @classmethod
    def from_url(cls, *args, **kwargs):
        return cls()

    async def eval(self, script, numkeys, key, ttl):
        self.keys.append(key)
        self.counts[key] = self.counts.get(key, 0) + 1
        return self.counts[key]

    async def aclose(self):
        return None


def _fake_redis(monkeypatch):
    FakeRedis.counts = {}
    FakeRedis.keys = []
    monkeypatch.setattr(account_router.Redis, "from_url", FakeRedis.from_url)
    monkeypatch.setenv("RATE_LIMIT_STORAGE_URI", "redis://test")


def _sign_in(user=USER):
    app.dependency_overrides[get_current_user] = lambda: user


def _sign_out():
    app.dependency_overrides.clear()


def test_account_deletion_requires_matching_email(monkeypatch):
    monkeypatch.setenv("SUPABASE_URL", "https://supabase.example")
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", "server-only-test-key")
    _fake_redis(monkeypatch)
    _sign_in()
    try:
        response = TestClient(app, client=("203.0.113.101", 1234)).request(
            "DELETE", "/api/account/delete",
            json={"confirm_email": "attacker@example.com", "confirmation": "DELETE MY ACCOUNT"},
        )
    finally:
        _sign_out()
    assert response.status_code == 400


def test_account_deletion_fails_closed_without_admin_secret(monkeypatch):
    monkeypatch.setenv("SUPABASE_URL", "https://supabase.example")
    monkeypatch.delenv("SUPABASE_SERVICE_ROLE_KEY", raising=False)
    _fake_redis(monkeypatch)
    _sign_in()
    try:
        response = TestClient(app, client=("203.0.113.102", 1234)).request(
            "DELETE", "/api/account/delete",
            json={"confirm_email": USER["email"], "confirmation": "DELETE MY ACCOUNT"},
        )
    finally:
        _sign_out()
    assert response.status_code == 503


def test_account_deletion_uses_authenticated_user_and_server_secret(monkeypatch):
    captured = {}

    class FakeResponse:
        status_code = 200
        is_success = True

    class FakeAsyncClient:
        def __init__(self, *args, **kwargs):
            captured["follow_redirects"] = kwargs.get("follow_redirects")

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return None

        async def delete(self, url, headers):
            captured["url"] = url
            captured["headers"] = headers
            return FakeResponse()

    monkeypatch.setenv("SUPABASE_URL", "https://supabase.example/")
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", "server-only-test-key")
    _fake_redis(monkeypatch)
    monkeypatch.setattr(account_router.httpx, "AsyncClient", FakeAsyncClient)
    _sign_in()
    try:
        response = TestClient(app, client=("203.0.113.103", 1234)).request(
            "DELETE", "/api/account/delete",
            json={"confirm_email": USER["email"], "confirmation": "DELETE MY ACCOUNT"},
        )
    finally:
        _sign_out()
    assert response.status_code == 200, response.text
    assert response.json() == {"deleted": True}
    assert captured["url"] == f"https://supabase.example/auth/v1/admin/users/{USER['id']}"
    assert captured["headers"]["apikey"] == "server-only-test-key"
    assert captured["headers"]["Authorization"] == "Bearer server-only-test-key"
    assert captured["follow_redirects"] is False


def test_deletion_quota_is_per_authenticated_account_not_shared_ip(monkeypatch):
    _fake_redis(monkeypatch)
    first = USER["id"]
    second = "c6e9f3a4-0e2f-4e91-9d21-7f50c0f7c8a2"

    import asyncio
    asyncio.run(account_router._enforce_account_deletion_quota(first))
    asyncio.run(account_router._enforce_account_deletion_quota(second))
    assert len(set(FakeRedis.keys)) == 2

    with pytest.raises(HTTPException) as limited:
        asyncio.run(account_router._enforce_account_deletion_quota(first))
    assert limited.value.status_code == 429


def test_supabase_admin_url_rejects_untrusted_origin_and_non_uuid(monkeypatch):
    with pytest.raises(HTTPException):
        account_router._validated_supabase_admin_url("http://attacker.example", USER["id"])
    with pytest.raises(HTTPException):
        account_router._validated_supabase_admin_url("https://supabase.example", "https://attacker.example/path")
