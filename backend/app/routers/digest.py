import hashlib
import json
import logging
import os
import re
import uuid
from datetime import datetime, timezone
from typing import Annotated, List

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field
from redis.asyncio import Redis
from redis.exceptions import RedisError
from starlette.concurrency import run_in_threadpool

from ..auth import get_current_user
from ..rate_limit import limiter
from ..runtime import is_production
from ..services.emailer import send_email
from .signals import get_signals

router = APIRouter()
logger = logging.getLogger(__name__)

IDEMPOTENCY_TTL_SECONDS = 24 * 60 * 60
IDEMPOTENCY_PROCESSING_TTL_SECONDS = 10 * 60
IDEMPOTENCY_KEY_PATTERN = re.compile(r"^[A-Za-z0-9._:-]{8,128}$")

_MARK_SENDING_SCRIPT = """
local current = redis.call('GET', KEYS[1])
if not current then return 0 end
local record = cjson.decode(current)
if record.token ~= ARGV[1] or record.state ~= 'processing' then return 0 end
record.state = 'sending'
redis.call('SET', KEYS[1], cjson.encode(record), 'EX', ARGV[2])
return 1
"""

_COMPLETE_SCRIPT = """
local current = redis.call('GET', KEYS[1])
if not current then return 0 end
local record = cjson.decode(current)
if record.token ~= ARGV[1] or record.state ~= 'sending' then return 0 end
local completed = {state='done', fingerprint=record.fingerprint, result=cjson.decode(ARGV[2])}
redis.call('SET', KEYS[1], cjson.encode(completed), 'EX', ARGV[3])
return 1
"""

_RELEASE_SCRIPT = """
local current = redis.call('GET', KEYS[1])
if not current then return 0 end
local record = cjson.decode(current)
if record.token ~= ARGV[1] or record.state ~= 'processing' then return 0 end
return redis.call('DEL', KEYS[1])
"""


async def _claim_idempotency_key(user_id: str, supplied_key: str, request_fingerprint: str):
    """Claim one account-scoped request key; expire abandoned pre-send work quickly."""
    redis_uri = (os.getenv("RATE_LIMIT_STORAGE_URI") or os.getenv("REDIS_URL") or "").strip()
    if not redis_uri:
        if is_production():
            raise HTTPException(status_code=503, detail="Digest delivery is temporarily unavailable.")
        return None, None, None, None

    account_ref = hashlib.sha256(user_id.encode("utf-8")).hexdigest()
    key_ref = hashlib.sha256(supplied_key.encode("utf-8")).hexdigest()
    redis_key = f"nomadsai:digest:idempotency:{account_ref}:{key_ref}"
    token = uuid.uuid4().hex
    record = {"state": "processing", "fingerprint": request_fingerprint, "token": token}

    try:
        client = Redis.from_url(redis_uri, decode_responses=True)
        created = await client.set(
            redis_key, json.dumps(record, separators=(",", ":")),
            nx=True, ex=IDEMPOTENCY_PROCESSING_TTL_SECONDS,
        )
        if created:
            return client, redis_key, None, token

        existing_raw = await client.get(redis_key)
        if not existing_raw:
            await client.aclose()
            raise HTTPException(status_code=409, detail="Retry this digest request.")
        try:
            existing = json.loads(existing_raw)
        except (TypeError, json.JSONDecodeError):
            await client.aclose()
            logger.error("Digest idempotency record is malformed")
            raise HTTPException(status_code=503, detail="Digest delivery is temporarily unavailable.")

        if existing.get("fingerprint") != request_fingerprint:
            await client.aclose()
            raise HTTPException(
                status_code=422,
                detail="This idempotency key is already associated with a different digest request.",
            )
        if existing.get("state") == "done" and isinstance(existing.get("result"), dict):
            return client, redis_key, existing["result"], None

        await client.aclose()
        raise HTTPException(
            status_code=409,
            detail="This digest request is already processing. Retry with the same request details.",
        )
    except HTTPException:
        raise
    except Exception as exc:
        logger.warning("Digest idempotency store unavailable: %s", type(exc).__name__)
        raise HTTPException(status_code=503, detail="Digest delivery is temporarily unavailable.") from exc


