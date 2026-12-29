"""Validate reviewer trials, changed reads and paired navigation rounds."""
import json
import math
from pathlib import Path
from statistics import median
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "dashboard"))
import navigation_report
import review_holdout

DATA = ROOT / "target/v022"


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
        if r["baseline"] != "v021" or r["workers"] != 8 or r["round"] != 1 + i % 2:
            raise ValueError("Unexpected navigation comparison")
    changed, reviewer, initial = {}, {}, {}
    for engine in engines:
        for prefix, pins, result in [("", review_holdout.INDEPENDENT, initial),
                                     ("fresh-", review_holdout.FRESH, reviewer)]:
            if not prefix and not (DATA / "blood-0.jsonl").exists():
                # The first implementation is retired. Preserve its evidence on reruns.
                archive = json.loads((ROOT / "comparison/results/v022.json").read_bytes())
                rows = archive["first_trial"][engine]["cases"]
            else:
                rows = records(f"{prefix}{engine}-0.jsonl") + records(f"{prefix}{engine}-3.jsonl")
            score = review_holdout.score(rows)
            if score["engine"] != engine or rows[0]["pins"] != pins:
                raise ValueError("Unexpected reviewer trial")
            result[engine] = dict(cases=rows, score=score)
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
    followup = DATA / "interrupted-blood.jsonl"
    if followup.is_file():
        # Keep the primary score and all failed calls intact. This cannot qualify the build.
        replacement = records(followup)
        primary = reviewer["blood"]["cases"]
        if ([r["case"] for r in replacement] != [4, 5]
                or [r["error"] for r in primary[4:]] != [502, 503]):
            raise ValueError("Unexpected supplemental observations")
        reviewer["blood"]["supplement"] = dict(
            cases=replacement, score=review_holdout.score(primary[:4] + replacement))
    return dict(hashes=nav["rounds"][0]["hashes"], navigation=nav, changed=changed, reviewer=reviewer,
                first_trial=initial, qualified=nav["passed"] and all(v["score"]["passed"] for v in reviewer.values()),
                required_rounds=4, completed_rounds=len(nav["rounds"]))


if __name__ == "__main__":
    print(json.dumps(report(), allow_nan=False, indent=1))
