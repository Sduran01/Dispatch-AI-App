"""Measure rate confirmation extraction accuracy on real documents.

Files and answers live in evals/data/ (git-ignored; see its README):

    uv run python -m evals.extraction --draft     # read every file, write expected.draft.json
    # Review and correct the draft, save it as evals/data/expected.json, then:
    uv run python -m evals.extraction             # compare the model against expected.json
    uv run python -m evals.extraction --model gpt-6.2-sol

expected.json:

    {
      "carrier": {"name": "Your Fleet LLC", "usdot_number": "1234567", "mc_number": "765432"},
      "files": {
        "tql-48213.pdf": { ...the "fields" shape of extracted_fields... },
        "insurance-card.pdf": {"is_rate_confirmation": false}
      }
    }

Calls the OpenAI API for every file (a few cents per run).
"""

import argparse
import asyncio
import json
import sys
from collections import defaultdict
from pathlib import Path
from typing import Any

from app.core.config import REPO_ROOT, Settings
from app.extraction.extractors import Carrier, ExtractionError, OpenAIExtractor
from app.extraction.normalize import normalize

DATA = Path(__file__).parent / "data"
MIME_TYPES = {
    ".pdf": "application/pdf",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
}
TOP_FIELDS = (
    "load_number",
    "rate",
    "broker_name",
    "broker_mc",
    "broker_dot",
    "broker_contact_name",
    "broker_contact_phone",
    "broker_contact_email",
    "commodity",
    "weight_lbs",
    "equipment_type",
)
STOP_FIELDS = (
    "stop_type",
    "facility_name",
    "address",
    "city",
    "state",
    "zip",
    "window_start",
    "window_end",
    "reference",
)


def _same(actual: Any, expected: Any) -> bool:
    """Compare ignoring case, spacing, and punctuation in text."""
    if isinstance(expected, str) and isinstance(actual, str):

        def simplify(value: str) -> str:
            return "".join(ch for ch in value.lower() if ch.isalnum())

        return simplify(actual) == simplify(expected)
    return actual == expected


def _compare(result: dict[str, Any], expected: dict[str, Any]) -> dict[str, bool]:
    """Field path -> correct?"""
    fields = result["fields"]
    checks = {name: _same(fields.get(name), expected.get(name)) for name in TOP_FIELDS}
    expected_stops = expected.get("stops", [])
    checks["stops.count"] = len(fields["stops"]) == len(expected_stops)
    for index, stop in enumerate(expected_stops):
        actual = fields["stops"][index] if index < len(fields["stops"]) else {}
        for name in STOP_FIELDS:
            checks[f"stops.{index}.{name}"] = _same(actual.get(name), stop.get(name))
    return checks


def _value(fields: dict[str, Any], path: str) -> Any:
    """The extracted value at 'rate' or 'stops.1.city' (None if absent)."""
    parts = path.split(".")
    if len(parts) == 1:
        return fields.get(path)
    stops = fields["stops"]
    if parts[1].isdigit() and int(parts[1]) < len(stops):
        return stops[int(parts[1])].get(parts[2])
    return len(stops) if parts[1] == "count" else None


def _settings(model: str | None) -> Settings:
    settings = Settings(_env_file=REPO_ROOT / ".env", extraction_provider="openai")
    if model:
        settings = settings.model_copy(update={"extraction_model": model})
    if settings.openai_api_key is None or not settings.openai_api_key.get_secret_value():
        sys.exit("OPENAI_API_KEY is not set in .env.")
    return settings


async def _extract_all(files: list[Path], extractor: OpenAIExtractor, carrier: Carrier) -> dict:
    results = {}
    for path in files:
        print(f"Reading {path.name}…", flush=True)
        try:
            extracted = await extractor.extract(
                path.read_bytes(), MIME_TYPES[path.suffix.lower()], path.name, carrier
            )
            results[path.name] = normalize(extracted) | {
                "is_rate_confirmation": extracted.is_rate_confirmation
            }
        except ExtractionError as exc:
            results[path.name] = {"error": exc.message}
    return results


