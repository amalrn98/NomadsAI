import asyncio
import os
import uuid

import pytest
from fastapi import HTTPException
from redis.asyncio import Redis

from app.routers import digest as digest_router


def test_shared_redis_reservations_and_account_quota_across_clients(monkeypatch):
    redis_url = os.getenv("TEST_REDIS_URL")
    if not redis_url:
        pytest.skip("TEST_REDIS_URL is not configured")

    monkeypatch.setenv("RATE_LIMIT_STORAGE_URI", redis_url)
    monkeypatch.delenv("REDIS_URL", raising=False)
    user_id = f"redis-integration-{uuid.uuid4()}"
    redis_key = f"nomadsai:integration:reservation:{uuid.uuid4().hex}"
    quota_key = f"nomadsai:digest:user:{user_id}:hour"

    async def run():
        client_a = Redis.from_url(redis_url, decode_responses=True)
        client_b = Redis.from_url(redis_url, decode_responses=True)
        try:
            first_claim = await client_a.set(redis_key, "processing", nx=True, ex=60)
            duplicate_claim = await client_b.set(redis_key, "processing", nx=True, ex=60)
            assert first_claim is True
            assert duplicate_claim is None
            assert await client_b.get(redis_key) == "processing"

            for _ in range(3):
                await digest_router._enforce_account_quota(user_id)
            with pytest.raises(HTTPException) as quota:
                await digest_router._enforce_account_quota(user_id)
            assert quota.value.status_code == 429
        finally:
            await client_a.delete(redis_key, quota_key)
            await client_a.aclose()
            await client_b.aclose()

    asyncio.run(run())
