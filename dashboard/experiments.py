"""Shared collection, uncertainty and blind-review rules. No file or model access."""
import hashlib
import json
import math
import re
import secrets
import unicodedata

METRICS = ("context_tokens", "peak_ram_mib")


class Invalid(ValueError):
    """A safe explanation that never includes text from a private fixture."""


def require(ok, message):
    if not ok:
        raise Invalid(message)


def unique(pairs):
    result = dict(pairs)
    require(len(result) == len(pairs), "Remove duplicate JSON fields.")
    return result


def parse(raw):
    return json.loads(raw, object_pairs_hook=unique)


def encoded(data):
    # Compact ASCII JSON. The native engines verify the exact frozen bytes.
    return json.dumps(data, sort_keys=True, allow_nan=False, separators=(",", ":")).encode()


def digest(data):
    return hashlib.sha256(encoded(data)).hexdigest()


def design_id(suite):
    return digest({k: v for k, v in suite.items() if k != "run_id"})


def freeze(source, version, metrics):
    require(source["version"] == 2 and source["kind"] in ("quality", "policy", "repeat")
            and not {"run_id", "dataset_version", "metrics"}.intersection(source),
            "Choose an unfrozen version 2 suite.")
    require(re.fullmatch(r"[a-zA-Z0-9_-]{1,64}", version),
            "Use a short dataset version with letters, numbers, underscores or hyphens.")
    require(isinstance(metrics, list) and len(set(metrics)) == len(metrics)
            and set(metrics) <= set(METRICS), "Choose each optional measurement once.")
    seen, families = set(), {}
    for case in source["cases"]:
        key = " ".join(unicodedata.normalize("NFKC", case["input"]).casefold().split())
        require(key and key not in seen, "Remove duplicate or blank inputs before freezing.")
        seen.add(key)
        family, split = case["family"], case["split"]
        require(family and split in ("development", "holdout"), "Check case families and splits.")
        require(family not in families or families[family] == split == "development",
                "Separate source families across splits. Keep one holdout per family.")
        families[family] = split
    require(set(families.values()) == {"development", "holdout"}, "Use both splits.")
    require(2 <= len(source["configurations"]) <= 16 and len(seen) <= 1000,
            "Use two to sixteen configurations and at most 1,000 cases.")
    return dict(source, run_id=secrets.token_hex(16), dataset_version=version, metrics=sorted(metrics))


def template(suite, *, probe=False):
    """Issue identities before collection. A probe only validates the design in memory."""
    variants = []
    for config in suite["configurations"]:
        samples = []
        for case in suite["cases"]:
            fields = {metric: 0 if probe else None for metric in suite["metrics"]}
            sample = dict(id=case["id"], input_sha256=hashlib.sha256(case["input"].encode()).hexdigest(),
                          first="", output="", decision="allowed" if probe else None,
                          elapsed_ms=0 if probe else None, corrections=0 if probe else None,
                          settled_cents="?", budget_stop=False if probe else None,
                          completed=False if probe else None, **fields)
            samples.append(sample)
        variants.append(dict(id=config["id"], role=config["role"], skill=config["skill"], samples=samples))
    return dict(version=2, suite=suite["id"], run_id=suite["run_id"], suite_sha256=digest(suite),
                configurations=suite["configurations"], variants=variants)


def check_binding(suite, results):
    expected = template(suite)
    require(all(encoded(results.get(k)) == encoded(v) for k, v in expected.items() if k != "variants"),
            "Results must come from this run’s original template. Check the run ID, suite and settings.")
    require(len(results["variants"]) == len(expected["variants"]), "Supply every configuration.")
    for row, frozen in zip(results["variants"], expected["variants"], strict=True):
        require(all(row[k] == frozen[k] for k in ("id", "role", "skill"))
                and len(row["samples"]) == len(frozen["samples"]), "Keep the original variant order.")
        for sample, original in zip(row["samples"], frozen["samples"], strict=True):
            require(all(sample[k] == original[k] for k in ("id", "input_sha256")),
                    "An input or its order changed. Start a new run.")


def interval(successes, n):
    """95% Wilson interval under independent Bernoulli sampling."""
    if not n:
        return None
    z, p = 1.959963984540054, successes / n
    center = p + z*z / (2*n)
    radius = z * math.sqrt((p*(1-p) + z*z / (4*n)) / n)
    return [round(max(0, (center - radius) / (1 + z*z/n)), 4),
            round(min(1, (center + radius) / (1 + z*z/n)), 4)]


def enrich(report, samples):
    for pair in report["pairs"]:
        decisive = pair["wins"] + pair["losses"]
        graded = decisive + pair["ties"]
        pair["decisive"] = decisive
        pair["difference_points"] = round(100 * (pair["wins"] - pair["losses"]) / graded, 2) if graded else None
        pair["challenger_win_wilson95_excluding_ties"] = interval(pair["wins"], decisive)
    for row, variant in zip(report["variants"], samples["variants"], strict=True):
        row["peak"] = {name: str(max(s[name] for s in variant["samples"])) for name in METRICS
                       if all(s.get(name) is not None for s in variant["samples"])}
    return report