async def _enforce_account_quota(user_id: str) -> None:
    """Apply a shared per-account digest quota using the configured Redis store."""
    redis_uri = (os.getenv("RATE_LIMIT_STORAGE_URI") or os.getenv("REDIS_URL") or "").strip()
    if not redis_uri:
        if is_production():
            raise HTTPException(status_code=503, detail="Digest delivery is temporarily unavailable.")
        return

    try:
        client = Redis.from_url(redis_uri, decode_responses=True)
    except Exception as exc:
        logger.warning("Digest quota client could not be created: %s", type(exc).__name__)
        raise HTTPException(status_code=503, detail="Digest delivery is temporarily unavailable.") from exc

    try:
        key = f"nomadsai:digest:user:{user_id}:hour"
        count = await client.eval(
            "local count = redis.call('INCR', KEYS[1]); "
            "if count == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]); end; "
            "return count",
            1, key, 3600,
        )
        if count > 3:
            account_ref = hashlib.sha256(user_id.encode("utf-8")).hexdigest()[:12]
            logger.warning("Digest account quota exceeded (account_ref=%s)", account_ref)
            raise HTTPException(status_code=429, detail="Digest limit reached. Try again later.")
    except RedisError as exc:
        logger.warning("Digest account quota store unavailable: %s", type(exc).__name__)
        raise HTTPException(status_code=503, detail="Digest delivery is temporarily unavailable.") from exc
    finally:
        try:
            await client.aclose()
        except Exception as exc:
            logger.debug("Digest quota client close failed: %s", type(exc).__name__)


async def _enforce_global_daily_quota() -> None:
    """Apply a conservative application-wide daily ceiling across all backend instances."""
    redis_uri = (os.getenv("RATE_LIMIT_STORAGE_URI") or os.getenv("REDIS_URL") or "").strip()
    if not redis_uri:
        if is_production():
            raise HTTPException(status_code=503, detail="Digest delivery is temporarily unavailable.")
        return

    raw_limit = os.getenv("DIGEST_GLOBAL_DAILY_LIMIT", "50").strip()
    try:
        limit = int(raw_limit)
    except ValueError as exc:
        logger.error("DIGEST_GLOBAL_DAILY_LIMIT must be an integer")
        raise HTTPException(status_code=503, detail="Digest delivery is temporarily unavailable.") from exc
    if not 1 <= limit <= 100000:
        logger.error("DIGEST_GLOBAL_DAILY_LIMIT is outside the allowed range")
        raise HTTPException(status_code=503, detail="Digest delivery is temporarily unavailable.")

    client = Redis.from_url(redis_uri, decode_responses=True)
    try:
        day = datetime.now(timezone.utc).date().isoformat()
        key = f"nomadsai:digest:global:{day}"
        count = await client.eval(
            "local count = redis.call('INCR', KEYS[1]); "
            "if count == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]); end; "
            "return count",
            1, key, 172800,
        )
        if count > limit:
            logger.error("Digest global daily quota reached (limit=%s)", limit)
            raise HTTPException(
                status_code=429,
                detail="The daily digest sending limit has been reached. Try again tomorrow.",
            )
    except RedisError as exc:
        logger.warning("Digest global quota store unavailable: %s", type(exc).__name__)
        raise HTTPException(status_code=503, detail="Digest delivery is temporarily unavailable.") from exc
    finally:
        try:
            await client.aclose()
        except Exception as exc:
            logger.debug("Digest global quota client close failed: %s", type(exc).__name__)


class DigestRequest(BaseModel):
    """Send only to the verified email address of the authenticated account."""
    region: str | None = Field(default=None, max_length=80)
    website: str | None = Field(default=None, max_length=200)


