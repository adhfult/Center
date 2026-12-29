"""Validate reviewer trials, changed reads and paired navigation rounds."""
import json
import math
from pathlib import Path
from statistics import median
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "dashboard"))
import navigation_report
import countercheck
from copy import deepcopy
import review_holdout

DATA = ROOT / "target/v03"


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
    first = nav["rounds"][0]
    for i, r in enumerate(nav["rounds"]):
        if (r["hashes"] != first["hashes"] or r["chrome"] != first["chrome"]
                or r["blocks"][0]["cpus"] != first["blocks"][0]["cpus"]):
            raise ValueError("Asset, browser or CPU affinity changed")
        if r["baseline"] != "v022" or r["workers"] != 8 or r["round"] != 1 + i % 2:
            raise ValueError("Unexpected navigation comparison")
    changed, reviewer = {}, {}
    for engine in engines:
        rows = records(f"{engine}-0.jsonl") + records(f"{engine}-3.jsonl")
        reviewer[engine] = paired_review(rows, engine)
        probes = {}
        for mode in ("carton", "bounded"):
            path = DATA / f"{mode}-{engine}.jsonl"
            if path.exists():
                observation, = records(path)
                if observation["engine"] != engine or observation["ms"] < 0:
                    raise ValueError("Invalid regression probe")
                probes[mode] = observation
        reviewer[engine]["carton_regression"] = probes
        trials = records(f"changed-{engine}.log")
        if [r["tasks"] for r in trials] != [2000, 10000]:
            raise ValueError("Expected both workspace sizes")
        for r in trials:
            samples = r["samples"]
            if (r["engine"] != engine or len(samples) != 2 or any(len(s) != 6 for s in samples)
                    or r["median_ms"] != [median(x[0] for x in s) for s in samples]):
                raise ValueError("Incomplete refresh results")
            r["median_bytes"] = [median(x[2] for x in s) for s in samples]
        changed[engine] = trials
    workplace = {}
    for engine in engines:
        path = DATA / f"work-{engine}.json"
        if path.exists():
            row, = records(path)
            if (row["backend"] != engine or row["tasks"] != 200 or row["denied"] != 400
                    or len(row["results"]) != 200 or row["seconds"] <= 0):
                raise ValueError("Incomplete workplace trial")
            workplace[engine] = row
    if workplace and (set(workplace) != set(engines) or
                      workplace["blood"]["results"] != workplace["rust"]["results"]):
        raise ValueError("Workplace outcomes differ")
    return dict(hashes=first["hashes"], navigation=nav, changed=changed, reviewer=reviewer,
                release_pins=review_holdout.V03_RELEASE, workplace=workplace,
                qualified=nav["passed"] and all(v["passed"] and v["cases"][0]["pins"] == review_holdout.V03
                                                 for v in reviewer.values()),
                required_rounds=4, completed_rounds=len(nav["rounds"]))


def paired_review(rows, engine):
    """Compare an advisory human-review rule to unchanged first opinions, preserving all errors."""
    base = review_holdout.score(rows)
    pins = rows[0]["pins"]
    if base["engine"] != engine or pins not in (review_holdout.V03, review_holdout.V03_RELEASE):
        raise ValueError("Unexpected reviewer trial")
    for name in ("advisor.py", "countercheck.py"):
        review_holdout.pinned(review_holdout.HERE / name, review_holdout.V03_RELEASE)
    archive = "v03_first_scan.json"
    initial = json.loads(review_holdout.pinned(review_holdout.ROOT / archive, {
        archive: "6dfa8882173fb8af9699759460d23d445daeeb2126fc2caab17429aa08bbc31c"
    }))
    observations = initial["observations"]
    if (initial["pins"] != review_holdout.V03 or len(observations) != 18 or
            {(o["case"], o["criterion"]) for o in observations} != set((i,j) for i in range(6) for j in range(3))):
        raise ValueError("Invalid first scan")
    original = [[o["case"], o["criterion"]] for o in observations if o["finding"]["status"] == "conflict"]
    cases = json.loads(review_holdout.pinned(review_holdout.ROOT / "v03_cases.json", pins))
    conflicts = json.loads(review_holdout.pinned(review_holdout.ROOT / "v03_conflicts.json", pins))
    flagged = []
    after = deepcopy(rows)
    primary = deepcopy(rows)
    for row in primary:
        for i, j in original:
            if row["case"] == i and row["answers"] and row["answers"][j] == "addressed":
                row["answers"][j] = "unclear"
    for row in after:
        i = row["case"]
        text, *labels = cases[i]
        for j, label in enumerate(labels):
            if countercheck.inspect(text, label)["status"] == "conflict":
                flagged.append([i, j])
                if row["answers"] and row["answers"][j] == "addressed":
                    row["answers"][j] = "unclear"
    score = review_holdout.score(primary)
    positives = lambda r: r["addressed"] - r["false_positive"]
    return dict(cases=rows, first=base, flagged=sorted(original), designated=conflicts,
                regression=dict(flagged=sorted(flagged), score=review_holdout.score(after)),
                detected=sum(c in original for c in conflicts), challenged=score,
                passed=score["passed"] and positives(score) >= positives(base))


if __name__ == "__main__":
    print(json.dumps(report(), allow_nan=False, indent=1))
