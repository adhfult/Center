"""Grade all first attempts and validate the four original navigation rounds."""
import hashlib
import json
from pathlib import Path
import random
import re
from statistics import median
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "dashboard"))
import navigation_report
import review_holdout as trial

OUT = ROOT / "target/v032"


def paired(engine, before, after, *, known=False):
    order = list(range(12))
    random.Random(302).shuffle(order)
    for rows, pins in [(before, trial.V032_REFERENCE), (after, trial.V032_RELEASE if known else trial.V032)]:
        if ([row["case"] for row in rows] != order or
                any(row["engine"] != engine or row["pins"] != pins or row["model"] != "center-review"
                    for row in rows)):
            raise ValueError("Unexpected trial build, order, alias or engine")
    previous = trial.score(before)
    current = trial.score(after)
    key = json.loads(trial.pinned(trial.ROOT / "v032_labels.json", trial.V032))

    def positives(rows):
        return {(row["case"], j) for row in rows for j, rating in enumerate(row["answers"] or [])
                if rating == "addressed" and key[row["case"]][j] == "a"}

    lost = sorted(positives(before) - positives(after))
    return dict(previous=previous, score=current, lost_support=lost,
                threads=[4, 1 if known else 4], known_cases=known,
                median_ms=[median(r["ms"] for r in rows) for rows in (before, after)],
                reference=before, current=after,
                passed=current["passed"] and not lost and not previous["failed"])


def load(engine, version):
    rows = []
    for start in range(0, 12, 3):
        lines = (OUT / f"{version}-{engine}-{start}.jsonl").read_text().splitlines()
        if len(lines) != 3:
            raise ValueError("Missing or extra model request")
        rows.extend(json.loads(line, object_pairs_hook=trial.unique) for line in lines)
    return rows


def generated_tokens(engine, version):
    counts = []
    for start in range(0, 12, 3):
        raw = (OUT / f"{version}-{engine}-{start}.server").read_text()
        # Exclude prompt evaluation. Never infer a token count for a timeout.
        batch = re.findall(r"\|\s+eval time\s*=\s*[\d.]+ ms /\s*(\d+) tokens", raw)
        if len(batch) != 3:
            return None
        counts.extend(map(int, batch))
    return counts


def pressure(engine, rows, *, single=False):
    pins = trial.V032_RELEASE_KNOWN if single else trial.V032_KNOWN
    order = list(range(6))
    random.Random(301).shuffle(order)
    expected = order[4:6 if engine == "blood" else 5]
    key = json.loads(trial.pinned(trial.ROOT / "v031_labels.json", pins))
    trial.pinned(trial.ROOT / "v031_cases.json", pins)
    fields = {"engine", "model", "case", "answers", "error", "ms", "pins"}
    if any(type(row) is not dict or row.keys() != fields for row in rows):
        raise ValueError("Invalid replay fields")
    if [r["case"] for r in rows] != expected:
        raise ValueError("Wrong timeout replay positions")
    exact = 0
    for row in rows:
        if (row["pins"] != pins or row["engine"] != engine or
                row["model"] != "center-review" or type(row["case"]) is not int or
                type(row["ms"]) is not int or row["ms"] < 0):
            raise ValueError("Wrong replay identity or duration")
        answers, error = row["answers"], row["error"]
        if answers is None and type(error) is int and 400 <= error < 600:
            continue
        if (error is not None or type(answers) is not list or len(answers) != 3 or
                any(a not in trial.advisor.RATINGS for a in answers)):
            raise ValueError("Invalid replay response")
        exact += sum(a[0] == k for a, k in zip(answers, key[row["case"]], strict=True))
    return dict(rows=rows, exact=exact, total=len(rows)*3, workers=8, threads=1 if single else 2)


def consistency(reviews, field):
    left, right = [reviews[e][field] for e in ("blood", "rust")]
    compared = differences = positive = 0
    for a, b in zip(left, right, strict=True):
        if a["case"] != b["case"]:
            raise ValueError("Unpaired answers")
        if a["answers"] is None or b["answers"] is None:
            continue
        for x, y in zip(a["answers"], b["answers"], strict=True):
            compared += 1
            differences += x != y
            positive += (x == "addressed") != (y == "addressed")
    return dict(compared=compared, differences=differences, positive_disagreements=positive)


def report():
    engines = ("blood", "rust")
    native = json.loads((ROOT / "comparison/results/v02-native.json").read_bytes())
    for engine, binary in (("blood", "center-blood"), ("rust", "center")):
        digest = hashlib.sha256((ROOT / "target/release" / binary).read_bytes()).hexdigest()
        if digest != native["binary_sha256"][engine]:
            raise ValueError("Native release changed")
    for name in trial.MODULES:
        trial.pinned(trial.HERE / name, trial.V032_RELEASE)
        trial.pinned(ROOT / "target/baseline-v032-first" / name, trial.V032)
        trial.pinned(ROOT / "target/baseline-v031-release" / name, trial.V032_REFERENCE)
    navigation = navigation_report.qualification(
        [OUT / f"nav-{r}-{engine}.log" for r in range(1, 5) for engine in engines])
    if any(r["baseline"] != "v031" or r["workers"] != 8 for r in navigation["rounds"]):
        raise ValueError("Wrong browser benchmark")
    hashes = (OUT / "inference.sha256").read_text().splitlines()
    original = json.loads((ROOT / "comparison/results/v031.json").read_bytes())["inference_sha256"]
    if hashes != [original["server"], original["gguf"]]:
        raise ValueError("Unmatched local reviewer")
    reviews = {e: paired(e, load(e, "v031"), load(e, "v032")) for e in engines}
    followup = {e: paired(e, load(e, "v031"), load(e, "followup"), known=True) for e in engines}
    replays, single = {}, {}
    for engine in engines:
        lines = (OUT / f"pressure-{engine}.jsonl").read_text().splitlines()
        replays[engine] = pressure(engine, [json.loads(line, object_pairs_hook=trial.unique) for line in lines])
        lines = (OUT / f"single-{engine}.jsonl").read_text().splitlines()
        single[engine] = pressure(engine, [json.loads(line, object_pairs_hook=trial.unique) for line in lines],
                                  single=True)
        followup[engine]["generated_tokens"] = generated_tokens(engine, "followup")
        reviews[engine]["generated_tokens"] = {
            v: generated_tokens(engine, v) for v in ("v031", "v032")}
    return dict(navigation=navigation, hashes=navigation["rounds"][0]["hashes"], reviewer=reviews,
                known_replays=replays, single_thread_replays=single, known_followup=followup,
                followup_consistency=consistency(followup, "current"),
                consistency={f: consistency(reviews, f) for f in ("reference", "current")},
                inference_sha256=original, release_pins=trial.V032_RELEASE,
                qualified=navigation["passed"] and all(r["passed"] for r in reviews.values()))


if __name__ == "__main__":
    print(json.dumps(report(), indent=1, allow_nan=False))