@router.post("/send")
@limiter.limit("3/hour")
async def send_digest(
    request: Request,
    response: Response,
    req: DigestRequest,
    user: Annotated[dict, Depends(get_current_user)],
):
    recipient = user.get("email")
    if not recipient:
        raise HTTPException(
            status_code=400,
            detail="Your account has no verified email address to send the digest to.",
        )

    if req.website and req.website.strip():
        logger.warning("Digest honeypot triggered")
        raise HTTPException(status_code=400, detail="The digest request could not be accepted.")

    idempotency_key = request.headers.get("Idempotency-Key", "").strip()
    if not IDEMPOTENCY_KEY_PATTERN.fullmatch(idempotency_key):
        raise HTTPException(
            status_code=400,
            detail="A valid Idempotency-Key header (8-128 safe characters) is required.",
        )

    request_fingerprint = hashlib.sha256((req.region or "").strip().casefold().encode("utf-8")).hexdigest()
    idem_client, idem_redis_key, cached_result, claim_token = await _claim_idempotency_key(
        user["id"], idempotency_key, request_fingerprint
    )
    if cached_result is not None:
        if idem_client:
            await idem_client.aclose()
        return cached_result

    sending_started = False
    try:
        signals = await get_signals(
            request=request,
            response=response,
            destination=req.region or "global travel",
            region=req.region,
            limit=20,
            online_mode=True,
        )
        live_items = [
            item for item in signals
            if item.get("data_status") == "live_search_result" and item.get("source_url")
        ]
        items: List[str] = []
        for item in live_items:
            title = item.get("title")
            source = item.get("source_name")
            snippet = item.get("snippet")
            url = item.get("source_url")
            if title:
                items.append(f"News: {title}")
                if source:
                    items.append(f"Source: {source}")
                if snippet:
                    items.append(snippet)
                items.append(f"Verify details: {url}")

        body = "\n".join(items) or (
            "No source-linked live travel news was available. "
            "Sample flight and hotel fixtures are intentionally excluded."
        )

        await _enforce_account_quota(user["id"])
        await _enforce_global_daily_quota()

        if idem_client and idem_redis_key and claim_token:
            claimed = await idem_client.eval(
                _MARK_SENDING_SCRIPT, 1, idem_redis_key,
                claim_token, IDEMPOTENCY_TTL_SECONDS,
            )
            if not claimed:
                raise HTTPException(status_code=409, detail="Digest request lease expired. Retry with the same key.")
            sending_started = True

        await run_in_threadpool(
            send_email,
            to=str(recipient),
            subject="Nomad AI - Travel News Digest",
            body=body,
        )
        result = {"sent": True, "included_items": len(live_items)}
        if idem_client and idem_redis_key and claim_token:
            completed = await idem_client.eval(
                _COMPLETE_SCRIPT, 1, idem_redis_key, claim_token,
                json.dumps(result, separators=(",", ":")), IDEMPOTENCY_TTL_SECONDS,
            )
            if not completed:
                logger.error("Digest accepted by provider but completion record was not confirmed")
                raise RuntimeError("digest_completion_record_unavailable")
        return result
    except HTTPException:
        if idem_client and idem_redis_key and claim_token and not sending_started:
            try:
                await idem_client.eval(_RELEASE_SCRIPT, 1, idem_redis_key, claim_token)
            except Exception as cleanup_exc:
                logger.warning("Digest reservation cleanup failed (%s)", type(cleanup_exc).__name__)
        raise
    except Exception as exc:
        if idem_client and idem_redis_key and claim_token and not sending_started:
            try:
                await idem_client.eval(_RELEASE_SCRIPT, 1, idem_redis_key, claim_token)
            except Exception as cleanup_exc:
                logger.warning("Digest reservation cleanup failed (%s)", type(cleanup_exc).__name__)
        logger.error("Digest send failed (%s)", type(exc).__name__)
        raise HTTPException(
            status_code=502,
            detail="The digest could not be sent. Please try again later.",
        ) from exc
    finally:
        if idem_client:
            try:
                await idem_client.aclose()
            except Exception as exc:
                logger.debug("Digest idempotency client close failed: %s", type(exc).__name__)
