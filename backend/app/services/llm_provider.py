"""Gemini API provider used by NomadsAI."""

import asyncio
import json
import logging
import os
from collections.abc import AsyncIterator
from typing import Any

import httpx

logger = logging.getLogger(__name__)
GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta/models"
_RETRYABLE_STATUS_CODES = {429, 500, 502, 503, 504}
_MAX_ATTEMPTS = 3


def _messages_to_gemini(messages: list[dict[str, str]]) -> tuple[dict[str, str] | None, list[dict[str, Any]]]:
    system_parts: list[str] = []
    contents: list[dict[str, Any]] = []
    for message in messages:
        role = message.get("role", "user")
        content = str(message.get("content", ""))
        if not content:
            continue
        if role == "system":
            system_parts.append(content)
            continue
        gemini_role = "model" if role == "assistant" else "user"
        if contents and contents[-1]["role"] == gemini_role:
            contents[-1]["parts"].append({"text": content})
        else:
            contents.append({"role": gemini_role, "parts": [{"text": content}]})
    instruction = {"parts": [{"text": "\n\n".join(system_parts)}]} if system_parts else None
    return instruction, contents


def _retry_delay(attempt: int, response: httpx.Response | None = None) -> float:
    """Exponential backoff, honouring a short Retry-After header when Gemini sends one."""
    if response is not None:
        retry_after = response.headers.get("retry-after", "").strip()
        if retry_after.isdigit():
            return min(float(retry_after), 8.0)
    return float(2 ** attempt)


def _drop_optional_config(config: dict[str, Any]) -> bool:
    """Remove optional generation settings that some models reject. True if any were removed."""
    removed = False
    for key in ("responseJsonSchema", "thinkingConfig"):
        if key in config:
            config.pop(key)
            removed = True
    return removed


