import asyncio
import os
import uuid

import pytest
from fastapi import HTTPException
from redis.asyncio import Redis

from app.routers import digest as digest_router


def test_shared_redis_idempotency_and_quota_across_clients(monkeypatch):
    redis_url = os.getenv("TEST_REDIS_URL")
    if not redis_url:
        pytest.skip("TEST_REDIS_URL is not configured")

    monkeypatch.setenv("RATE_LIMIT_STORAGE_URI", redis_url)
    monkeypatch.delenv("REDIS_URL", raising=False)
    user_id = f"redis-integration-{uuid.uuid4()}"
    supplied_key = f"redis-test-{uuid.uuid4().hex}"
    account_ref = __import__("hashlib").sha256(user_id.encode()).hexdigest()
    key_ref = __import__("hashlib").sha256(supplied_key.encode()).hexdigest()
    quota_key = f"nomadsai:digest:user:{user_id}:hour"

    async def run():
        client_a = Redis.from_url(redis_url, decode_responses=True)
        client_b = Redis.from_url(redis_url, decode_responses=True)
        redis_key = f"nomadsai:digest:idempotency:{account_ref}:{key_ref}"
        try:
            claim_a, key_a, cached_a, token_a = await digest_router._claim_idempotency_key(
                user_id, supplied_key, "integration-payload"
            )
            assert cached_a is None
            assert key_a == redis_key
            assert token_a

            with pytest.raises(HTTPException) as duplicate:
                await digest_router._claim_idempotency_key(
                    user_id, supplied_key, "integration-payload"
                )
            assert duplicate.value.status_code == 409

            assert await client_b.eval(
                digest_router._MARK_SENDING_SCRIPT, 1, redis_key,
                token_a, digest_router.IDEMPOTENCY_TTL_SECONDS,
            ) == 1
            assert await client_b.eval(
                digest_router._COMPLETE_SCRIPT, 1, redis_key, token_a,
                '{"sent":true,"included_items":1}',
                digest_router.IDEMPOTENCY_TTL_SECONDS,
            ) == 1

            claim_c, key_c, cached_c, token_c = await digest_router._claim_idempotency_key(
                user_id, supplied_key, "integration-payload"
            )
            assert key_c == redis_key
            assert cached_c == {"sent": True, "included_items": 1}
            assert token_c is None
            await claim_c.aclose()

            for _ in range(3):
                await digest_router._enforce_account_quota(user_id)
            with pytest.raises(HTTPException) as quota:
                await digest_router._enforce_account_quota(user_id)
            assert quota.value.status_code == 429
        finally:
            await client_a.delete(redis_key, quota_key)
            await client_a.aclose()
            await client_b.aclose()
            if claim_a:
                await claim_a.aclose()

    asyncio.run(run())
