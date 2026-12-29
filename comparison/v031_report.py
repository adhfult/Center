"""Validate reviewer trials, changed reads and paired navigation rounds."""
import hashlib
import json
import math
from pathlib import Path
from statistics import median
import random
import sys
from types import ModuleType

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "dashboard"))
import navigation_report
import review_holdout

DATA = ROOT / "target/v031"


def records(path):
    return [json.loads(row, object_pairs_hook=review_holdout.unique)
            for row in (DATA / path).read_text().splitlines()]


def report():
    engines = ("blood", "rust")
    logs = [DATA / f"nav-{e}.log" for e in engines]
    start = float((DATA / "nav-start").read_text())
    if not math.isfinite(start) or start < 0:
        raise ValueError("Invalid load measurement")
    if (DATA / "qualification.json").is_file():
        logs += [DATA / f"nav-{r}-{e}.log" for r in (2, 3, 4) for e in engines]
        nav = navigation_report.qualification(logs)
    else:
        nav = dict(passed=False, rounds=[navigation_report.summarize(logs)])
        for n in (2, 3, 4):
            if not (DATA / f"nav-{n}.json").is_file():
                break
            pair = [DATA / f"nav-{n}-{e}.log" for e in engines]
            nav["rounds"].append(navigation_report.summarize(pair))
            logs.extend(pair)
        nav["partial"] = {p.name: records(p.name) for p in sorted(DATA.glob("nav-[234]-*.log"))
                          if p not in logs}
    nav["start_load"] = start
    if (DATA / "interrupted-4-blood.log").exists():
        nav["interrupted"] = records("interrupted-4-blood.log")
    first = nav["rounds"][0]
    for i, r in enumerate(nav["rounds"]):
        if (r["hashes"] != first["hashes"] or r["chrome"] != first["chrome"]
                or r["blocks"][0]["cpus"] != first["blocks"][0]["cpus"]):
            raise ValueError("Asset, browser or CPU affinity changed")
        if r["baseline"] != "v03" or r["workers"] != 8 or r["round"] != 1 + i % 2:
            raise ValueError("Unexpected navigation comparison")
    changed, reviewer, heavy, control = {}, {}, {}, {}
    for engine in engines:
        def batches(prefix):
            return records(f"{prefix}{engine}-0.jsonl") + records(f"{prefix}{engine}-3.jsonl")
        reviewer[engine] = paired_review(batches("v03-"), batches(""), engine)
        regression = batches("regression-")
        reviewer[engine]["regression"] = regression_review(regression, reviewer[engine]["cases"])
        if (DATA / f"retry-{engine}.jsonl").exists():
            followup = records(f"retry-{engine}.jsonl")
            regression = reviewer[engine]["regression"]
            originals = regression["cases"]
            failed = [r["case"] for r in originals if r["error"] == 504]
            if [r["case"] for r in followup] != failed:
                raise ValueError("Only previously timed-out requests may be replayed")
            # Validate shape, engine, inputs and model. Never substitute a retry into scoring.
            for row in followup:
                review_holdout.score([row if old["case"] == row["case"] else old for old in originals])
            regression["separate_replays"] = followup
        changed[engine] = refresh_trials(engine, records(f"changed-{engine}.log"))
        if (DATA / f"heavy-{engine}.log").exists():
            heavy[engine] = refresh_trials(engine, records(f"heavy-{engine}.log"))
        if (DATA / f"control-{engine}.log").exists():
            control[engine] = refresh_trials(engine, records(f"control-{engine}.log"))
    if control and set(control) != set(engines):
        raise ValueError("Incomplete control comparison")
    if heavy and set(heavy) != set(engines):
        raise ValueError("Incomplete loaded comparison")
    if reviewer["blood"]["score"]["model"] != reviewer["rust"]["score"]["model"]:
        raise ValueError("Both engines must use the same reviewer alias")
    workplace = {}
    for engine in engines:
        path = DATA / f"work-{engine}.json"
        if path.exists():
            row, = records(path)
            if (row["backend"] != engine or row["tasks"] != 200 or row["denied"] != 400
                    or len(row["results"]) != 200 or row["seconds"] <= 0):
                raise ValueError("Incomplete workplace trial")
            workplace[engine] = row
    if (set(workplace) != set(engines) or
                      workplace["blood"]["results"] != workplace["rust"]["results"]):
        raise ValueError("Workplace outcomes differ")
    inference = DATA / "inference.sha256"
    digests = inference.read_text().splitlines() if inference.exists() else []
    if digests and (len(digests) != 2 or any(len(d) != 64 or len(bytes.fromhex(d)) != 32 for d in digests)):
        raise ValueError("Invalid server or model identity")
    return dict(inference_sha256=dict(zip(("server", "gguf"), digests)), scanner=scanner_results(),
                hashes=first["hashes"], navigation=nav, changed=changed, heavy=heavy,
                control=control, reviewer=reviewer,
                release_pins=review_holdout.V031_RELEASE, workplace=workplace,
                qualified=nav["passed"] and all(v["passed"] and v["regression"]["passed"]
                                                  for v in reviewer.values()),
                required_rounds=4, completed_rounds=len(nav["rounds"]))


