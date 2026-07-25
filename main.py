"""LLM invoice-extraction service.

One endpoint: POST /extract  ->  structured JSON extracted from raw invoice text.
The extraction logic lives in `extract_invoice()` so the evaluation harness can
import and call it directly (no running server required — good for CI).
"""
import json
import os
import re

import anthropic
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, ValidationError

MODEL = os.environ.get("ANTHROPIC_MODEL", "claude-opus-5")

# Client reads ANTHROPIC_API_KEY from the environment — never hardcode a key.
client = anthropic.Anthropic()


class Invoice(BaseModel):
    """Target schema. Fields are Optional so a genuinely-missing field is `null`
    rather than a hallucinated value (see the missing-field golden sample)."""
    vendor_name: str | None
    invoice_number: str | None
    issue_date: str | None      # normalised to YYYY-MM-DD
    total_amount: float | None
    currency: str | None


class ExtractRequest(BaseModel):
    text: str


class ExtractionError(Exception):
    """Raised when the LLM output can't be turned into a valid Invoice."""


PROMPT = """Extract the invoice fields from the text below and return ONLY a JSON \
object (no markdown, no prose) matching exactly this schema:
{{"vendor_name": string|null, "invoice_number": string|null, \
"issue_date": "YYYY-MM-DD"|null, "total_amount": number|null, "currency": string|null}}

Rules:
- Normalise dates to ISO YYYY-MM-DD (e.g. Polish "12.07.2026" -> "2026-07-12").
- total_amount is a JSON number: strip currency symbols and thousands separators, \
use a dot decimal (Polish "4 305,00" -> 4305.00). If net and gross both appear, \
use the gross/total-payable amount.
- currency as a 3-letter code (PLN, EUR, USD, ...).
- Use null for any field that is genuinely absent. Do not guess.

Invoice text:
{text}"""


def _strip_fences(raw: str) -> str:
    """Remove ```json fences and pull out the first {...} block — models add
    prose and fences even when told not to."""
    raw = re.sub(r"^```(?:json)?|```$", "", raw.strip(), flags=re.MULTILINE).strip()
    match = re.search(r"\{.*\}", raw, re.DOTALL)
    return match.group(0) if match else raw


def extract_invoice(text: str) -> Invoice:
    """Call the LLM and return a validated Invoice, or raise ExtractionError."""
    try:
        resp = client.messages.create(
            model=MODEL,
            max_tokens=1024,
            messages=[{"role": "user", "content": PROMPT.format(text=text)}],
        )
    except (anthropic.APITimeoutError, anthropic.APIError) as e:
        raise ExtractionError(f"LLM request failed: {e}") from e

    raw = "".join(b.text for b in resp.content if b.type == "text")
    try:
        data = json.loads(_strip_fences(raw))
    except json.JSONDecodeError as e:
        raise ExtractionError(f"LLM returned non-JSON output: {raw!r}") from e
    try:
        return Invoice(**data)
    except (ValidationError, TypeError) as e:
        raise ExtractionError(f"LLM output failed schema validation: {e}") from e


app = FastAPI(title="Invoice Extraction Service")


@app.post("/extract", response_model=Invoice)
def extract(req: ExtractRequest) -> Invoice:
    try:
        return extract_invoice(req.text)
    except ExtractionError as e:
        raise HTTPException(status_code=502, detail=str(e)) from e