class GeminiProvider:
    """Single-provider Gemini client. Credentials are read from server environment."""

    def __init__(self) -> None:
        self.api_key = os.getenv("GEMINI_API_KEY", "").strip()
        self.model = os.getenv("GEMINI_MODEL", "gemini-3.8-flash").strip()

    def is_configured(self) -> bool:
        return bool(self.api_key)

    def _payload(self, messages: list[dict[str, str]], kwargs: dict[str, Any]) -> dict[str, Any]:
        if not self.api_key:
            raise RuntimeError("Gemini is not configured. Set GEMINI_API_KEY on the backend.")
        instruction, contents = _messages_to_gemini(messages)
        if not contents:
            raise ValueError("At least one user message is required.")
        payload: dict[str, Any] = {"contents": contents}
        if instruction:
            payload["systemInstruction"] = instruction
        generation_config: dict[str, Any] = {}
        # Gemini 3.8 Flash does not accept temperature. Use the model's default.
        max_tokens = kwargs.get("max_output_tokens", kwargs.get("max_tokens"))
        if max_tokens is not None:
            generation_config["maxOutputTokens"] = max_tokens
        # Structured output: ask Gemini to emit JSON that matches a JSON Schema.
        # Callers still validate the result; the schema reduces malformed output.
        json_schema = kwargs.get("json_schema")
        if json_schema is not None:
            generation_config["responseMimeType"] = "application/json"
            generation_config["responseJsonSchema"] = json_schema
        elif kwargs.get("json_output"):
            generation_config["responseMimeType"] = "application/json"
        # Thinking tokens count toward maxOutputTokens. Structured tasks use a low
        # thinking level so the visible answer is not truncated and latency stays low.
        thinking_level = kwargs.get("thinking_level")
        if thinking_level:
            generation_config["thinkingConfig"] = {"thinkingLevel": thinking_level}
        if generation_config:
            payload["generationConfig"] = generation_config
        return payload

    def _headers(self) -> dict[str, str]:
        return {"x-goog-api-key": self.api_key, "Content-Type": "application/json"}

    async def generate_completion(self, messages: list[dict[str, str]], **kwargs: Any) -> str:
        payload = self._payload(messages, kwargs)
        model = kwargs.get("model") or self.model
        url = f"{GEMINI_API_BASE}/{model}:generateContent"
        async with httpx.AsyncClient(timeout=httpx.Timeout(90.0, connect=10.0)) as client:
            attempt = 0
            optional_dropped = False
            while True:
                try:
                    response = await client.post(url, headers=self._headers(), json=payload)
                    response.raise_for_status()
                    break
                except httpx.HTTPStatusError as exc:
                    status = exc.response.status_code
                    config = payload.get("generationConfig", {})
                    if status == 400 and not optional_dropped and _drop_optional_config(config):
                        # A different GEMINI_MODEL may reject the schema or thinking level.
                        # Retry once without them; callers still validate the output shape.
                        logger.warning(
                            "Gemini rejected optional generation settings (HTTP 400); retrying without them"
                        )
                        optional_dropped = True
                        continue
                    if status not in _RETRYABLE_STATUS_CODES or attempt >= _MAX_ATTEMPTS - 1:
                        logger.error("Gemini API request failed with HTTP %s: %s", status, exc.response.text[:500])
                        raise
                    delay = _retry_delay(attempt, exc.response)
                    logger.warning(
                        "Gemini API returned HTTP %s; retrying generation in %s seconds (attempt %s/%s)",
                        status, delay, attempt + 1, _MAX_ATTEMPTS,
                    )
                    await asyncio.sleep(delay)
                    attempt += 1
                except httpx.TransportError as exc:
                    if attempt >= _MAX_ATTEMPTS - 1:
                        logger.error("Gemini API transport failure: %s", type(exc).__name__)
                        raise
                    delay = _retry_delay(attempt)
                    logger.warning(
                        "Gemini API transport error (%s); retrying in %s seconds",
                        type(exc).__name__, delay,
                    )
                    await asyncio.sleep(delay)
                    attempt += 1
            data = response.json()
        candidates = data.get("candidates") or []
        if not candidates:
            reason = (data.get("promptFeedback") or {}).get("blockReason", "unknown")
            raise RuntimeError(f"Gemini returned no response candidate (reason: {reason}).")
        finish_reason = candidates[0].get("finishReason")
        if finish_reason and finish_reason not in ("STOP", "FINISH_REASON_UNSPECIFIED"):
            usage = data.get("usageMetadata") or {}
            logger.warning(
                "Gemini finished with %s (thought tokens=%s, output tokens=%s)",
                finish_reason, usage.get("thoughtsTokenCount"), usage.get("candidatesTokenCount"),
            )
        parts = (candidates[0].get("content") or {}).get("parts") or []
        result = "".join(
            part.get("text", "") for part in parts
            if isinstance(part, dict) and not part.get("thought")
        ).strip()
        if not result:
            raise RuntimeError("Gemini returned an empty text response.")
        return result

    async def stream_completion(self, messages: list[dict[str, str]], **kwargs: Any) -> AsyncIterator[str]:
        """Yield text chunks directly from Gemini's server-sent event stream.

        Transient errors are retried only before the first chunk is yielded, so a
        retry never duplicates text the client has already received.
        """
        payload = self._payload(messages, kwargs)
        model = kwargs.get("model") or self.model
        url = f"{GEMINI_API_BASE}/{model}:streamGenerateContent"
        async with httpx.AsyncClient(timeout=httpx.Timeout(120.0, connect=10.0)) as client:
            for attempt in range(_MAX_ATTEMPTS):
                async with client.stream(
                    "POST", url, params={"alt": "sse"}, headers=self._headers(), json=payload
                ) as response:
                    if response.status_code in _RETRYABLE_STATUS_CODES and attempt < _MAX_ATTEMPTS - 1:
                        delay = _retry_delay(attempt, response)
                        logger.warning(
                            "Gemini stream returned HTTP %s; retrying in %s seconds (attempt %s/%s)",
                            response.status_code, delay, attempt + 1, _MAX_ATTEMPTS,
                        )
                        await asyncio.sleep(delay)
                        continue
                    if (
                        response.status_code == 400
                        and attempt < _MAX_ATTEMPTS - 1
                        and _drop_optional_config(payload.get("generationConfig", {}))
                    ):
                        logger.warning(
                            "Gemini stream rejected optional generation settings (HTTP 400); retrying without them"
                        )
                        continue
                    if response.is_error:
                        body = (await response.aread())[:500]
                        logger.error("Gemini stream failed with HTTP %s: %s", response.status_code, body)
                        response.raise_for_status()
                    async for line in response.aiter_lines():
                        if not line.startswith("data:"):
                            continue
                        raw = line[5:].strip()
                        if not raw or raw == "[DONE]":
                            continue
                        try:
                            event = json.loads(raw)
                        except json.JSONDecodeError:
                            logger.warning("Ignoring malformed Gemini streaming event")
                            continue
                        candidates = event.get("candidates") or []
                        if not candidates:
                            continue
                        parts = (candidates[0].get("content") or {}).get("parts") or []
                        for part in parts:
                            if not isinstance(part, dict) or part.get("thought"):
                                continue
                            chunk = part.get("text")
                            if chunk:
                                yield chunk
                    return


_provider: GeminiProvider | None = None


def get_llm_provider() -> GeminiProvider:
    global _provider
    if _provider is None:
        _provider = GeminiProvider()
    return _provider


def is_configured() -> bool:
    return get_llm_provider().is_configured()


async def generate_completion(messages: list[dict[str, str]], **kwargs: Any) -> str:
    return await get_llm_provider().generate_completion(messages, **kwargs)


async def stream_completion(messages: list[dict[str, str]], **kwargs: Any) -> AsyncIterator[str]:
    async for chunk in get_llm_provider().stream_completion(messages, **kwargs):
        yield chunk


def get_ai_provider_info() -> dict[str, Any]:
    provider = get_llm_provider()
    return {
        "configured_providers": ["gemini"] if provider.is_configured() else [],
        "default_provider": "gemini",
        "gemini": {
            "name": "Google Gemini",
            "model": provider.model,
            "status": "configured" if provider.is_configured() else "not_configured",
            "priority": "primary",
        },
    }
