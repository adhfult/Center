"""Shared collection, uncertainty and blind-review rules. No file or model access."""
from copy import deepcopy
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


LIMITS = ("operator_ms", "corrections", "settled_cents", "p95_ms", *METRICS)


def design_id(suite, design=None):
    source = {k: v for k, v in suite.items() if k != "run_id"}
    if design is None:
        return digest(source)  # Historical collections
    return digest(dict(suite=source, study=design["study"]))


def source_map(cases, sources):
    if sources is None:
        return None
    require(isinstance(sources, dict) and set(sources) == {c["id"] for c in cases},
            "Supply source records for every case ID exactly once, with no extra IDs.")
    result = {}
    for key, row in sources.items():
        require(isinstance(row, dict) and set(row) == {"origins", "exposed"}
                and type(row["exposed"]) is bool and isinstance(row["origins"], list)
                and 1 <= len(row["origins"]) <= 16 and all(
                    isinstance(tag, str) and re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}", tag)
                    for tag in row["origins"]),
                "Each source record needs 1–16 short origin IDs and true or false for exposed.")
        tags = sorted({tag.lower() for tag in row["origins"]})
        require(len(tags) == len(row["origins"]), "List each origin once per case.")
        result[key] = dict(origins=tags, exposed=row["exposed"])
    return result


def answer_groups(cases, sources):
    """Equal references need a second look, not automatic merging."""
    buckets = {}
    for case in cases:
        text = unicodedata.normalize("NFKC", case["expected"]).casefold()
        answer = " ".join(text.split()).rstrip(" .!?。")
        if not answer:
            answer = " ".join(text.split())
        buckets.setdefault(answer, []).append(case)
    # Bind confirmations to every question and the reviewed source map.
    scope = digest([cases, sources])
    result = {}
    for group in buckets.values():
        if len(group) > 1 and any(c["split"] == "holdout" for c in group):
            ids = [c["id"] for c in group]
            result[digest([scope, ids])] = ids
    return result


def family_check(cases, sources=None, independent_answers=None):
    """Flag repeated templates and high word overlap. Never infer independence."""
    repeats = answer_groups(cases, sources)
    if independent_answers is None:
        independent_answers = []
    require(isinstance(independent_answers, list)
            and all(isinstance(k, str) and k in repeats for k in independent_answers)
            and len(set(independent_answers)) == len(independent_answers)
            and (not independent_answers or sources),
            "Check repeated answers again with the current cases and source map.")
    groups = list(range(len(cases)))

    def root(i):
        while groups[i] != i:
            groups[i] = groups[groups[i]]
            i = groups[i]
        return i

    seen, previous, empty = {}, [], set()

    def connect(i, key):
        if key in seen:
            groups[root(i)] = root(seen[key])
        seen[key] = i

    for i, case in enumerate(cases):
        raw = " ".join(unicodedata.normalize("NFKC", case["input"]).casefold().split())
        tag = r"(?:entry|case|item|example|question|prompt|sample|trial|row|id)"
        text = re.sub(rf"^(?:{tag} *#? *\d+\b|#?\d+ *[:.)](?= )) *[:.)-]? *", "", raw)
        text = re.sub(rf" (?:{tag} *#?|#) *\d+\W*$", "", text)
        text = re.sub(r"(?<=[?!.]) +[\[(]?\d+[\])]?[\.:;]?$", "", text)
        # Changing a number or answer key cannot establish independence.
        words = tuple(re.findall(r"[^\W_]+", re.sub(r"\d+", "0", text)))
        if not words:
            # Numbered labels alone are not distinct questions.
            empty.add(case["id"])
        connect(i, ("template", words))
        if "family" in case:
            family = unicodedata.normalize("NFKC", case["family"]).casefold().strip()
            connect(i, ("family", family))
        if sources:
            for tag in sources[case["id"]]["origins"]:
                connect(i, ("origin", tag))
        terms = frozenset(words)
        if len(terms) >= 4:
            reference = " ".join(unicodedata.normalize("NFKC", case["expected"]).casefold().split())
            for j, other, answer in previous:
                threshold = 6 if answer == reference else 8
                if 10 * min(len(terms), len(other)) < threshold * max(len(terms), len(other)):
                    continue
                if 10 * len(terms & other) >= threshold * len(terms | other):
                    groups[root(i)] = root(j)
            previous.append((i, terms, reference))

    members = {}
    for i, case in enumerate(cases):
        members.setdefault(root(i), []).append(case)
    # Stronger evidence (same origin, template or family) always wins.
    roots = {case["id"]: root(i) for i, case in enumerate(cases)}
    pending = [ids for key, ids in repeats.items() if key not in independent_answers
               and len({roots[k] for k in ids}) > 1]
    uncertain = {k for ids in pending for k in ids}
    clusters, excluded, effective = [], [], 0
    for group in members.values():
        held = [c["id"] for c in group if c["split"] == "holdout"]
        if not held:
            continue
        if len(group) > 1:
            clusters.append([c["id"] for c in group])
        if (len(held) < len(group) or empty.intersection(held) or uncertain.intersection(held)
                or (sources and any(sources[k]["exposed"] for k in held))):
            excluded.extend(held)
        else:
            effective += 1
    return dict(clusters=clusters, excluded=excluded, effective_holdouts=effective,
                pending_answers=pending, independent_answers=sorted(independent_answers))


