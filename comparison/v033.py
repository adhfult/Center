"""Compare shipped 0.3.2 and current Center. Collection does not read labels."""
import argparse
import hashlib
import json
import random
from statistics import median

from v031_reference import ROOT, install, trial
import navigation_report
from v032_report import consistency

OUT = ROOT / "target/v033"
BASE = ROOT / "target/baseline-v032"
ENGINES = ("blood", "rust")
SUPPORT = {"v033_support.json": "fb5f3272bd551397d603ecaf5a5c1d2d09e8a46651d87d8dd6962da8e4e126fe"}
BUILDS = {"v032": trial.V033_REFERENCE, "v033": trial.V033, "known": trial.V033_KNOWN,
          "followup": trial.V033_PROMPT, "final": trial.V033_RELEASE, "regression": trial.V033_REGRESSION}


def collect(args):
    root, pins = trial.HERE, BUILDS[args.version]
    if args.version == "v032":
        root = BASE
    elif args.version in ("v033", "known"):
        root = ROOT / "target/baseline-v033-first"
    elif args.version == "followup":
        root = ROOT / "target/baseline-v033-prompt"
    else:
        root = ROOT / "target/baseline-v033"
    if root != trial.HERE:
        install(root, pins)
    trial.collect_batch(args.engine, "center-review", 18584, args.first, args.first + 3,
                        pins, root, "v032" if args.version in ("known", "regression") else "v033")


def validate(rows, engine, version):
    expected = list(range(12))
    random.Random(302 if version in ("known", "regression") else 303).shuffle(expected)
    if (len(rows) != 12 or any(type(row) is not dict or row.get("case") != index
            or row.get("engine") != engine or row.get("model") != "center-review"
            or row.get("pins") != BUILDS[version] for row, index in zip(rows, expected))):
        raise ValueError("Unexpected review order, engine, alias or contract")
    if version in ("known", "regression"):
        return trial.score(rows)
    return check_citations(rows, "v033", SUPPORT, trial.V033)


def check_citations(rows, suite, support_pins, pins):
    score = trial.score([{k:v for k,v in row.items() if k != "passages"} for row in rows])
    support = json.loads(trial.pinned(trial.ROOT / f"{suite}_support.json", support_pins))
    labels = json.loads(trial.pinned(trial.ROOT / f"{suite}_labels.json", pins))
    if len(support) != len(labels) or any(
            type(lines) is not list or len(lines) != 3 or any(
                (type(pos) is not int or not 1 <= pos <= 64) if status == "a" else pos is not None
                for status, pos in zip(key, lines)) for key, lines in zip(labels, support)):
        raise ValueError("Inconsistent evidence key")
    wrong = []
    for row in rows:
        refs = row.get("passages")
        if type(refs) is not list or len(refs) != 3:
            raise ValueError("Missing evidence positions")
        for j, (answer, pos) in enumerate(zip(row["answers"] or [None]*3, refs)):
            if answer == "addressed":
                if type(pos) is not int or not 0 <= pos <= 64:
                    raise ValueError("Invalid evidence position")
                if pos != support[row["case"]][j]:
                    wrong.append([row["case"], j])
            elif pos is not None:
                raise ValueError("Unexpected positive citation")
    score["wrong_citations"] = wrong
    score["passed"] = score["passed"] and not wrong
    return score


def load(engine, version, out=OUT):
    rows = []
    for first in range(0, 12, 3):
        log = out / f"{version}-{engine}-{first}"
        runtime = log.with_suffix(".server").read_text().splitlines()
        if (not any(line.endswith("n_threads = 1") for line in runtime)
                or not any("n_slots = 1, n_ctx_slot = 4096," in line for line in runtime)):
            raise ValueError("Expected a single-thread, single-slot model with 4096 context")
        lines = log.with_suffix(".jsonl").read_text().splitlines()
        if len(lines) != 3:
            raise ValueError("Incomplete review batch")
        rows.extend(json.loads(line, object_pairs_hook=trial.unique) for line in lines)
    return rows


