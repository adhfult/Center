"""Validate the paired Linux run. Use complete logs, including all slow clicks."""
import hashlib
import json
import math
import sys
from pathlib import Path
from statistics import median

ROOT = Path(__file__).resolve().parents[1]
UNITS = ["driver", "frame", "renderer_cpu", "script", "layout", "style"]


def summarize(logs):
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
    if round_id not in (0, 1, 2):
        raise ValueError("Unknown stress round")
    activity_build = bool(round_id or header.get("compareActivity"))
    prior = "navigation" if activity_build else "software"
    previous = json.loads((ROOT / f"comparison/results/{prior}.json").read_text())
    for asset in ("app.js", "app.css"):
        expected = (previous["hashes"]["current/" + asset] if activity_build
                    else previous["sha256"]["dashboard/public/" + asset])
        if header["hashes"]["baseline/" + asset] != expected:
            raise ValueError(f"Baseline mismatch for {asset}")
        current = (ROOT / "dashboard/public" / asset).read_bytes()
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
    return dict(**header, baseline="5b29865" if activity_build else "cda3173", passed=passed, columns_ms=UNITS,
                summary_ms="median, nearest-rank p95", results=results,
                blocks=[blocks[key] for key in sorted(blocks)])


if __name__ == "__main__":
    report = summarize(sys.argv[1:])
    print(json.dumps(report, separators=(",", ":")).replace("},{", "},\n{"))