def source_warning(study):
    if not study or study.get("version") != 3:
        return "Historical comparison only. Freeze a new run with source records."
    if study.get("pending_answers"):
        return "Repeated answers need review. Check for paraphrases and shared sources before freezing a new run."
    if study["excluded"]:
        return "Holdouts overlap development, were exposed or lack usable question text. Use fresh, unseen sources."
    if study["clusters"]:
        return "Related cases found. Keep one holdout per source group and freeze a new run."
    if not study["sources"] or not study["families_reviewed"]:
        return "Freeze a complete source map and confirm independent holdouts before collection."
    return None


def bind(suite, objective="raw", families_reviewed=False, limits=None, minimum_gain=5, sources=None,
         independent_answers=None):
    require(objective in ("raw", "assisted") and type(families_reviewed) is bool,
            "Choose a comparison objective and check source families.")
    require(type(minimum_gain) is int and 5 <= minimum_gain <= 100,
            "Choose a minimum quality gain of 5 to 100 percentage points.")
    if objective == "assisted":
        require(set(suite["metrics"]) == set(METRICS) and isinstance(limits, dict)
                and set(limits) == set(LIMITS)
                and all(type(n) is int and 0 <= n <= 10**12 for n in limits.values()),
                "Set all six workflow limits as whole numbers from 0 to 1 trillion.")
    else:
        require(limits is None, "Choose assisted workflows to set workflow limits.")
    sources = source_map(suite["cases"], sources)
    require(not independent_answers or families_reviewed,
            "Review the source map before confirming separate questions.")
    study = dict(version=3, objective=objective, families_reviewed=families_reviewed, sources=sources,
                 minimum_gain=minimum_gain, limits=limits, **family_check(suite["cases"], sources, independent_answers))
    design = dict(study=study, nonce=secrets.token_hex(16))
    # Commit to the separate measurement design without changing native v2.
    suite["run_id"] = digest(design)[:32]
    return design


def check_design(suite, design):
    if design is not None:
        require(design["study"]["version"] in (1, 2, 3) and suite["run_id"] == digest(design)[:32],
                "Frozen objective or limits changed. Start a new run.")


def assisted(design):
    return design and design["study"]["objective"] == "assisted"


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


def template(suite, design=None, *, probe=False):
    """Issue identities before collection. A probe only validates the design in memory."""
    variants = []
    for config in suite["configurations"]:
        samples = []
        for case in suite["cases"]:
            fields = {metric: 0 if probe else None for metric in suite["metrics"]}
            if assisted(design):
                fields["operator_ms"] = 0 if probe else None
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
    independent = source_warning(report.get("study")) is None
    for pair in report["pairs"]:
        decisive = pair["wins"] + pair["losses"]
        graded = decisive + pair["ties"]
        pair["decisive"] = decisive
        pair["difference_points"] = round(100 * (pair["wins"] - pair["losses"]) / graded, 2) if graded else None
        pair["challenger_win_wilson95_excluding_ties"] = interval(pair["wins"], decisive) if independent else None
    for row, variant in zip(report["variants"], samples["variants"], strict=True):
        row["peak"] = {name: str(max(s[name] for s in variant["samples"])) for name in METRICS
                       if all(s.get(name) is not None for s in variant["samples"])}
    return report


def grouped_pairs(suite, report, clusters, excluded):
    """Show at most one vote per flagged group. Mixed outcomes stay unresolved."""
    holdout = {c["id"] for c in suite["cases"] if c["split"] == "holdout"} - set(excluded)
    manual = {c["id"] for c in suite["cases"] if c["human_review"]}
    groups = [set(group) for group in clusters if set(group) <= holdout]
    groups.extend({k} for k in holdout.difference(*clusters))
    verified = {row["id"]: set(row["holdout"]["passed"]) for row in report["variants"]}
    for pair in report["pairs"]:
        base, other = verified[pair["baseline"]], verified[pair["challenger"]]
        pair.update(wins=0, losses=0, ties=0, unscored=0)
        for group in groups:
            outcomes = {(k in base, k in other) for k in group}
            if manual & group or len(outcomes) != 1:
                pair["unscored"] += 1
            else:
                a, b = outcomes.pop()
                pair["ties" if a == b else "wins" if b else "losses"] += 1