def main() -> None:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.add_argument("--draft", action="store_true", help="Write expected.draft.json to review")
    parser.add_argument("--model", help="Model to evaluate (default: EXTRACTION_MODEL)")
    args = parser.parse_args()

    files = sorted(p for p in DATA.iterdir() if p.suffix.lower() in MIME_TYPES)
    if not files:
        sys.exit(f"No rate confirmations in {DATA}. Add PDF, JPEG, or PNG files first.")
    expected_path = DATA / "expected.json"
    expected = json.loads(expected_path.read_text()) if expected_path.exists() else None
    draft_path = DATA / "expected.draft.json"
    draft_carrier = (
        json.loads(draft_path.read_text()).get("carrier") if draft_path.exists() else None
    )
    carrier_info = (
        (expected or {}).get("carrier")
        or draft_carrier
        or {"name": "the carrier", "usdot_number": ""}
    )
    carrier = Carrier(
        carrier_info["name"], carrier_info.get("mc_number"), carrier_info["usdot_number"]
    )
    settings = _settings(args.model)
    extractor = OpenAIExtractor(settings)
    print(f"Model: {extractor.model}")

    if args.draft:
        results = asyncio.run(_extract_all(files, extractor, carrier))
        draft = {
            "carrier": carrier_info,
            "files": {
                name: (
                    result["fields"]
                    if result.get("is_rate_confirmation")
                    else {"is_rate_confirmation": False}
                    if "fields" in result
                    else result
                )
                for name, result in results.items()
            },
        }
        (DATA / "expected.draft.json").write_text(json.dumps(draft, indent=2) + "\n")
        print(f"Wrote {DATA / 'expected.draft.json'}: correct it and save as expected.json.")
        return

    if expected is None:
        sys.exit("No expected.json yet. Run with --draft first, then review it.")
    files = [path for path in files if path.name in expected["files"]]
    results = asyncio.run(_extract_all(files, extractor, carrier))

    by_field: dict[str, list[bool]] = defaultdict(list)
    missed_flags = false_alarms = wrong = 0
    for name, result in results.items():
        if "error" in result:
            print(f"\n{name}: FAILED: {result['error']}")
            continue
        expected_fields = expected["files"][name]
        if expected_fields.get("is_rate_confirmation") is False:
            # Not a rate confirmation: the only right answer is to reject it.
            ok = result["is_rate_confirmation"] is False
            by_field["rejects non-rate-confirmations"].append(ok)
            if not ok:
                print(f"\n{name}: read as a rate confirmation, but it isn't one")
            continue
        if not result["is_rate_confirmation"]:
            print(f"\n{name}: rejected as not a rate confirmation")
            by_field["reads rate confirmations"].append(False)
            continue
        by_field["reads rate confirmations"].append(True)
        checks = _compare(result, expected_fields)
        flagged = {flag["field"] for flag in result["flags"]}
        mistakes = [field for field, ok in checks.items() if not ok]
        for field, ok in checks.items():
            group = field if not field.startswith("stops.") else "stops." + field.split(".")[-1]
            by_field[group].append(ok)
        wrong += len(mistakes)
        missed_flags += sum(1 for field in mistakes if field not in flagged)
        false_alarms += sum(1 for field in flagged if checks.get(field, False))
        if mistakes:
            print(f"\n{name}: {len(mistakes)} wrong")
            for field in mistakes:
                note = "" if field in flagged else "  (not flagged)"
                print(f"  {field}: got {_value(result['fields'], field)!r}{note}")

    print("\nAccuracy by field")
    for field, oks in sorted(by_field.items()):
        print(f"  {field:28} {sum(oks):>3}/{len(oks):<3} {100 * sum(oks) / len(oks):5.1f}%")
    total = sum(len(v) for v in by_field.values())
    correct = sum(sum(v) for v in by_field.values())
    if total:
        print(f"\nOverall: {correct}/{total} fields correct ({100 * correct / total:.1f}%)")
    print(f"Wrong fields not flagged for review: {missed_flags} of {wrong}")
    print(f"Correct fields flagged anyway (false alarms): {false_alarms}")


if __name__ == "__main__":
    main()
