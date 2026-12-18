"""Anthropic Foundry LLM client for the AutoMapper AI agent."""

from __future__ import annotations

import os
from pathlib import Path
from typing import Any

import httpx
from dotenv import load_dotenv

from backend.app.core.exceptions import ValidationError

_BACKEND_ENV_PATH = Path(__file__).resolve().parents[4] / ".env"


def _load_env() -> None:
    if _BACKEND_ENV_PATH.exists():
        load_dotenv(_BACKEND_ENV_PATH, override=False)


def invoke_anthropic_foundry(
    system_prompt: str,
    user_prompt: str,
    *,
    temperature: float = 0.0,
    max_tokens: int = 4096,
    timeout: float = 60.0,
) -> str:
    """Call Anthropic Foundry Messages API and return the text response.

    Raises ValidationError('keys not found: ...') if required LLM keys are missing.
    """
    _load_env()

    api_key = (os.getenv("ANTHROPIC_FOUNDRY_API_KEY") or "").strip()
    if not api_key:
        raise ValidationError(
            "keys not found: ANTHROPIC_FOUNDRY_API_KEY is missing in backend/.env."
        )

    base_url = (os.getenv("ANTHROPIC_FOUNDRY_BASE_URL") or "").strip().rstrip("/")
    if not base_url:
        raise ValidationError(
            "keys not found: ANTHROPIC_FOUNDRY_BASE_URL is missing in backend/.env."
        )

    model = (os.getenv("ANTHROPIC_FOUNDRY_MODEL") or "claude-haiku-4-5").strip()
    endpoint = base_url if base_url.endswith("/v1/messages") else f"{base_url}/v1/messages"

    headers = {
        "x-api-key": api_key,
        "anthropic-version": "2023-06-01",
        "content-type": "application/json",
    }
    payload: dict[str, Any] = {
        "model": model,
        "max_tokens": max_tokens,
        "temperature": temperature,
        "system": system_prompt,
        "messages": [{"role": "user", "content": user_prompt}],
    }

    with httpx.Client(timeout=timeout) as client:
        resp = client.post(endpoint, headers=headers, json=payload)

    if resp.status_code >= 400:
        raise RuntimeError(
            f"AutoMapper LLM call failed ({resp.status_code}): {resp.text[:500]}"
        )

    data = resp.json()
    content_blocks = data.get("content") or []
    text_parts = [
        block.get("text", "")
        for block in content_blocks
        if isinstance(block, dict) and block.get("type") == "text"
    ]
    result = "\n".join(part for part in text_parts if part).strip()
    if not result:
        raise RuntimeError("AutoMapper LLM returned an empty response")
    return result