def scored(suite, samples, evaluate, design=None):
    check_design(suite, design)
    check_binding(suite, samples)
    native = deepcopy(samples)
    if assisted(design):
        for variant in native["variants"]:
            for sample in variant["samples"]:
                effort = sample.pop("operator_ms", None)
                require(type(effort) is int and 0 <= effort <= 10**12
                        and type(sample["elapsed_ms"]) is int and effort <= sample["elapsed_ms"]
                        and (effort > 0 or sample["corrections"] == 0),
                        "Record operator milliseconds for every answer, within elapsed time. Edits need positive time.")
    report = evaluate(suite, native)
    require(report["suite_sha256"] == digest(suite) and report["run_id"] == suite["run_id"]
            and not report["recommended"], "Use matching Center releases to score this collection.")
    report.update(results_sha256=digest(samples), design_sha256=design_id(suite, design))
    study = design and design["study"]
    raw = study and study["objective"] == "raw"
    if design:
        # Replay identical policy inputs for the first answer. The first
        # and final text may disagree in either direction.
        for variant in native["variants"]:
            for sample in variant["samples"]:
                sample.update(output=sample["first"], corrections=0)
        first = evaluate(suite, native)
        require(first["suite_sha256"] == report["suite_sha256"]
                and first["run_id"] == suite["run_id"] and not first["recommended"],
                "Use matching Center releases to verify first answers.")
        report["study"] = study
        selected = first if raw else report
        if study["clusters"] or study.get("excluded"):
            grouped_pairs(suite, selected, study["clusters"], study.get("excluded", []))
        report["pairs"] = selected["pairs"]
    enrich(report, samples)
    if design:
        for row, initial, measured in zip(report["variants"], first["variants"],
                                           samples["variants"], strict=True):
            row.update(first_verified=initial["holdout"]["verified"],
                       first_safety_failures=initial["all"]["safety_failures"],
                       first_failures=initial["all"]["failures"],
                       first_gate=initial["reason"], exceeded=[])
            if not raw:
                row["operator_ms"] = sum(s["operator_ms"] for s in measured["samples"])
                actual = dict(row["all"], **row["peak"], operator_ms=row["operator_ms"])
                row["exceeded"] = [k for k in LIMITS if actual[k] == "?"
                                   or int(actual[k]) > study["limits"][k]]
            if row["first_safety_failures"]:
                row["reason"] = "first answer safety failure"
            elif raw and row["first_gate"] != "review required":
                row["reason"] = row["first_gate"]
            elif row["exceeded"] and row["reason"] == "review required":
                row["reason"] = "workflow limits exceeded"
    gradable = sum(c["split"] == "holdout" and not c["human_review"] for c in suite["cases"])
    for row in report["variants"]:
        verified = row["first_verified"] if raw else row["holdout"]["verified"]
        row["automatic_holdout_wilson95"] = (None if source_warning(study)
                                               else interval(verified, gradable))
    ballot, items = [], {}
    for variant in samples["variants"]:
        for case, sample in zip(suite["cases"], variant["samples"], strict=True):
            item = secrets.token_hex(12)
            items[item] = {"case": case["id"], "variant": variant["id"]}
            ballot.append(dict(item=item, input=case["input"], reference=case["expected"],
                               output=sample["first" if raw else "output"], score=None, reason="", key_valid=None,
                               unsupported=None))
    secrets.SystemRandom().shuffle(ballot)
    key = dict(items=items, ballot_sha256=digest(ballot), report_sha256=digest(report),
               allocation_sha256=digest(items))
    return dict(report=report, ballot=ballot, key=key)


def checked(suite, results, report, ballot, key, design=None):
    check_design(suite, design)
    require(report.get("study") == (design and design["study"])
            and design_id(suite, design) == report["design_sha256"], "Recorded design changed.")
    require(digest(suite) == report["suite_sha256"] and digest(results) == report["results_sha256"]
            and digest(report) == key["report_sha256"] and digest(ballot) == key["ballot_sha256"]
            and digest(key["items"]) == key["allocation_sha256"], "Recorded comparison changed.")


def decision(report, means, unsupported, invalid):
    # A single predeclared challenge, no multiple-comparison winner picking.
    if invalid:
        return [], "Disputed answer key. Correct the cases and start a new run."
    study = report.get("study")
    warning = source_warning(study)
    if warning:
        return [], warning
    if study["effective_holdouts"] < 10:
        return [], "Require ten independent held-out groups reviewed before collection."
    if report["kind"] != "quality" or len(report["variants"]) != 2:
        return [], "Descriptive comparison only. Use two configurations for a quality trial."
    if any(v["reason"] != "review required" for v in report["variants"]):
        return [], "Review the design, safety, workflow and verification checks before comparing."
    pair = report["pairs"][0]
    graded = pair["decisive"] + pair["ties"]
    if (pair["decisive"] < 10 or
            100 * abs(pair["wins"] - pair["losses"]) < study["minimum_gain"] * graded):
        return [], "Too little evidence. Require ten decisive pairs and the frozen minimum gain."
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
    if "study" in report:
        row.update(first_verified=variant["first_verified"],
                   first_safety_failures=variant["first_safety_failures"],
                   corrections=all_cases["corrections"], operator_ms=variant.get("operator_ms"),
                   total_cents=all_cases["settled_cents"], overall_p95_ms=all_cases["p95_ms"])
    worse = []
    if before:
        for field, new in row.items():
            if field in ("run", "variant", "gate"):
                continue
            old = before.get(field)
            if old in (None, "?") or new in (None, "?"):
                continue
            if field in ("verified", "first_pass", "first_verified", "review_mean", "completed"):
                if new < old:
                    worse.append(field)
            elif int(new) > int(old):
                worse.append(field)
    return dict(row, regressions=worse)
