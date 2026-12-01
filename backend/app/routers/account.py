import hashlib
import logging
import os
import uuid
from typing import Annotated, Literal
from urllib.parse import urlsplit

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, Field
from redis.asyncio import Redis
from redis.exceptions import RedisError

from ..auth import get_current_user

router = APIRouter()
logger = logging.getLogger(__name__)


class AccountDeletionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    confirm_email: str = Field(min_length=3, max_length=254)
    confirmation: Literal["DELETE MY ACCOUNT"]


async def _enforce_account_deletion_quota(user_id: str) -> None:
    """Apply one deletion attempt per authenticated account per hour."""
    redis_uri = (os.getenv("RATE_LIMIT_STORAGE_URI") or os.getenv("REDIS_URL") or "").strip()
    if not redis_uri:
        logger.error("Account deletion requires the shared Redis rate-limit store")
        raise HTTPException(status_code=503, detail="Account deletion is temporarily unavailable.")

    account_ref = hashlib.sha256(user_id.encode("utf-8")).hexdigest()
    key = f"nomadsai:account-deletion:{account_ref}:hour"
    client = Redis.from_url(redis_uri, decode_responses=True)
    try:
        count = await client.eval(
            "local count = redis.call('INCR', KEYS[1]); "
            "if count == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]); end; "
            "return count",
            1, key, 3600,
        )
        if count > 1:
            raise HTTPException(status_code=429, detail="An account deletion request was already made. Try again later.")
    except RedisError as exc:
        logger.warning("Account deletion rate-limit store unavailable: %s", type(exc).__name__)
        raise HTTPException(status_code=503, detail="Account deletion is temporarily unavailable.") from exc
    finally:
        await client.aclose()


def _validated_supabase_admin_url(raw_url: str, user_id: str) -> str:
    """Build an Admin endpoint from a configured HTTPS origin and canonical UUID."""
    try:
        parsed = urlsplit(raw_url.strip())
        canonical_user_id = str(uuid.UUID(user_id))
        valid_local_http = parsed.scheme == "http" and parsed.hostname in {"localhost", "127.0.0.1"}
        if (
            parsed.scheme != "https" and not valid_local_http
        ) or not parsed.hostname or parsed.username or parsed.password or parsed.query or parsed.fragment:
            raise ValueError("invalid Supabase URL")
        if parsed.path not in ("", "/"):
            raise ValueError("Supabase URL must be an origin")
        origin = f"{parsed.scheme}://{parsed.netloc}"
        return f"{origin}/auth/v1/admin/users/{canonical_user_id}"
    except (ValueError, TypeError) as exc:
        raise HTTPException(status_code=503, detail="Account deletion is temporarily unavailable.") from exc


@router.delete("/delete")
async def delete_own_account(
    request: Request,
    response: Response,
    payload: AccountDeletionRequest,
    user: Annotated[dict, Depends(get_current_user)],
):
    """Delete only the authenticated Supabase identity and cascade owned memories."""
    account_email = user.get("email")
    if not isinstance(account_email, str) or not account_email:
        raise HTTPException(status_code=400, detail="A verified account email is required.")
    if payload.confirm_email.strip().casefold() != account_email.casefold():
        raise HTTPException(status_code=400, detail="The confirmation email does not match this account.")

    try:
        user_id = str(uuid.UUID(str(user["id"])))
    except (KeyError, ValueError, TypeError, AttributeError) as exc:
        raise HTTPException(status_code=401, detail="The authenticated account identity is invalid.") from exc

    await _enforce_account_deletion_quota(user_id)

    base_url = os.getenv("SUPABASE_URL", "")
    service_role_key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    if not base_url.strip() or not service_role_key:
        raise HTTPException(status_code=503, detail="Self-service account deletion is not configured. Contact support.")

    admin_url = _validated_supabase_admin_url(base_url, user_id)
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(15.0, connect=5.0), follow_redirects=False) as client:
            result = await client.delete(
                admin_url,
                headers={"apikey": service_role_key, "Authorization": f"Bearer {service_role_key}"},
            )
    except httpx.HTTPError as exc:
        logger.warning("Supabase account deletion request failed: %s", type(exc).__name__)
        raise HTTPException(status_code=503, detail="Account deletion could not be confirmed. Contact support before retrying.") from exc

    if result.status_code in (401, 403):
        logger.error("Supabase rejected the configured account deletion credential")
        raise HTTPException(status_code=503, detail="Account deletion is temporarily unavailable.")
    if result.status_code == 404:
        raise HTTPException(status_code=404, detail="The account was not found.")
    if not result.is_success:
        logger.error("Supabase account deletion returned HTTP %s", result.status_code)
        raise HTTPException(status_code=503, detail="Account deletion is temporarily unavailable.")

    account_ref = hashlib.sha256(user_id.encode("utf-8")).hexdigest()[:12]
    logger.info("Account deletion completed (account_ref=%s)", account_ref)
    return {"deleted": True}
