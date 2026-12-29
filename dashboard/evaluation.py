"""Read-only comparisons from bundled examples or two bounded JSON strings."""
import json
from pathlib import Path
import tempfile

EXAMPLES = Path(__file__).resolve().parents[1] / "examples/evaluation"
LIMIT = 256 * 1024


def run(center, data, problem):
    sample = data.get("sample")
    if sample in ("quality", "policy") and set(data) == {"op", "sample"}:
        try:
            payload = [(EXAMPLES / f"{sample}-{name}.json").read_bytes()
                       for name in ("cases", "results")]
        except OSError as exc:
            raise problem("Example unavailable. Choose Local files or reinstall the full kit.", 409) from exc
    elif (set(data) == {"op", "cases", "results"}
          and all(isinstance(data[k], str) and data[k].lstrip().startswith("{")
                  for k in ("cases", "results"))):
        # Preserve raw JSON, including exact large integers and duplicate keys, for native validation.
        try:
            payload = [data[k].encode("utf-8") for k in ("cases", "results")]
        except UnicodeError as exc:
            raise problem("Save both JSON files as valid UTF-8.") from exc
    else:
        raise problem("Choose an example or supply the contents of two JSON files.")
    if sum(map(len, payload)) > LIMIT:
        raise problem("Use the CLI to compare files larger than 256 KiB together.", 413)
    with tempfile.TemporaryDirectory() as tmp:
        cases = Path(tmp) / "cases.json"
        results = Path(tmp) / "results.json"
        cases.write_bytes(payload[0])
        results.write_bytes(payload[1])
        try:
            _, text = center.run("evaluate", cases, results, "--json")
        except problem as exc:
            if exc.status == 503:
                raise
            # A native parser error may contain text from a private local fixture.
            raise problem("Check that both files use the same suite, configurations and ordered "
                          "cases. Run evaluate in the CLI for detailed diagnostics.", 409) from exc
    try:
        report = json.loads(text)
        if (not isinstance(report, dict) or report.get("version") not in (1, 2)
                or not isinstance(report.get("variants"), list)
                or not isinstance(report.get("pairs"), list)):
            raise ValueError()
    except ValueError as exc:
        raise problem("This comparison needs the matching version of Center.", 502) from exc
    return report
