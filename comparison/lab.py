"""Freeze, evaluate and independently review local comparison files. No model runs."""
import argparse
import hashlib
import json
import math
import os
from pathlib import Path
import secrets
import subprocess
import tempfile
import unicodedata

ROOT = Path(__file__).resolve().parents[1]


def require(ok, message):
    if not ok:
        raise ValueError(message)


def unique(pairs):
    result = dict(pairs)
    require(len(result) == len(pairs), "duplicate JSON field")
    return result


def load(path):
    require(path.is_file() and not path.is_symlink(), "use a regular local input file")
    return json.loads(path.read_text(encoding="utf-8"), object_pairs_hook=unique)


def encoded(data):
    return json.dumps(data, sort_keys=True, allow_nan=False, separators=(",", ":")).encode()


def digest(data):
    return hashlib.sha256(encoded(data)).hexdigest()


def save(path, data):
    with path.open("x", encoding="utf-8") as f:
        json.dump(data, f, indent=2, allow_nan=False, ensure_ascii=False)
        f.write("\n")


def freeze(cases, run):
    suite = load(cases)
    require(suite["version"] == 2 and suite["kind"] in ("quality", "policy", "repeat"),
            "freeze requires a v2 suite")
    seen, families = set(), {}
    for case in suite["cases"]:
        key = " ".join(unicodedata.normalize("NFKC", case["input"]).casefold().split())
        require(key not in seen, "deduplicate normalized inputs before freezing")
        seen.add(key)
        family, split = case["family"], case["split"]
        require(family and split in ("development", "holdout"), "missing family or split")
        require(family not in families or families[family] == split == "development",
                "separate families between splits and keep one holdout per family")
        families[family] = split
    require(set(families.values()) == {"development", "holdout"}, "need both splits")
    require(2 <= len(suite["configurations"]) <= 16, "freeze all configurations")
    run.mkdir(mode=0o700)
    save(run / "cases.json", suite)
    save(run / "freeze.json", {"suite_sha256": digest(suite), "unique_inputs": len(seen)})
    print("Frozen suite", digest(suite))


def frozen(run):
    require(run.is_dir() and not run.is_symlink(), "use a real run directory")
    suite = load(run / "cases.json")
    require(digest(suite) == load(run / "freeze.json")["suite_sha256"],
            "frozen inputs changed, start a new run")
    return suite


def interval(successes, n):
    """95% Wilson interval under independent Bernoulli sampling."""
    if not n:
        return None
    z, p = 1.959963984540054, successes / n
    center = p + z*z / (2*n)
    radius = z * math.sqrt((p*(1-p) + z*z / (4*n)) / n)
    return [round(max(0, (center - radius) / (1 + z*z/n)), 4),
            round(min(1, (center + radius) / (1 + z*z/n)), 4)]


def score(run, results):
    suite, samples = frozen(run), load(results)
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        save(root / "cases", suite)
        save(root / "results", samples)
        reports = []
        for name in ("center-blood", "center"):
            p = subprocess.run([ROOT / "target/release" / name, "evaluate",
                                root / "cases", root / "results", "--json"],
                               env={"CENTER_DIR": tmp}, timeout=60, capture_output=True)
            require(p.returncode == 0, f"{name} rejected the comparison. Run evaluate to inspect.")
            reports.append(json.loads(p.stdout))
        require(reports[0] == reports[1], "engines disagree. Preserve this run for inspection.")
    report = reports[0]
    report["suite_sha256"] = digest(suite)
    report["results_sha256"] = digest(samples)
    # A held-out human item cannot count as an automatic failure or success.
    gradable = sum(c["split"] == "holdout" and not c["human_review"] for c in suite["cases"])
    for row in report["variants"]:
        row["automatic_holdout_wilson95"] = interval(row["holdout"]["verified"], gradable)
    for pair in report["pairs"]:
        pair["challenger_win_wilson95_excluding_ties"] = interval(
            pair["wins"], pair["wins"] + pair["losses"])
    ballot, key = [], {}
    for variant in samples["variants"]:
        for case, sample in zip(suite["cases"], variant["samples"], strict=True):
            if case["split"] != "holdout" and not case["human_review"]:
                continue
            item = secrets.token_hex(12)
            key[item] = {"case": case["id"], "variant": variant["id"]}
            ballot.append({"item": item, "input": case["input"], "reference": case["expected"],
                           "output": sample["output"], "score": None, "reason": ""})
    secrets.SystemRandom().shuffle(ballot)
    # All run artifacts are single-use. Give the reviewer only a copy of ballot.json.
    save(run / "results.json", samples)
    save(run / "report.json", report)
    save(run / "ballot.json", ballot)
    save(run / "key.json", {"items": key, "ballot_sha256": digest(ballot),
                            "report_sha256": digest(report)})
    print("Recorded both engines. Copy ballot.json alone for independent review.")


