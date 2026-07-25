"""Evaluation harness for the invoice-extraction LLM.

Measures per-field extraction accuracy against a golden dataset, using a
comparison strategy chosen per field type, and exits non-zero when any field
falls below its threshold so it can gate a CI pipeline.

  python evaluate.py               # single pass, per-field accuracy report
  python evaluate.py --runs 3      # run N times, report cross-run variance
"""
import argparse
import json
import sys
from difflib import SequenceMatcher
from pathlib import Path

from main import extract_invoice, ExtractionError

FIELDS = ["vendor_name", "invoice_number", "issue_date", "total_amount", "currency"]

# Minimum per-field accuracy across the dataset. Different fields tolerate
# different accuracy: a wrong amount matters more than a reformatted vendor name.
THRESHOLDS = {
    "vendor_name": 0.80,
    "invoice_number": 0.95,
    "issue_date": 0.90,
    "total_amount": 0.95,
    "currency": 0.95,
}

VENDOR_SIMILARITY = 0.85   # fuzzy-match cutoff for a single vendor_name to count as correct
AMOUNT_TOLERANCE = 0.01    # absolute tolerance for total_amount (parsing/float noise)


def match(field: str, expected, got) -> bool:
    """Return True if `got` is an acceptable extraction of `expected` for this
    field, using the right comparison strategy per field type."""
    if expected is None or got is None:
        return expected is None and got is None      # null is only correct as null
    if field == "vendor_name":                       # fuzzy: legal-suffix reformatting isn't a real failure
        return SequenceMatcher(None, str(expected), str(got)).ratio() >= VENDOR_SIMILARITY
    if field == "invoice_number":                    # identifiers must be exact
        return str(expected).strip() == str(got).strip()
    if field == "issue_date":                        # value must match on the normalised ISO date
        return str(expected).strip() == str(got).strip()
    if field == "total_amount":                      # numeric, small tolerance for float/parse noise
        try:
            return abs(float(expected) - float(got)) <= AMOUNT_TOLERANCE
        except (TypeError, ValueError):
            return False
    if field == "currency":                          # small fixed set, case-insensitive
        return str(expected).strip().lower() == str(got).strip().lower()
    return expected == got


def run_once(samples: list[dict]) -> list[dict]:
    """Extract every sample once; return per-sample results."""
    results = []
    for s in samples:
        try:
            got = extract_invoice(s["text"]).model_dump()
            error = None
        except ExtractionError as e:
            got, error = {f: None for f in FIELDS}, str(e)
        results.append({"id": s["id"], "expected": s["expected"], "got": got, "error": error})
    return results


def report(samples: list[dict]) -> bool:
    """Single-pass accuracy report. Returns True if all fields pass threshold."""
    results = run_once(samples)
    correct = {f: 0 for f in FIELDS}
    failing = {f: [] for f in FIELDS}

    for r in results:
        for f in FIELDS:
            exp, got = r["expected"].get(f), r["got"].get(f)
            if match(f, exp, got):
                correct[f] += 1
            else:
                failing[f].append((r["id"], got, exp))

    n = len(results)
    print(f"\n{'Field':<16}{'Accuracy':>10}{'Threshold':>12}{'Status':>9}")
    all_pass = True
    for f in FIELDS:
        acc = correct[f] / n
        ok = acc >= THRESHOLDS[f]
        all_pass &= ok
        print(f"{f:<16}{acc:>10.2f}{THRESHOLDS[f]:>12.2f}{'PASS' if ok else 'FAIL':>9}")

    below = [f for f in FIELDS if correct[f] / n < THRESHOLDS[f]]
    print(f"\nOverall: {'PASS' if all_pass else 'FAIL'}"
          + ("" if all_pass else f" ({len(below)} field{'s' if len(below) != 1 else ''} below threshold)"))
    for f in below:
        for sid, got, exp in failing[f]:
            print(f"Failing samples: {sid} ({f}: got {got!r}, expected {exp!r})")

    errors = [r for r in results if r["error"]]
    for r in errors:
        print(f"Extraction error: {r['id']}: {r['error']}")
    return all_pass


def variance(samples: list[dict], runs: int) -> None:
    """Run the same dataset N times; report how often each field's value changed
    between runs — the core problem with testing non-deterministic LLM output."""
    per_run = [run_once(samples) for _ in range(runs)]
    print(f"\nNon-determinism over {runs} runs "
          f"({'Field':<16}{'ChangedSamples':>16}{'Rate':>8})")
    for f in FIELDS:
        changed = 0
        for i in range(len(samples)):
            values = {json.dumps(per_run[r][i]["got"].get(f), sort_keys=True) for r in range(runs)}
            if len(values) > 1:
                changed += 1
        print(f"{'':<16}{f:<16}{changed:>16}{changed / len(samples):>8.2f}")


def main() -> None:
    ap = argparse.ArgumentParser(description="LLM invoice-extraction evaluation harness")
    ap.add_argument("--runs", type=int, default=1, help="run the dataset N times and report cross-run variance")
    ap.add_argument("--dataset", default="golden_dataset.json")
    args = ap.parse_args()

    samples = json.loads(Path(args.dataset).read_text(encoding="utf-8"))

    if args.runs > 1:
        variance(samples, args.runs)
    passed = report(samples)
    sys.exit(0 if passed else 1)


if __name__ == "__main__":
    main()
