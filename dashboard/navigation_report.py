"""Validate the paired Linux run. Use complete logs, including all slow clicks."""
import hashlib
import json
import math
import sys
from pathlib import Path
from statistics import median

ROOT = Path(__file__).resolve().parents[1]
UNITS = ["driver", "frame", "renderer_cpu", "script", "layout", "style"]


def summarize(logs, *, assets=None):
    blocks = {}
    header = None
    for path in logs:
        meta, *rows = map(json.loads, Path(path).read_text().splitlines())
        engine = meta.pop("backend")
        if header is None:
            header = meta
        if meta != header:
            raise ValueError("Build or browser changed")
        for row in rows:
            key = row["backend"], row["block"], row["activity"]
            if not math.isfinite(row["busy"]) or not 0 <= row["busy"] <= 100:
                raise ValueError(f"Invalid CPU usage in {key}")
            if row["backend"] != engine or key in blocks:
                raise ValueError(f"Inconsistent or duplicate block {key}")
            if len(row["observations"]) != 10 or not all(
                len(sample) == len(UNITS) and all(math.isfinite(n) and n >= 0 for n in sample)
                and min(sample[:3]) > 0 for sample in row["observations"]
            ):
                raise ValueError(f"Invalid sample in {key}")
            blocks[key] = row
    if len(blocks) != 40 or len({row["cpus"] for row in blocks.values()}) != 1:
        raise ValueError("Need 40 complete blocks with the same CPU affinity")
    round_id = header.get("round", 0)
    if type(round_id) is not int or round_id not in (0, 1, 2):
        raise ValueError("Unknown stress round")
    activity_build = bool(round_id or header.get("compareActivity"))
    qualify = header.get("qualify", False)
    if type(qualify) is not bool or (qualify and (
            not round_id or header.get("compareActivity") is not True)):
        raise ValueError("Invalid qualification header")
    prior = "activity-1" if qualify else "navigation" if activity_build else "software"
    previous = json.loads((ROOT / f"comparison/results/{prior}.json").read_text())
    if header.get("release") is not None:
        if not qualify or header["release"] not in ("521d490", "v02", "v021", "v022", "v03", "v031", "v032", "v033", "v034"):
            raise ValueError("Unknown comparison release")
        if header["release"] in ("v02", "v021", "v022", "v03", "v031", "v032", "v033", "v034"):
            if header.get("workers") not in (8, 12):
                raise ValueError("Unknown worker count")
            for row in blocks.values():
                if header["release"] == "v034":
                    samples = row.get("schedulerMs", [])
                    if len(samples) != 10 or any(
                            len(s) != 6 or any(type(x) not in (int, float) or not math.isfinite(x)
                                              or x < 0 for x in s) for s in samples):
                        raise ValueError("Invalid scheduling measurements")
                traces = row.get("traces", [])
                if len(traces) != 10 or any(len(t) != 2 or not all(map(math.isfinite, t))
                                             for t in traces):
                    raise ValueError("Missing dispatch traces")
            previous = json.loads((ROOT / "comparison/results" / (header["release"] + ".json")).read_text())
        else:
            previous = json.loads((ROOT / "comparison/results/response.json").read_text())["rounds"][0]
    for asset in ("app.js", "app.css"):
        expected = (previous["hashes"]["current/" + asset] if activity_build
                    else previous["sha256"]["dashboard/public/" + asset])
        if header["hashes"]["baseline/" + asset] != expected:
            raise ValueError(f"Baseline mismatch for {asset}")
        current = ((assets or ROOT / "dashboard/public") / asset).read_bytes()
        if header["hashes"]["current/" + asset] != hashlib.sha256(current).hexdigest():
            raise ValueError(f"Rebuild mismatch for {asset}")

    passed = min(row["busy"] for row in blocks.values()) >= 90
    results = []
    for engine in ("blood", "rust"):
        for activity in (False, True):
            pairs = {"baseline": [], "current": []}
            for block in range(10):
                row = blocks[engine, block, activity]
                baseline = (block + int(round_id == 2)) % 2 == (0 if engine == "blood" else 1)
                if row["version"] != ("baseline" if baseline else "current"):
                    raise ValueError("Unexpected frontend order")
                pairs[row["version"]].extend(row["observations"])
            for version, samples in pairs.items():
                metrics = {}
                for key, values in zip(UNITS, zip(*samples)):
                    p95 = sorted(values)[math.ceil(.95 * len(values)) - 1]
                    metrics[key] = [round(median(values), 2), p95]
                    if version == "current" and key in ("driver", "frame") and p95 >= 500:
                        passed = False
                results.append(dict(backend=engine, activity=activity, version=version, **metrics))
    return dict(**header, baseline=header.get("release", "e99402f") if qualify else "5b29865" if activity_build else "cda3173", passed=passed, columns_ms=UNITS,
                summary_ms="median, nearest-rank p95", results=results,
                blocks=[blocks[key] for key in sorted(blocks)])


def qualification(logs, *, assets=None, previous=None):
    """Keep each heavy run independently accountable, including tail misses."""
    if len(logs) != 8:
        raise ValueError("Supply four consecutive pairs of complete engine logs")
    rounds = [summarize(logs[i:i+2], assets=assets) for i in range(0, 8, 2)]
    common = None
    seen = set()
    prior = previous["rounds"] if previous is not None else []
    for i, report in enumerate(prior + rounds):
        if not report.get("qualify") or report["round"] != i % 2 + 1:
            raise ValueError("Expected qualifying rounds in order 1, 2, 1, 2")
        settings = report["chrome"], report["hashes"], report["blocks"][0]["cpus"], report.get("workers")
        if common is not None and settings != common:
            raise ValueError("Chrome, builds or CPU affinity changed between rounds")
        common = settings
        for engine in ("blood", "rust"):
            samples = [block["observations"] for block in report["blocks"]
                       if block["backend"] == engine]
            key = engine, json.dumps(samples)
            if key in seen:
                raise ValueError("Repeated engine measurements cannot confirm a result")
            seen.add(key)
    return dict(passed=all(r["passed"] for r in rounds), rounds=rounds)


if __name__ == "__main__":
    report = (qualification(sys.argv[2:]) if sys.argv[1:2] == ["--qualify"]
              else summarize(sys.argv[1:]))
    print(json.dumps(report, separators=(",", ":")).replace("},{", "},\n{"))