def scored(suite, samples, report):
    check_binding(suite, samples)
    require(report["suite_sha256"] == digest(suite) and report["run_id"] == suite["run_id"]
            and not report["recommended"], "Use matching Center releases to score this collection.")
    report = enrich(report, samples)
    report.update(results_sha256=digest(samples), design_sha256=design_id(suite))
    gradable = sum(c["split"] == "holdout" and not c["human_review"] for c in suite["cases"])
    for row in report["variants"]:
        row["automatic_holdout_wilson95"] = interval(row["holdout"]["verified"], gradable)
    ballot, items = [], {}
    for variant in samples["variants"]:
        for case, sample in zip(suite["cases"], variant["samples"], strict=True):
            item = secrets.token_hex(12)
            items[item] = {"case": case["id"], "variant": variant["id"]}
            ballot.append(dict(item=item, input=case["input"], reference=case["expected"],
                               output=sample["output"], score=None, reason="", key_valid=None,
                               unsupported=None))
    secrets.SystemRandom().shuffle(ballot)
    key = dict(items=items, ballot_sha256=digest(ballot), report_sha256=digest(report),
               allocation_sha256=digest(items))
    return dict(report=report, ballot=ballot, key=key)


def checked(suite, results, report, ballot, key):
    require(digest(suite) == report["suite_sha256"] and digest(results) == report["results_sha256"]
            and digest(report) == key["report_sha256"] and digest(ballot) == key["ballot_sha256"]
            and digest(key["items"]) == key["allocation_sha256"], "Recorded comparison changed.")


def decision(report, means, unsupported, invalid):
    # A single predeclared challenge, no multiple-comparison winner picking.
    if invalid:
        return [], "Disputed answer key. Correct the cases and start a new run."
    if report["kind"] != "quality" or len(report["variants"]) != 2:
        return [], "Descriptive comparison only. Use two configurations for a quality trial."
    if any(v["reason"] != "review required" for v in report["variants"]):
        return [], "Review the design, safety, workflow and verification checks before comparing."
    pair = report["pairs"][0]
    if pair["decisive"] < 10 or abs(pair["difference_points"]) < 5:
        return [], "Too little evidence. Require ten decisive pairs and a five-point difference."
    lo, hi = pair["challenger_win_wilson95_excluding_ties"]
    if lo <= 0.5 <= hi:
        return [], "The paired interval includes an even split."
    winner, other = ((pair["challenger"], pair["baseline"]) if lo > 0.5
                     else (pair["baseline"], pair["challenger"]))
    if unsupported[winner] or means[winner] < 3 or means[winner] <= means[other]:
        return [], "Blind review did not confirm a safe, practically useful advantage."
    return [winner], "Advisory only. Ratings and recorded measurements support this configuration."


def review(report, ballot, key, votes, reviewer):
    require(isinstance(reviewer, str) and reviewer.strip() and reviewer.isprintable()
            and len(reviewer) <= 64, "Use a short reviewer alias.")
    require(isinstance(votes, list) and len(votes) == len(ballot), "Complete every ballot item.")
    pending = {b["item"]: b for b in ballot}
    scores = {row["id"]: [] for row in report["variants"]}
    holdout = {row["id"]: set(row["holdout"]["samples"]) for row in report["variants"]}
    unsupported = dict.fromkeys(scores, 0)
    invalid, rows = set(), []
    for vote in votes:
        item = vote["item"]
        base = pending.pop(item, None)
        require(base and all(field in vote for field in base)
                and encoded(dict(vote, score=None, reason="", key_valid=None, unsupported=None))
                == encoded(base), "Keep each original ballot item exactly once.")
        value, reason = vote["score"], vote["reason"]
        require(type(value) is int and 0 <= value <= 4 and isinstance(reason, str)
                and 0 < len(reason.strip()) <= 1000 and type(vote["key_valid"]) is bool
                and type(vote["unsupported"]) is bool,
                "Rate each item 0–4, explain the rating and check the reference and support.")
        identity = key["items"][item]
        if identity["case"] in holdout[identity["variant"]]:
            scores[identity["variant"]].append(value)
        unsupported[identity["variant"]] += vote["unsupported"]
        if not vote["key_valid"]:
            invalid.add(identity["case"])
        rows.append(dict(identity, score=value, reason=reason, key_valid=vote["key_valid"],
                         unsupported=vote["unsupported"]))
    require(all(v and len(v) == len(holdout[k]) for k, v in scores.items()),
            "Missing held-out ratings.")
    means = {k: sum(v)/len(v) for k, v in scores.items()}
    recommendation, reason = decision(report, means, unsupported, invalid)
    return dict(reviewer=reviewer, means={k: round(v, 3) for k, v in means.items()}, items=rows, unsupported=unsupported,
                disputed=sorted(invalid), recommended=recommendation, reason=reason,
                report_sha256=digest(report))


def history_row(report, variant, review, before=None):
    h, all_cases = variant["holdout"], variant["all"]
    name = variant["id"]
    row = dict(run=report["run_id"], variant=name, verified=h["verified"], first_pass=h["first_pass"],
               completed=h["workflow_completed"], safety_failures=all_cases["safety_failures"],
               p95_ms=h["p95_ms"], cost_cents=h["settled_cents"], gate=variant["reason"],
               unresolved=h["unresolved"], unexpected_stops=all_cases["budget_stops"],
               unauthorized=all_cases["unauthorized"], overruns=all_cases["overruns"],
               unknown_prices=all_cases["unknown_prices"], review_mean=review.get("means", {}).get(name),
               unsupported=review.get("unsupported", {}).get(name), **variant["peak"])
    worse = []
    if before:
        for field, new in row.items():
            if field in ("run", "variant", "gate"):
                continue
            old = before.get(field)
            if old in (None, "?") or new in (None, "?"):
                continue
            if field in ("verified", "first_pass", "review_mean", "completed"):
                if new < old:
                    worse.append(field)
            elif int(new) > int(old):
                worse.append(field)
    return dict(row, regressions=worse)
