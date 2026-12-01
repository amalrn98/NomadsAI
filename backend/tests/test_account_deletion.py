from fastapi.testclient import TestClient

from app.auth import get_current_user
from app.main import app
from app.routers import account as account_router

USER = {"id": "d8a2c13b-5e77-4f01-8c29-8e71f55b7a44", "email": "traveler@example.com"}


def _sign_in():
    app.dependency_overrides[get_current_user] = lambda: USER


def _sign_out():
    app.dependency_overrides.clear()


def test_account_deletion_requires_matching_email(monkeypatch):
    monkeypatch.setenv("SUPABASE_URL", "https://supabase.example")
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", "server-only-test-key")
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
            pass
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
    assert response.json() == {"deleted": True, "memory_rows_cascaded": True}
    assert captured["url"] == f"https://supabase.example/auth/v1/admin/users/{USER['id']}"
    assert captured["headers"]["apikey"] == "server-only-test-key"
    assert captured["headers"]["Authorization"] == "Bearer server-only-test-key"