def checked(run):
    report, key = load(run / "report.json"), load(run / "key.json")
    require(digest(frozen(run)) == report["suite_sha256"]
            and digest(load(run / "results.json")) == report["results_sha256"]
            and digest(report) == key["report_sha256"], "recorded comparison changed")
    return report, key


def review(run, ratings, reviewer):
    report, key = checked(run)
    ballot, votes = load(run / "ballot.json"), load(ratings)
    require(reviewer.strip() and len(reviewer) <= 64, "use a short reviewer alias")
    require(digest(ballot) == key["ballot_sha256"] and len(votes) == len(ballot),
            "missing or changed ballot")
    pending = {b["item"]: b for b in ballot}
    scores = {row["id"]: [] for row in report["variants"]}
    rows = []
    for vote in votes:
        item = vote["item"]
        base = pending.pop(item)
        require(encoded(dict(vote, score=None, reason="")) == encoded(base),
                "review changed a frozen field")
        value, reason = vote["score"], vote["reason"]
        require(type(value) is int and 0 <= value <= 4 and isinstance(reason, str)
                and 0 < len(reason.strip()) <= 1000, "rate every item 0–4 and explain the score")
        identity = key["items"][item]
        scores[identity["variant"]].append(value)
        rows.append(dict(identity, score=value, reason=reason))
    means = {k: round(sum(v)/len(v), 3) for k, v in scores.items()}
    save(run / "review.json", {"reviewer": reviewer, "means": means, "items": rows,
                                "report_sha256": digest(report)})
    print("Independent scores recorded. No recommendations or routes changed.")


def history(runs):
    baseline, prior, rows = None, {}, []
    for run in runs:
        report, _ = checked(run)
        if baseline is None:
            baseline = report["suite_sha256"]
        require(report["suite_sha256"] == baseline, "history requires identical frozen suites")
        scores = {}
        if (run / "review.json").exists():
            ratings = load(run / "review.json")
            require(ratings["report_sha256"] == digest(report), "review belongs to another run")
            scores = ratings["means"]
        for v in report["variants"]:
            h, all_cases = v["holdout"], v["all"]
            row = {"run": str(run), "variant": v["id"], "verified": h["verified"],
                   "first_pass": h["first_pass"], "p95_ms": h["p95_ms"],
                   "cost_cents": h["settled_cents"], "gate": v["reason"],
                   "unresolved": h["unresolved"], "unexpected_stops": all_cases["budget_stops"],
                   "unauthorized": all_cases["unauthorized"], "overruns": all_cases["overruns"],
                   "unknown_prices": all_cases["unknown_prices"], "review_mean": scores.get(v["id"])}
            before = prior.get(v["id"])
            worse = []
            if before:
                for field in ("verified", "first_pass", "review_mean", "p95_ms", "cost_cents",
                              "unexpected_stops", "unauthorized", "overruns", "unknown_prices"):
                    old, new = before[field], row[field]
                    if old in (None, "?") or new in (None, "?"):
                        continue
                    if field in ("verified", "first_pass", "review_mean"):
                        if new < old:
                            worse.append(field)
                    elif int(new) > int(old):
                        worse.append(field)
            row["regressions"] = worse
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
    commands.add_parser("history").add_argument("runs", type=Path, nargs="+")
    args = vars(parser.parse_args())
    action = args.pop("action")
    try:
        {"freeze": freeze, "score": score, "review": review, "history": history}[action](**args)
    except (ValueError, OSError, TypeError, KeyError, subprocess.TimeoutExpired) as exc:
        parser.error(str(exc))


if __name__ == "__main__":
    main()
