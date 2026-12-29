"""Validate 0.2.1 trial logs before reporting. Never exclude a slow observation."""
import json
import math
from pathlib import Path
from statistics import median
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "dashboard"))
import navigation_report
import review_holdout

DATA = ROOT / "target/v021"
ENGINES = ("blood", "rust")


def records(name):
    return [json.loads(row, object_pairs_hook=review_holdout.unique)
            for row in (DATA / name).read_text().splitlines()]


def navigation(workers, suffix=""):
    folder = DATA / f"nav-{workers}{suffix}"
    trials = navigation_report.qualification(
        [folder / f"{r}-{engine}.log" for r in range(1, 5) for engine in ENGINES])
    start = float((folder / "start-load").read_text())
    if not math.isfinite(start) or start < 0:
        raise ValueError("Invalid starting load")
    trials.update(start_load=start, busy_start=start > 12.46, workers=workers)
    if any(r.get("workers") != workers or r["baseline"] != "v02" for r in trials["rounds"]):
        raise ValueError("Unexpected worker count or build")
    interruptions = sorted(folder.glob("interrupted-*.log"))
    if interruptions:
        trials["interrupted"] = {p.name: records(f"{folder.name}/{p.name}") for p in interruptions}
    cells = {}
    for engine in ENGINES:
        for activity in (False, True):
            for build in ("baseline", "current"):
                values = []
                for number, r in enumerate(trials["rounds"], 1):
                    for row in r["blocks"]:
                        if (row["backend"], row["activity"], row["version"]) != (engine, activity, build):
                            continue
                        for index, (times, trace) in enumerate(zip(row["observations"], row["traces"], strict=True)):
                            values.append(dict(round=number, block=row["block"], index=index, driver=times[0],
                                               frame=times[1], cpu=times[2], dispatch=trace[0], ready=trace[1]))
                if len(values) != 200:
                    raise ValueError("Incomplete measurement cell")
                metrics = {key: sorted(v[key] for v in values)[189]
                           for key in ("driver", "frame", "cpu", "dispatch", "ready")}
                cells[f"{engine}-{'open' if activity else 'closed'}-{build}"] = dict(
                    p95_ms=metrics, median_cpu_ms=median(v["cpu"] for v in values),
                    late=sum(v["driver"] >= 500 for v in values), worst=max(values, key=lambda v: v["driver"]))
    trials["pooled"] = cells
    return trials


def partial(workers, reason, suffix=""):
    """Archive interrupted evidence separately. It never satisfies a qualification."""
    folder = DATA / f"nav-{workers}{suffix}"
    logs = {}
    for path in sorted(folder.glob("*.log")):
        logs[path.name] = records(f"{folder.name}/{path.name}")
    return dict(workers=workers, start_load=float((folder / "start-load").read_text()),
                passed=False, incomplete=reason, logs=logs)


def report(incomplete=None):
    evaluation, changed = {}, {}
    for engine in ENGINES:
        rows = records(f"ratings-{engine}-0.log") + records(f"ratings-{engine}-3.log")
        score = review_holdout.score(rows)
        if score["engine"] != engine:
            raise ValueError("Mislabeled reviewer")
        evaluation[engine] = dict(score=score, cases=rows)
        pairs = records(f"changed-{engine}.log")
        if [r["tasks"] for r in pairs] != [2000, 10000]:
            raise ValueError("Missing changed-store workload")
        for row in pairs:
            if (row["engine"] != engine or len(row["samples"]) != 2
                    or any(len(s) != 6 for s in row["samples"])
                    or row["median_ms"] != [median(x[0] for x in s) for s in row["samples"]]):
                raise ValueError("Unexpected changed-store results")
        changed[engine] = pairs
    forecast = json.loads((DATA / "forecast.json").read_bytes())
    if [r["engine"] for r in forecast] != list(ENGINES) or forecast[0]["cases"] != forecast[1]["cases"]:
        raise ValueError("Forecast engines disagree")
    series = [navigation(8), partial(12, incomplete) if incomplete else navigation(12)]
    if (DATA / "nav-8-quiet/qualification.json").is_file():
        quiet = navigation(8, "-quiet")
        if quiet["busy_start"]:
            raise ValueError("Quiet comparison started above the load threshold")
        quiet["quiet_repeat"] = True
        series.append(quiet)
    elif (DATA / "nav-8-quiet/start-load").is_file():
        quiet = partial(8, "No completed four-round qualification", "-quiet")
        quiet["quiet_repeat"] = True
        quiet["completed_pairs"] = [
            navigation_report.summarize([DATA / f"nav-8-quiet/{n}-{e}.log" for e in ENGINES])
            for n in range(1, 5) if (DATA / f"nav-8-quiet/{n}.json").is_file()
        ]
        series.append(quiet)
    hashes = series[0]["rounds"][0]["hashes"]
    if any(s["rounds"][0]["hashes"] != hashes for s in series if "rounds" in s):
        raise ValueError("Build changed across series")
    return dict(hashes=hashes, series=series, reviewer=evaluation,
                changed=changed, forecast=forecast,
                passed=any(s.get("quiet_repeat") for s in series)
                and all(s["passed"] for s in series)
                and all(r["score"]["passed"] for r in evaluation.values()))


if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser()
    parser.add_argument("--incomplete-12", help="Archive a failed higher-load run with its reason")
    args = parser.parse_args()
    print(json.dumps(report(args.incomplete_12), separators=(",", ":"), allow_nan=False).replace("},{", "},\n{"))
