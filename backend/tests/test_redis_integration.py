import asyncio
import json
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


def test_digest_idempotency_rejects_concurrent_duplicate_and_replays_success(monkeypatch):
    redis_url = os.getenv("TEST_REDIS_URL")
    if not redis_url:
        pytest.skip("TEST_REDIS_URL is not configured")

    monkeypatch.setenv("RATE_LIMIT_STORAGE_URI", redis_url)
    monkeypatch.delenv("REDIS_URL", raising=False)
    user_id = f"redis-idempotency-{uuid.uuid4()}"
    supplied_key = f"test-{uuid.uuid4().hex}"
    fingerprint = "stable-request-fingerprint"
    result = {"sent": True, "included_items": 2}

    async def run():
        client = None
        replay_client = None
        redis_key = None
        try:
            client, redis_key, cached, token = await digest_router._claim_idempotency_key(
                user_id, supplied_key, fingerprint
            )
            assert cached is None
            assert token

            with pytest.raises(HTTPException) as duplicate:
                await digest_router._claim_idempotency_key(
                    user_id, supplied_key, fingerprint
                )
            assert duplicate.value.status_code == 409

            marked = await client.eval(
                digest_router._MARK_SENDING_SCRIPT,
                1,
                redis_key,
                token,
                digest_router.IDEMPOTENCY_TTL_SECONDS,
            )
            assert marked == 1

            completed = await client.eval(
                digest_router._COMPLETE_SCRIPT,
                1,
                redis_key,
                token,
                json.dumps(result, separators=(",", ":")),
                digest_router.IDEMPOTENCY_TTL_SECONDS,
            )
            assert completed == 1

            replay_client, replay_key, replayed, replay_token = (
                await digest_router._claim_idempotency_key(
                    user_id, supplied_key, fingerprint
                )
            )
            assert replay_key == redis_key
            assert replayed == result
            assert replay_token is None
        finally:
            if client and redis_key:
                await client.delete(redis_key)
            if client:
                await client.aclose()
            if replay_client:
                await replay_client.aclose()

    asyncio.run(run())
