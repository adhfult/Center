"""Matched 0.3.3/0.3.4 comparison. Only score after collection has closed."""
import argparse
import hashlib
import json
import random
from statistics import median

from v031_reference import ROOT, install, trial
from v032_report import consistency
from v033 import ENGINES, check_citations, load, lost_support, SUPPORT as OLD_SUPPORT
import navigation_report

OUT = ROOT / "target/v034"
BASE = ROOT / "target/baseline-v033"
SUPPORT = {"v034_support.json": "eb7d39dc004f03454fb7b19ffde8c47bd50e7710b37d10fb01087409bd56d2be"}
BUILDS = {"v033": trial.V034_REFERENCE, "v034": trial.V034, "known": trial.V034_KNOWN,
          "final": trial.V034_RELEASE, "regression": trial.V034_REGRESSION}
FIRST = ROOT / "target/baseline-v034-first"
RELEASE = ROOT / "target/baseline-v034"
PRIOR_CASES = ("known", "regression")


def collect(args):
    pins = BUILDS[args.version]
    root = RELEASE
    if args.version == "v033":
        root = BASE
    elif args.version in ("v034", "known"):
        root = FIRST
    if root != trial.HERE:
        install(root, pins)
    trial.collect_batch(args.engine, "center-review", 18584, args.first, args.first + 3,
                        pins, root, "v033" if args.version in PRIOR_CASES else "v034")


def validate(rows, engine, version):
    known = version in PRIOR_CASES
    expected = list(range(12))
    random.Random(303 if known else 304).shuffle(expected)
    if len(rows) != len(expected) or any(
            type(row) is not dict or row.get("case") != i or row.get("engine") != engine
            or row.get("model") != "center-review" or row.get("pins") != BUILDS[version]
            for row, i in zip(rows, expected)):
        raise ValueError("Unexpected review order, engine, alias or contract")
    if known:
        return check_citations(rows, "v033", OLD_SUPPORT, trial.V033)
    return check_citations(rows, "v034", SUPPORT, trial.V034)


def compare(engine, before, after):
    previous = validate(before, engine, "v033")
    score = validate(after, engine, "v034")
    lost = lost_support(before, after, "v034", trial.V034)
    return dict(previous=previous, score=score, lost_support=lost,
                reference=before, current=after, threads=[1, 1],
                median_ms=[median(r["ms"] for r in batch) for batch in (before, after)],
                passed=score["passed"] and not lost and not previous["failed"])


def reviews():
    # Require all 48 blind responses before reading either key.
    batches = {e: [load(e, v, OUT) for v in ("v033", "v034")] for e in ENGINES}
    return {e: compare(e, *batches[e]) for e in ENGINES}


def report():
    native = json.loads((ROOT / "comparison/results/v02-native.json").read_bytes())
    previous = json.loads((ROOT / "comparison/results/v033.json").read_bytes())
    for engine, binary in (("blood", "center-blood"), ("rust", "center")):
        path = ROOT / "target/release" / binary
        if hashlib.sha256(path.read_bytes()).hexdigest() != native["binary_sha256"][engine]:
            raise ValueError("Native release changed")
    for name in trial.MODULES:
        trial.pinned(RELEASE / name, trial.V034_RELEASE)
        trial.pinned(FIRST / name, trial.V034)
        trial.pinned(BASE / name, previous["release_pins"])
        trial.pinned(BASE / name, trial.V034_REFERENCE)
    def navigation(directory, previous_run=None):
        nav = navigation_report.qualification(
            [directory / f"nav-{n}-{e}.log" for n in range(1, 5) for e in ENGINES],
            previous=previous_run, assets=RELEASE)
        if any(r["baseline"] != "v033" or r["workers"] != 8 for r in nav["rounds"]):
            raise ValueError("Wrong navigation comparison")
        return nav

    nav = navigation(OUT)
    repeat = navigation(OUT / "repeat", nav)
    model = previous["inference_sha256"]
    if (OUT / "inference.sha256").read_text().splitlines() != [model["server"], model["gguf"]]:
        raise ValueError("Model or server changed")
    results = reviews()
    # Disclosed repeats can disqualify a build but never repair a blind score.
    agreement = {k: consistency(results, k) for k in ("reference", "current")}
    checks = {}
    passed = all(results[e]["passed"] for e in ENGINES)
    for version in ("known", "final", "regression"):
        checks[version] = {}
        for engine in ENGINES:
            rows = load(engine, version, OUT)
            score = validate(rows, engine, version)
            if version in PRIOR_CASES:
                lost = lost_support(previous["followup"][engine]["final"]["rows"], rows)
            else:
                lost = lost_support(results[engine]["reference"], rows, "v034", trial.V034)
            checks[version][engine] = dict(score=score, rows=rows, lost_support=lost,
                                            median_ms=median(row["ms"] for row in rows))
            passed = passed and score["passed"] and not lost
        agreement[version] = consistency(checks[version], "rows")
    return dict(navigation=nav, repeat=repeat, hashes=nav["rounds"][0]["hashes"], reviewer=results,
                release_pins={**trial.V034_RELEASE, **SUPPORT}, inference_sha256=model,
                known=checks.pop("known"), disclosed=checks, consistency=agreement,
                native_sha256=native["binary_sha256"],
                qualified=nav["passed"] and repeat["passed"] and passed
                and all(a["differences"] == 0 for a in agreement.values()))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    commands = parser.add_subparsers(dest="command", required=True)
    batch = commands.add_parser("collect")
    batch.add_argument("engine", choices=ENGINES)
    batch.add_argument("version", choices=BUILDS)
    batch.add_argument("first", type=int, choices=(0, 3, 6, 9))
    batch.add_argument("--send-synthetic", action="store_true", required=True)
    commands.add_parser("report")
    args = parser.parse_args()
    if args.command == "collect":
        collect(args)
    else:
        print(json.dumps(report(), indent=1, allow_nan=False))
