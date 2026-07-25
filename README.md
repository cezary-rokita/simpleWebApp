# Invoice extraction + evaluation harness

An LLM extracts structured fields from raw invoice text; a harness measures how
*accurately* it does so. The evaluation harness is the point of the project.

- `main.py` — FastAPI `POST /extract` takes `{"text": ...}`, calls an LLM, and
  returns validated JSON (`vendor_name`, `invoice_number`, `issue_date`,
  `total_amount`, `currency`). A Pydantic model validates the shape so bad LLM
  output fails loudly; malformed JSON, prose/fences around the JSON, timeouts,
  and wrong types each raise a clear error instead of a stack trace.
- `golden_dataset.json` — hand-written ground truth (Polish/English, comma-decimal
  amounts, legal-suffix variations, a missing field, net-vs-gross traps).
- `evaluate.py` — compares extraction to the golden set **field by field**, using
  a strategy per field type: exact match for `invoice_number`/`issue_date`,
  numeric tolerance for `total_amount`, case-insensitive for `currency`, and
  fuzzy similarity (`difflib`, ≥ 0.85) for `vendor_name` where reformatting isn't
  a real failure. Each field has its own accuracy threshold (in `THRESHOLDS`);
  the suite **exits non-zero below threshold** so it can gate CI. `--runs N`
  re-runs the dataset to measure how much the same input varies between runs.

Because output is non-deterministic, exact-match assertions don't work — hence the
per-field strategies and thresholds. Thresholds differ because a wrong amount
matters more than a slightly reformatted vendor name.

## Run

```bash
pip install -r requirements.txt
export ANTHROPIC_API_KEY=sk-ant-...        # optional: ANTHROPIC_MODEL (default claude-opus-5)

uvicorn main:app --reload                  # the service
python evaluate.py                         # per-field accuracy report, exits non-zero on failure
python evaluate.py --runs 3                # cross-run variance
```

`evaluate.py` imports the extraction function directly, so the accuracy gate runs
in CI without a live server (see `.github/workflows/evaluate.yml`).
