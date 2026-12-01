import hashlib
import json
import logging
import os
import re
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
IDEMPOTENCY_KEY_PATTERN = re.compile(r"^[A-Za-z0-9._:-]{8,128}$")


async def _claim_idempotency_key(user_id: str, supplied_key: str, request_fingerprint: str):
    """Reserve a digest request key in shared Redis and return any cached result.

    Local development without Redis remains usable, but does not provide
    cross-process idempotency. Production requires the shared Redis store.
    """
    redis_uri = (
        (os.getenv("RATE_LIMIT_STORAGE_URI") or os.getenv("REDIS_URL") or "").strip()
    )
    if not redis_uri:
        if is_production():
            raise HTTPException(
                status_code=503,
                detail="Digest delivery is temporarily unavailable.",
            )
        return None, None, None

    account_ref = hashlib.sha256(user_id.encode("utf-8")).hexdigest()
    request_ref = hashlib.sha256(f"{supplied_key}:{request_fingerprint}".encode("utf-8")).hexdigest()
    redis_key = f"nomadsai:digest:idempotency:{account_ref}:{request_ref}"
    try:
        client = Redis.from_url(redis_uri, decode_responses=True)
        created = await client.set(
            redis_key, "processing", nx=True, ex=IDEMPOTENCY_TTL_SECONDS
        )
        if created:
            return client, redis_key, None

        existing = await client.get(redis_key)
        if isinstance(existing, str) and existing.startswith("done:"):
            try:
                return client, redis_key, json.loads(existing[5:])
            except json.JSONDecodeError:
                logger.error("Digest idempotency record is malformed")
                await client.aclose()
                raise HTTPException(
                    status_code=503,
                    detail="Digest delivery is temporarily unavailable.",
                )
        await client.aclose()
        raise HTTPException(
            status_code=409,
            detail="A digest request with this idempotency key is already processing.",
        )
    except HTTPException:
        raise
    except Exception as exc:
        logger.warning("Digest idempotency store unavailable: %s", type(exc).__name__)
        raise HTTPException(
            status_code=503,
            detail="Digest delivery is temporarily unavailable.",
        ) from exc


async def _enforce_account_quota(user_id: str) -> None:
    """Apply a shared per-account digest quota using the configured Redis store."""
    redis_uri = (
        (os.getenv("RATE_LIMIT_STORAGE_URI") or os.getenv("REDIS_URL") or "").strip()
    )
    if not redis_uri:
        if is_production():
            raise HTTPException(
                status_code=503,
                detail="Digest delivery is temporarily unavailable.",
            )
        return

    try:
        client = Redis.from_url(redis_uri, decode_responses=True)
    except Exception as exc:
        logger.warning("Digest quota client could not be created: %s", type(exc).__name__)
        raise HTTPException(
            status_code=503,
            detail="Digest delivery is temporarily unavailable.",
        ) from exc

    try:
        key = f"nomadsai:digest:user:{user_id}:hour"
        count = await client.eval(
            "local count = redis.call('INCR', KEYS[1]); "
            "if count == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]); end; "
            "return count",
            1,
            key,
            3600,
        )
        if count > 3:
            account_ref = hashlib.sha256(user_id.encode("utf-8")).hexdigest()[:12]
            logger.warning("Digest account quota exceeded (account_ref=%s)", account_ref)
            raise HTTPException(
                status_code=429,
                detail="Digest limit reached. Try again later.",
            )
    except RedisError as exc:
        logger.warning("Digest account quota store unavailable: %s", type(exc).__name__)
        raise HTTPException(
            status_code=503,
            detail="Digest delivery is temporarily unavailable.",
        ) from exc
    finally:
        try:
            await client.aclose()
        except Exception as exc:
            logger.debug("Digest quota client close failed: %s", type(exc).__name__)


class DigestRequest(BaseModel):
    """The recipient is never supplied by the client: the digest is only ever sent to
    the verified email of the signed-in account, so the endpoint cannot be used to
    send mail to third parties. A legacy `email` field in the body is ignored."""

    region: str | None = Field(default=None, max_length=80)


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

    idempotency_key = request.headers.get("Idempotency-Key", "").strip()
    if not IDEMPOTENCY_KEY_PATTERN.fullmatch(idempotency_key):
        raise HTTPException(
            status_code=400,
            detail="A valid Idempotency-Key header (8-128 safe characters) is required.",
        )

    request_fingerprint = hashlib.sha256((req.region or "").encode("utf-8")).hexdigest()
    idem_client, idem_redis_key, cached_result = await _claim_idempotency_key(
        user["id"], idempotency_key, request_fingerprint
    )
    if cached_result is not None:
        if idem_client:
            await idem_client.aclose()
        return cached_result

    delivery_submitted = False
    try:
        await _enforce_account_quota(user["id"])
        # Search current, source-linked travel news. Local fixture data is filtered
        # out below and is never presented as a current opportunity.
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
            if item.get("data_status") == "live_search_result"
            and item.get("source_url")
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
        await run_in_threadpool(
            send_email,
            to=str(recipient),
            subject="Nomad AI - Travel News Digest",
            body=body,
        )
        delivery_submitted = True
        result = {"sent": True, "included_items": len(live_items)}
        if idem_client and idem_redis_key:
            await idem_client.set(
                idem_redis_key,
                "done:" + json.dumps(result, separators=(",", ":")),
                ex=IDEMPOTENCY_TTL_SECONDS,
            )
        return result
    except HTTPException:
        if idem_client and idem_redis_key and not delivery_submitted:
            await idem_client.delete(idem_redis_key)
        raise
    except Exception as exc:
        if idem_client and idem_redis_key and not delivery_submitted:
            try:
                await idem_client.delete(idem_redis_key)
            except Exception as cleanup_exc:
                logger.warning(
                    "Digest idempotency reservation cleanup failed (%s)",
                    type(cleanup_exc).__name__,
                )
        if delivery_submitted:
            logger.error("Digest was submitted but idempotency confirmation failed; reservation retained (%s)", type(exc).__name__)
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
