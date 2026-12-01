import hashlib
import logging
import os
from typing import Annotated, Literal

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, Field

from ..auth import get_current_user
from ..rate_limit import limiter

router = APIRouter()
logger = logging.getLogger(__name__)


class AccountDeletionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    confirm_email: str = Field(min_length=3, max_length=254)
    confirmation: Literal["DELETE MY ACCOUNT"]


@router.delete("/delete")
@limiter.limit("1/hour")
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

    base_url = os.getenv("SUPABASE_URL", "").strip().rstrip("/")
    service_role_key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    if not base_url or not service_role_key:
        raise HTTPException(status_code=503, detail="Self-service account deletion is not configured. Contact support.")

    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(15.0, connect=5.0)) as client:
            result = await client.delete(
                f"{base_url}/auth/v1/admin/users/{user['id']}",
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

    account_ref = hashlib.sha256(user["id"].encode("utf-8")).hexdigest()[:12]
    logger.info("Account deletion completed (account_ref=%s)", account_ref)
    return {"deleted": True, "memory_rows_cascaded": True}
