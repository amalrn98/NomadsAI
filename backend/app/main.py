import logging
import secrets

from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from slowapi import _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded
import os
from dotenv import load_dotenv

from .rate_limit import limiter
from .routers import signals, digest, chat, plan, memory, account
from .services.llm_provider import get_ai_provider_info, generate_completion, stream_completion

logger = logging.getLogger(__name__)

_SECURITY_HEADERS = [
    (b"x-content-type-options", b"nosniff"),
    (b"x-frame-options", b"DENY"),
    (b"referrer-policy", b"no-referrer"),
    (b"cross-origin-resource-policy", b"cross-origin"),
]


class SecurityHeadersMiddleware:
    """Add baseline security headers without buffering (safe for SSE streams)."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        is_api = scope.get("path", "").startswith(("/api/", "/internal/"))

        async def send_with_headers(message):
            if message["type"] == "http.response.start":
                headers = list(message.get("headers", []))
                present = {name.lower() for name, _ in headers}
                for name, value in _SECURITY_HEADERS:
                    if name not in present:
                        headers.append((name, value))
                if is_api and b"cache-control" not in present:
                    # API responses can contain account data; never let shared caches keep them.
                    headers.append((b"cache-control", b"no-store"))
                message = {**message, "headers": headers}
            await send(message)

        await self.app(scope, receive, send_with_headers)


def _configure_logging() -> None:
    """Emit level names so Render log search can find warnings and errors."""
    root = logging.getLogger()
    if not root.handlers:
        logging.basicConfig(
            level=logging.INFO,
            format="%(levelname)s %(name)s: %(message)s",
        )


def create_app() -> FastAPI:
    load_dotenv()
    _configure_logging()

    app = FastAPI(title="NomadsAI Backend", version="0.4.0")
    app.state.limiter = limiter
    app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)

    origins_raw = os.getenv("CORS_ORIGINS", "").strip()
    origins = [origin.strip() for origin in origins_raw.split(",") if origin.strip()]
    if not origins:
        origins = ["http://localhost:3000"]
    # Vercel preview deployment hostnames change on each deployment. Keep the
    # stable production origin in CORS_ORIGINS and use this optional, narrowly
    # scoped regex for preview URLs belonging to this Vercel project.
    origin_regex = os.getenv("CORS_ORIGIN_REGEX", "").strip() or None

    app.add_middleware(
        CORSMiddleware,
        allow_origins=origins,
        allow_origin_regex=origin_regex,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type", "Idempotency-Key"],
    )

    # Added last so it wraps CORS and every route, including error responses.
    app.add_middleware(SecurityHeadersMiddleware)

    app.include_router(signals.router, prefix="/api/signals", tags=["signals"])
    app.include_router(digest.router, prefix="/api/digest", tags=["digest"])
    app.include_router(chat.router, prefix="/api/chat", tags=["chat"])
    app.include_router(plan.router, prefix="/api/plan", tags=["plan"])
    app.include_router(memory.router, prefix="/api/memory", tags=["memory"])
    app.include_router(account.router, prefix="/api/account", tags=["account"])

    @app.get("/")
    def root():
        return {"service": "NomadsAI backend", "status": "ok", "docs": "/docs", "health": "/healthz"}

    @app.get("/healthz")
    def healthcheck():
        return {"status": "ok"}

    @app.get("/readyz")
    def readiness():
        """Report required production configuration separately from process liveness."""
        checks = {
            "gemini": bool(os.getenv("GEMINI_API_KEY", "").strip()),
            "supabase": bool(
                os.getenv("SUPABASE_URL", "").strip()
                and os.getenv("SUPABASE_PUBLISHABLE_KEY", "").strip()
            ),
            "redis": bool(
                (os.getenv("RATE_LIMIT_STORAGE_URI") or os.getenv("REDIS_URL") or "").strip()
            ),
            "account_deletion": bool(os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()),
        }
        if not all(checks.values()):
            raise HTTPException(
                status_code=503,
                detail={"status": "not_ready", "checks": checks},
            )
        return {"status": "ready", "checks": checks}

    @app.post("/internal/smoke/gemini", include_in_schema=False)
    async def gemini_smoke(request: Request, response: Response):
        """Run a protected, synthetic generation and streaming check on manual request."""
        expected_token = os.getenv("SMOKE_TEST_TOKEN", "").strip()
        supplied_token = request.headers.get("x-smoke-test-token", "")
        if not expected_token or not secrets.compare_digest(supplied_token, expected_token):
            raise HTTPException(status_code=404, detail="Not found.")

        messages = [{
            "role": "user",
            "content": "Reply with exactly this token and no other text: NOMADSAI_SMOKE_OK",
        }]
        try:
            generated = await generate_completion(
                messages, thinking_level="low", max_output_tokens=512
            )
            if "NOMADSAI_SMOKE_OK" not in generated:
                raise RuntimeError("Synthetic generation did not return the expected token.")

            streamed = "".join([
                chunk async for chunk in stream_completion(
                    messages, thinking_level="low", max_output_tokens=512
                )
            ])
            if "NOMADSAI_SMOKE_OK" not in streamed:
                raise RuntimeError("Synthetic streaming did not return the expected token.")
        except Exception as exc:
            logger.error("Protected production Gemini smoke test failed (%s)", type(exc).__name__)
            raise HTTPException(
                status_code=503,
                detail="The synthetic AI smoke test failed.",
            ) from exc

        return {"status": "ok", "generation": "ok", "streaming": "ok"}

    @app.get("/api/ai-status")
    def ai_status():
        """Return configured Gemini provider status without exposing credentials."""
        configured = bool(os.getenv("GEMINI_API_KEY", "").strip())
        return {
            "status": "active" if configured else "configuration_required",
            "ai_providers": get_ai_provider_info(),
            "platform": "NomadsAI",
            "version": "0.4.0",
            "features": [
                "Google Gemini as the sole AI provider",
                "Server-side API key handling",
                "Configurable Gemini model via GEMINI_MODEL",
                "Multi-turn chat and itinerary generation",
                "Natural-language trip briefs interpreted by Gemini",
                "Structured JSON output for itineraries",
                "Supabase Auth protected travel memories",
            ],
        }

    return app


app = create_app()
