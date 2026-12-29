"""Freeze collection inputs, score recorded outputs and review locally. No model runs."""
import argparse
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "dashboard"))
import experiments as lab


def load(path):
    lab.require(path.is_file() and not path.is_symlink(), "Use a regular local input file.")
    return lab.parse(path.read_text(encoding="utf-8"))


def save(path, data):
    with path.open("xb") as f:
        f.write(lab.encoded(data))


def compare(suite, samples):
    lab.check_binding(suite, samples)
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        save(root / "cases", suite)
        save(root / "results", samples)
        reports = []
        for name in ("center-blood", "center"):
            p = subprocess.run([ROOT / "target/release" / name, "evaluate",
                                root / "cases", root / "results", "--json"],
                               env={"CENTER_DIR": tmp}, timeout=60, capture_output=True)
            lab.require(p.returncode == 0, f"{name} rejected the comparison. Run evaluate to inspect.")
            reports.append(lab.parse(p.stdout))
        lab.require(reports[0] == reports[1], "Engines disagree. Preserve this run for inspection.")
        return reports[0]


def freeze(cases, run, dataset_version, metric):
    suite = lab.freeze(load(cases), dataset_version, metric)
    compare(suite, lab.template(suite, probe=True))
    run.mkdir(mode=0o700)
    save(run / "cases.json", suite)
    save(run / "freeze.json", dict(run_id=suite["run_id"], suite_sha256=lab.digest(suite),
                                   design_sha256=lab.design_id(suite)))
    save(run / "template.json", lab.template(suite))
    print("Frozen run", suite["run_id"], "• Record measurements in a copy of template.json.")


def frozen(run):
    lab.require(run.is_dir() and not run.is_symlink(), "Use a real run directory.")
    suite = load(run / "cases.json")
    manifest = load(run / "freeze.json")
    lab.require((run / "cases.json").read_bytes() == lab.encoded(suite)
                and lab.digest(suite) == manifest["suite_sha256"]
                and suite["run_id"] == manifest["run_id"]
                and lab.design_id(suite) == manifest["design_sha256"],
                "Frozen inputs changed. Start a new run.")
    return suite


def score(run, results):
    suite, samples = frozen(run), load(results)
    record = lab.scored(suite, samples, compare(suite, samples))
    save(run / "results.json", samples)
    for name, value in record.items():
        save(run / f"{name}.json", value)
    print("Recorded both engines. Copy ballot.json alone for independent review.")


def checked(run):
    record = {name: load(run / f"{name}.json") for name in ("results", "report", "ballot", "key")}
    lab.checked(frozen(run), **record)
    return record


def review(run, ratings, reviewer):
    record = checked(run)
    result = lab.review(record["report"], record["ballot"], record["key"], load(ratings), reviewer)
    save(run / "review.json", result)
    print(result["reason"], *result["recommended"])


def history(runs):
    baseline, prior, rows, seen = None, {}, [], set()
    for run in runs:
        report = checked(run)["report"]
        if baseline is None:
            baseline = report["design_sha256"]
        lab.require(report["design_sha256"] == baseline and report["run_id"] not in seen,
                    "Use separate runs with the same dataset, configurations and measurements.")
        seen.add(report["run_id"])
        ratings = {}
        if (run / "review.json").exists():
            ratings = load(run / "review.json")
            lab.require(ratings["report_sha256"] == lab.digest(report),
                        "Review belongs to another run.")
        for v in report["variants"]:
            row = lab.history_row(report, v, ratings, prior.get(v["id"]))
            rows.append(row)
            prior[v["id"]] = row
    print(json.dumps(rows, indent=2))


def main():
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="action", required=True)
    for name, args in {"freeze": ["cases", "run"], "score": ["run", "results"],
                       "review": ["run", "ratings", "reviewer"]}.items():
        sub = commands.add_parser(name)
        for arg in args:
            sub.add_argument(arg, type=str if arg == "reviewer" else Path)
        if name == "freeze":
            sub.add_argument("--dataset-version", default="v1")
            sub.add_argument("--metric", action="append", choices=lab.METRICS, default=[])
    commands.add_parser("history").add_argument("runs", type=Path, nargs="+")
    args = vars(parser.parse_args())
    action = args.pop("action")
    try:
        {"freeze": freeze, "score": score, "review": review, "history": history}[action](**args)
    except (ValueError, OSError, TypeError, KeyError, AttributeError, RecursionError, subprocess.TimeoutExpired) as exc:
        parser.error(str(exc))


if __name__ == "__main__":
    main()
