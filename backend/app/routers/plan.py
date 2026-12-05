import logging
from datetime import date, datetime, timedelta, timezone
from typing import Any

from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, Field

from ..rate_limit import limiter
from ..models import TravelPlanRequest, TravelPlanResponse
from ..services.ai_itinerary import (
    DestinationClarificationError,
    generate_dynamic_itinerary,
    parse_travel_brief,
)
from ..services.llm_provider import is_configured, get_ai_provider_info

logger = logging.getLogger(__name__)
router = APIRouter()

_DEFAULT_CLAIM_PROVENANCE = {
    "status": "unverified",
    "scope": "all generated itinerary text, highlights, and estimates",
    "source_attribution": "No claim-level source attribution is available.",
    "sources_are_primary": False,
}
_DEFAULT_NOTICE = (
    "AI-generated planning suggestions are unverified. Check official sources for "
    "time-sensitive venue, price, schedule, and availability details."
)


class TravelBriefRequest(BaseModel):
    """A traveler's own description of the trip, interpreted by Gemini."""

    model_config = ConfigDict(extra="forbid")
    brief: str = Field(min_length=8, max_length=2000)


def _activity_text(value):
    if isinstance(value, str) and value.strip():
        return value.strip()
    if isinstance(value, dict):
        title = value.get("title") or value.get("name")
        description = value.get("description")
        if isinstance(title, str) and title.strip():
            return f"{title.strip()}: {description.strip()}" if isinstance(description, str) and description.strip() else title.strip()
    raise ValueError("Each itinerary activity must contain readable text.")


def _optional_text(value: Any) -> str | None:
    return value.strip() if isinstance(value, str) and value.strip() else None


def _build_response(
    data: dict[str, Any],
    *,
    days: int,
    from_city: str,
    destination: str,
    extra: dict[str, Any] | None = None,
) -> TravelPlanResponse:
    raw_days = data.get("itinerary")
    if not isinstance(raw_days, list) or len(raw_days) != days:
        raise ValueError("The itinerary response does not contain the requested number of days.")
    itinerary = []
    for item in raw_days:
        if not isinstance(item, dict):
            raise ValueError("Invalid itinerary day.")
        activities = item.get("activities")
        if not isinstance(activities, list) or not activities:
            raise ValueError("An itinerary day has no valid activities.")
        itinerary.append({
            "day": item.get("day"),
            "title": item.get("theme") or item.get("title"),
            "activities": [_activity_text(activity) for activity in activities],
            "highlights": [h for h in item.get("highlights") or [] if isinstance(h, str)],
            "cultural_insight": _optional_text(item.get("cultural_insight")),
            "local_secrets": _optional_text(item.get("local_secrets")),
            "travel_tips": _optional_text(item.get("travel_tips")),
            "verification_status": "unverified",
            "activity_provenance": [
                {"activity_index": index, "verification_status": "unverified", "source_refs": []}
                for index, _ in enumerate(activities)
            ],
        })

    highlights = data.get("highlights") or raw_days[0].get("highlights")
    if not isinstance(highlights, list) or not highlights or any(not isinstance(item, str) for item in highlights):
        raise ValueError("The itinerary response has no valid highlights.")

    return TravelPlanResponse(
        summary=data["summary"],
        itinerary=itinerary,
        highlights=highlights,
        estimated_budget=data["estimated_budget"],
        cultural_insights=data["cultural_insights"],
        local_recommendations=data["local_recommendations"],
        travel_tips=data["travel_tips"],
        ai_provider=data.get("ai_provider", "Google Gemini"),
        from_city=from_city,
        destination=destination,
        total_days=days,
        data_status=data.get("data_status", "ai_generated_unverified"),
        verified=bool(data.get("verified", False)),
        retrieved_at=data.get("retrieved_at"),
        sources=data.get("sources", []),
        claim_provenance=data.get("claim_provenance", _DEFAULT_CLAIM_PROVENANCE),
        data_notice=data.get("data_notice", _DEFAULT_NOTICE),
        **(extra or {}),
    )


@router.post("/", response_model=TravelPlanResponse)
@limiter.limit("3/minute")
async def plan_travel(request: Request, response: Response, payload: TravelPlanRequest):
    try:
        try:
            start_date = datetime.strptime(payload.departure_date, "%Y-%m-%d")
            end_date = datetime.strptime(payload.return_date, "%Y-%m-%d")
        except ValueError as exc:
            raise HTTPException(status_code=422, detail="Dates must be valid calendar dates in YYYY-MM-DD format.") from exc

        days = (end_date - start_date).days + 1
        if not 1 <= days <= 90:
            raise HTTPException(status_code=400, detail="Trip duration must be between 1 and 90 days.")
        if not payload.interests:
            raise HTTPException(status_code=400, detail="At least one interest must be selected.")

        data = await generate_dynamic_itinerary(
            destination=payload.destination,
            days=days,
            from_city=payload.from_city,
            budget=payload.budget,
            interests=payload.interests,
            travelers=payload.travelers,
            departure_date=payload.departure_date,
            return_date=payload.return_date,
        )
        return _build_response(
            data, days=days, from_city=payload.from_city, destination=payload.destination,
        )
    except HTTPException:
        raise
    except DestinationClarificationError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except Exception as exc:
        logger.exception("Travel plan generation failed")
        raise HTTPException(status_code=502, detail="The itinerary service could not generate a valid plan. Please retry.") from exc


@router.post("/brief", response_model=TravelPlanResponse)
@limiter.limit("3/minute")
async def plan_from_brief(request: Request, response: Response, payload: TravelBriefRequest):
    """Plan a trip from a natural-language brief.

    Gemini reads the brief, resolves the destination and dates, then generates the
    itinerary. A brief that lacks a destination or trip length returns HTTP 422 with
    one clarification question in `detail`.
    """
    try:
        parsed = await parse_travel_brief(payload.brief, datetime.now(timezone.utc).date())
        days = parsed["days"]
        start: date | None = parsed["start_date"]
        departure = start.isoformat() if start else None
        return_date = (start + timedelta(days=days - 1)).isoformat() if start else None
        from_city = parsed["origin"] or "Not specified"

        data = await generate_dynamic_itinerary(
            destination=parsed["destination"],
            resolved_destination=parsed["destination"],
            days=days,
            from_city=from_city,
            budget=parsed["budget"],
            interests=parsed["interests"],
            travelers=parsed["travelers"],
            departure_date=departure,
            return_date=return_date,
            notes=parsed["notes"],
        )
        return _build_response(
            data,
            days=days,
            from_city=from_city,
            destination=parsed["destination"],
            extra={
                "departure_date": departure,
                "return_date": return_date,
                "travelers": parsed["travelers"],
                "budget_tier": parsed["budget"],
                "interests": parsed["interests"],
            },
        )
    except DestinationClarificationError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except Exception as exc:
        logger.exception("Travel plan generation from brief failed")
        raise HTTPException(status_code=502, detail="The itinerary service could not generate a valid plan. Please retry.") from exc


@router.get("/health")
async def health_check():
    return {
        "status": "healthy",
        "ai_configured": is_configured(),
        "ai_providers": get_ai_provider_info(),
        "service": "travel-planning",
    }