def lost_support(before, after, suite="v033", pins=trial.V033):
    labels = json.loads(trial.pinned(trial.ROOT / f"{suite}_labels.json", pins))

    def supported(rows):
        return {(row["case"], j) for row in rows for j, a in enumerate(row["answers"] or [])
                if a == "addressed" and labels[row["case"]][j] == "a"}

    return sorted(supported(before) - supported(after))


def paired(engine, before, after):
    previous = validate(before, engine, "v032")
    score = validate(after, engine, "v033")
    lost = lost_support(before, after)
    return dict(previous=previous, score=score, lost_support=lost, threads=[1, 1],
                median_ms=[median(r["ms"] for r in batch) for batch in (before, after)],
                reference=before, current=after,
                passed=score["passed"] and not lost and not previous["failed"])


def report():
    native = json.loads((ROOT / "comparison/results/v02-native.json").read_bytes())
    previous = json.loads((ROOT / "comparison/results/v032.json").read_bytes())
    for engine, binary in (("blood", "center-blood"), ("rust", "center")):
        if hashlib.sha256((ROOT / "target/release" / binary).read_bytes()).hexdigest() != native["binary_sha256"][engine]:
            raise ValueError("Native release changed")
    for name in trial.MODULES:
        trial.pinned(ROOT / "target/baseline-v033" / name, trial.V033_RELEASE)
        trial.pinned(ROOT / "target/baseline-v033-first" / name, trial.V033)
        trial.pinned(ROOT / "target/baseline-v033-prompt" / name, trial.V033_PROMPT)
        trial.pinned(BASE / name, previous["release_pins"])
        trial.pinned(BASE / name, trial.V033_REFERENCE)
    nav = navigation_report.qualification(
        [OUT / f"nav-{r}-{e}.log" for r in range(1, 5) for e in ENGINES], assets=ROOT / "target/baseline-v033")
    if any(r["baseline"] != "v032" or r["workers"] != 8 for r in nav["rounds"]):
        raise ValueError("Wrong navigation comparison")
    model = previous["inference_sha256"]
    if (OUT / "inference.sha256").read_text().splitlines() != [model["server"], model["gguf"]]:
        raise ValueError("Model or server changed")
    reviews = {e: paired(e, load(e, "v032"), load(e, "v033")) for e in ENGINES}
    known = {}
    for e in ENGINES:
        rows = load(e, "known")
        known[e] = dict(score=validate(rows, e, "known"), rows=rows, threads=1,
                        median_ms=median(r["ms"] for r in rows))
    followup = {}
    for e in ENGINES:
        followup[e] = {}
        for version in ("followup", "final", "regression"):
            rows = load(e, version)
            followup[e][version] = dict(score=validate(rows, e, version), rows=rows,
                                        median_ms=median(r["ms"] for r in rows))
            if version != "regression":
                followup[e][version]["lost_support"] = lost_support(reviews[e]["reference"], rows)
    agreement = {k: consistency(reviews, k) for k in ("reference", "current")}
    for version in ("followup", "final", "regression"):
        agreement[version] = consistency({e: followup[e][version] for e in ENGINES}, "rows")
    return dict(navigation=nav, hashes=nav["rounds"][0]["hashes"], reviewer=reviews,
                inference_sha256=model, release_pins={**trial.V033_RELEASE, **SUPPORT},
                followup=followup, known=known, consistency=agreement,
                qualified=nav["passed"] and all(not agreement[k]["differences"]
                    for k in ("current", "final", "regression")) and
                all(reviews[e]["passed"] and known[e]["score"]["passed"] and
                    not followup[e]["final"]["lost_support"] and
                    all(followup[e][key]["score"]["passed"] for key in ("final", "regression")) for e in ENGINES))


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