def scanner_results():
    """Run the two offline scanners separately from scoring the first model opinions."""
    trial = review_holdout
    cases = json.loads(trial.pinned(trial.ROOT / "v031_cases.json", trial.V031))
    expected = json.loads(trial.pinned(trial.ROOT / "v031_conflicts.json", trial.V031))
    results = {}
    for name, root, pins in (("previous", ROOT / "target/baseline-v03", trial.V031_REFERENCE),
                             ("initial", ROOT / "target/baseline-v031", trial.V031),
                             ("release", trial.HERE, trial.V031_RELEASE)):
        scanner = ModuleType("scanner")
        path = root / "countercheck.py"
        exec(compile(trial.pinned(path, pins), str(path), "exec"), scanner.__dict__)
        flagged = [[i, j] for i, (text, *labels) in enumerate(cases)
                   for j, label in enumerate(labels) if scanner.inspect(text, label)["status"] == "conflict"]
        results[name] = dict(flagged=flagged, detected=sum(pair in expected for pair in flagged),
                             other_flags=[pair for pair in flagged if pair not in expected])
    return dict(designated=expected, **results)


def refresh_trials(engine, trials):
    hashes = ["90a4c63c3592e09d1cb920188b3f1171b1c5617bcf39781686a5de7f797cdf68",
              hashlib.sha256((ROOT / "dashboard/server.py").read_bytes()).hexdigest()]
    if [r["tasks"] for r in trials] != [2000, 10000]:
        raise ValueError("Expected both workspace sizes")
    for r in trials:
        samples = r["samples"]
        if (r.get("baseline") != "v03" or r.get("adapters") != hashes
                or r["engine"] != engine or len(samples) != 2 or any(len(s) != 6 for s in samples)
                or any(len(m) != 3 or type(m[2]) is not int or not 0 < m[1] <= m[0]
                       or any(type(x) not in (int, float) or not math.isfinite(x) or x <= 0 for x in m)
                       for s in samples for m in s)
                or r["median_ms"] != [median(x[0] for x in s) for s in samples]):
            raise ValueError("Incomplete or mismatched refresh results")
        r["median_bytes"] = [median(x[2] for x in s) for s in samples]
    return trials


def regression_review(data, initial):
    # Known examples cannot rescue a failed blind run.
    trial = review_holdout
    if (len(data) != 6 or any(r["case"] != first["case"] or r["pins"] != trial.V031_RELEASE
                             or r["engine"] != first["engine"] or r["model"] != first["model"]
                             for r, first in zip(data, initial, strict=True))):
        raise ValueError("Mismatched regression")
    for name in ("advisor.py", "reviews.py", "countercheck.py"):
        trial.pinned(trial.HERE / name, trial.V031_RELEASE)
    score = trial.score(data)
    key = json.loads(trial.pinned(trial.ROOT / "v031_labels.json", trial.V031_RELEASE))
    lost = sorted(supported(initial, key) - supported(data, key))
    return dict(cases=data, score=score, lost_support=lost, passed=score["passed"] and not lost)


def supported(data, key):
    return {(r["case"], j) for r in data for j, a in enumerate(r["answers"] or [])
            if a == "addressed" and key[r["case"]][j] == "a"}


def paired_review(reference, rows, engine):
    trial = review_holdout
    expected = list(range(6))
    random.Random(301).shuffle(expected)
    for data, pins in ((reference, trial.V031_REFERENCE), (rows, trial.V031)):
        if (len(data) != 6 or [r["case"] for r in data] != expected
                or any(r["engine"] != engine or r["pins"] != pins for r in data)):
            raise ValueError("Unexpected engine, release, case order or incomplete trial")
    if reference[0]["model"] != rows[0]["model"]:
        raise ValueError("Reviewer alias changed")
    for name in ("advisor.py", "reviews.py", "countercheck.py"):
        trial.pinned(ROOT / "target/baseline-v031" / name, trial.V031)
        trial.pinned(ROOT / "target/baseline-v03" / name, trial.V031_REFERENCE)
    old = trial.score(reference)
    new = trial.score(rows)
    key = json.loads(trial.pinned(trial.ROOT / "v031_labels.json", trial.V031))
    conflicts = json.loads(trial.pinned(trial.ROOT / "v031_conflicts.json", trial.V031))
    if (len(conflicts) != 2 or len(set(map(tuple, conflicts))) != 2
            or any(type(i) is not int or type(j) is not int or not 0 <= i < 6 or not 0 <= j < 3
                   or key[i][j] != "u" for i, j in conflicts)):
        raise ValueError("Expected two designated contradictions")

    def conflict_count(data):
        return sum(a == "unclear" and [r["case"], j] in conflicts for r in data
                   for j, a in enumerate(r["answers"] or []))

    lost = sorted(supported(reference, key) - supported(rows, key))
    return dict(previous_cases=reference, cases=rows, previous=old, score=new,
                previous_unclear_on_conflicts=conflict_count(reference), unclear_on_conflicts=conflict_count(rows),
                lost_support=lost, passed=new["passed"] and not lost and old["failed"] == 0)


if __name__ == "__main__":
    print(json.dumps(report(), allow_nan=False, indent=1))
