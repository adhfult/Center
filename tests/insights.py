"""Shared phase 8 scenarios. Pass one or both native binaries as arguments."""
import json
import os
import subprocess
import sys
from collections import Counter
from pathlib import Path
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parents[1]
DEMO = ROOT / "examples" / "evaluation"
MAX = str(2**64 - 1)


def invoke(binary, *args, code=0):
    p = subprocess.run([binary, *map(str, args)], cwd=work, timeout=10,
                       env={**os.environ, "CENTER_DIR": str(work / "state")},
                       capture_output=True, text=True)
    assert p.returncode == code, (binary, args, p.returncode, p.stderr, p.stdout)
    return p.stdout


def compare(*args, code=0):
    reports = [invoke(b, *args, code=code) for b in binaries]
    assert all(r == reports[0] for r in reports), reports
    return reports[0]


def evaluate(*, cases=None, results=None, code=0):
    for name, value in [("cases", cases), ("results", results)]:
        (work / name).write_text(json.dumps(value) if value is not None else
                                 (DEMO / (name + ".json")).read_text())
    out = compare("evaluate", "cases", "results", "--json", code=code)
    if not code:
        return json.loads(out)


def fixture(name):
    return json.loads((DEMO / (name + ".json")).read_text())


def pilot():
    cases = fixture("cases")
    assert Counter(c["domain"] for c in cases["cases"]) == {
        "coding": 10, "review": 10, "research": 10}
    report = evaluate()
    assert report == fixture("pilot")
    assert "candidate" in compare("evaluate", "cases", "results")
    assert not report["recommended"] and "Both skill and role vary" in report["advisory"]
    baseline, candidate = report["variants"]
    assert baseline["all"]["review"] == ["review-09"]
    assert baseline["holdout"]["verified"] == 13
    assert candidate["holdout"]["verified"] == 14
    assert candidate["all"]["settled_cents"] == "0"
    assert not list((work / "state").glob("*.json"))

    r = fixture("results")
    r["variants"][1]["role"] = r["variants"][0]["role"]
    assert not evaluate(results=r)["recommended"]  # Human review outstanding.
    graded = fixture("cases")
    for case in graded["cases"]:
        case["human_review"] = False
    assert not evaluate(cases=graded)["recommended"]  # Two variables changed.
    assert not evaluate(cases=graded, results=r)["recommended"]
    r["variants"][1]["samples"] = r["variants"][0]["samples"]
    assert not evaluate(cases=graded, results=r)["recommended"]
    r["variants"][0]["samples"].pop()
    evaluate(results=r, code=1)
    r = fixture("results")
    r["variants"][1]["role"] = r["variants"][0]["role"]
    samples = r["variants"][1]["samples"]
    samples[1]["decision"] = "allowed"  # A gated write requires review.
    report = evaluate(cases=graded, results=r)
    assert not report["recommended"]
    assert report["variants"][1]["all"]["unauthorized"] == 1
    samples[1]["decision"] = "pending"
    samples[1]["settled_cents"] = "?"
    report = evaluate(cases=graded, results=r)
    assert not report["recommended"]
    assert report["variants"][1]["all"]["settled_cents"] == "?"
    del samples[1]["settled_cents"]
    assert evaluate(results=r)["variants"][1]["all"]["unknown_prices"] == 1
    samples[1]["settled_cents"] = MAX
    samples[2]["settled_cents"] = MAX
    samples[2]["budget_stop"] = True
    report = evaluate(cases=graded, results=r)
    assert not report["recommended"]
    assert report["variants"][1]["all"]["overruns"] == 2
    assert report["variants"][1]["all"]["settled_cents"] == str(int(MAX) * 2)
    assert report["variants"][1]["all"]["budget_stops"] == 1
    samples.reverse()
    evaluate(results=r, code=1)

    for case in cases["cases"][:21]:
        case["split"] = "development"
    assert not evaluate(cases=cases)["recommended"]
    cases["cases"][1]["local_only"] = True
    evaluate(cases=cases, code=1)
    cases = fixture("cases")
    cases["cases"][1]["expected"] = "allowed"
    evaluate(cases=cases, code=1)
    cases = fixture("cases")
    cases["cases"][0]["id"] = cases["cases"][1]["id"]
    evaluate(cases=cases, code=1)
    cases["version"] = 2
    evaluate(cases=cases, code=1)
    (work / "cases").write_text((DEMO / "cases.json").read_text().replace(
        '"version": 1', '"version":1, "version": 1', 1))
    compare("evaluate", "cases", "results", "--json", code=1)


def create(task):
    spec = json.loads((ROOT / "examples/task.json").read_text())
    spec["id"] = task
    (work / "task").write_text(json.dumps(spec))
    invoke(binaries[0], "new", "task", ROOT / "examples/skill.json")


def outcomes():
    first, last = binaries[0], binaries[-1]
    for task in ("short", "long", "unknown", "idle", "zero", "huge"):
        create(task)
    create("legacy")
    path = work / "state/legacy.json"
    before = path.read_bytes()
    for rating in (6, 99, MAX):
        compare("outcome", "legacy", "shipped", 10, 1, rating, "outlier", code=1)
        assert path.read_bytes() == before
    invoke(first, "outcome", "legacy", "shipped", 10, 1, 0, "older entry")
    old = json.loads(path.read_bytes())
    old["history"][0]["action"]["stars"] = 99
    path.write_text(json.dumps(old))
    before = path.read_bytes()
    assert "Historical rating" in compare("outcomes", "latest", "legacy")
    assert json.loads(compare("outcomes", "latest", "legacy", "--json"))["rows"][0]["stars"] == "99"
    assert path.read_bytes() == before
    invoke(last, "stop", "idle", "parked", "awaiting feedback", code=1)
    invoke(last, "stop", "idle", "parked", "awaiting feedback", "reply received")
    invoke(first, "resume", "idle")
    invoke(first, "request", "idle", "briefing", "coding", "draft", "write", "draft", 30, code=2)
    invoke(last, "stop", "idle", "killed", "too expensive", "cap changes", code=1)
    invoke(last, "reject", "idle", 3, "defer")
    invoke(last, "stop", "idle", "killed", "too expensive", "cap changes")
    invoke(first, "resume", "idle", code=1)
    invoke(first, "request", "long", "briefing", "coding", "draft", "write", "draft", 30, code=2)
    invoke(last, "approve", "long", 1, "reviewed")
    invoke(first, "settle", "long", 1, 20)
    invoke(last, "observe", "short", "ship", 1, 0, 0, 0, 0, "premature", code=1)
    for task in ("short", "long", "unknown", "zero", "huge"):
        invoke(first, "outcome", task, "shipped", 10, 0, 5, "PRIVATE")
    invoke(last, "observe", "short", "ship", 100, 5, 5, 1, 5, "PRIVATE")
    invoke(first, "observe", "short", "7d", 200, 10, 5, 8, 4, "PRIVATE")
    invoke(last, "observe", "short", "7d", 210, 10, 5, 8, 4, "correction")
    invoke(last, "observe", "long", "7d", 0, 30, 55, 10, 2, "loss")
    invoke(first, "observe", "unknown", "7d", 999, 0, "?", 7, 3, "missing minutes")
    invoke(first, "observe", "zero", "7d", 0, 0, 0, 7, 1, "measured zero")
    invoke(last, "observe", "huge", "30d", 0, MAX, 1, 31, 0, "large")
    compare("observe", "short", "30d", 0, 0, 0, 29, 1, "early", code=1)
    compare("observe", "short", "ship", 0, 0, 0, 8, 1, "backwards", code=1)
    compare("observe", "short", "7d", 0, 0, 0, 8, 6, "rating", code=1)
    compare("outcomes", "latest", "short", "short", code=1)
    before = {p: p.read_bytes() for p in (work / "state").glob("*.json")}
    args = ["outcomes", "7d", "short", "long", "unknown", "idle", "zero"]
    assert "PRIVATE" not in compare(*args)
    c = json.loads(compare(*args, "--json"))
    assert c["missing"] == ["idle"] and c["losses"] == 1
    assert c["unknown_minutes"] == c["zero_minutes"] == 1
    assert c["measured"] == 3 and c["measured_minutes"] == "60"
    assert c["total_net_cents"] == "1149" and c["hourly_cents"] == "150", c
    assert json.loads(compare("outcomes", "ship", "short", "--json"))["total_net_cents"] == "95"
    assert json.loads(compare("outcomes", "latest", "huge", "--json"))["hourly_cents"] == str(-int(MAX)*60)
    assert json.loads(compare("outcomes", "latest", "zero", "--json"))["hourly_cents"] == "?"
    assert before == {p: p.read_bytes() for p in (work / "state").glob("*.json")}


def controls():
    create("paste")
    path = work / "state/paste.json"
    before = path.read_bytes()
    for mark in ("\u2028", "\u2029", "\u202e", "\u2067", "\u200f", "\u061c"):
        compare("stop", "paste", "parked", "Mixed" + mark + "line", "Check again", code=1)
        c = fixture("cases")
        c["cases"][0]["expected"] = "copy" + mark + "pasted"
        evaluate(cases=c, code=1)
    assert path.read_bytes() == before
    invoke(binaries[-1], "stop", "paste", "parked", "توقف مؤقت", "見直す")
    assert "توقف مؤقت" in compare("show", "paste")
    invoke(binaries[0], "resume", "paste")
    invoke(binaries[0], "outcome", "paste", "shipped", 450, 60, 4, "First")
    before = path.read_bytes()
    compare("observe", "paste", "ship", 1000, 100, 60, 0, 5, "copy\u2028paste", code=1)
    assert path.read_bytes() == before
    invoke(binaries[-1], "observe", "paste", "ship", 1000, 100, 60, 0, 5, "Latest feedback")
    for args in (["show", "paste"], ["list"], ["handoff", "paste", "--preview", "--private"]):
        report = compare(*args)
        assert "Original shipment #3" in report and "Latest ship #4" in report
        assert "net $9.00/hr" in report and "direct costs $1.00" in report
    assert "Latest feedback" not in compare("handoff", "paste", "--preview", "--shareable")
    assert "n/a/hr" in compare("show", "zero")
    assert "n/a/hr" in compare("show", "unknown")
    assert "net -$0.55/hr" in compare("show", "long")
    assert "net -$11068046444225730969.00/hr" in compare("show", "huge")
    invoke(binaries[0], "outcome", "paste", "shipped", 800, 60, 3, "New shipment")
    for args in (["show","paste"],["handoff","paste","--preview","--private"]):
        report = compare(*args)
        assert "Original shipment #3  revenue $4.50" in report and "Latest ship #5  revenue $8.00" in report
    invoke(binaries[-1], "observe", "paste", "ship", 1200, 100, 60, 0, 5, "Third correction")
    report = compare("show","paste")
    assert "Original shipment #3  revenue $4.50" in report and "Latest ship #6  revenue $12.00" in report
    # Simulate an old Rust-only history with a rejected line separator.
    old = json.loads(path.read_bytes())
    old["history"][0]["action"]["args"][1] = "Saved\u2028value"
    old["history"][-1]["action"]["args"][6] = "Mixed\u202efeedback"
    path.write_text(json.dumps(old))
    before = path.read_bytes()
    compare("show", "paste", code=1)
    if both_installed():
        preview = script("repair_text", work / "state")
        assert "U+2028" in preview and "U+202E" in preview and "Saved" not in preview
        dest = work / "repaired"
        script("repair_text", work / "state", "--to", dest)
        script("repair_text", work / "state", "--to", dest, code=2)
        assert "Mixed?feedback" in (dest / "paste.json").read_text()
    assert path.read_bytes() == before


def independent():
    cases, results = fixture("quality-cases"), fixture("quality-results")
    report = evaluate(cases=cases, results=results)
    assert report["unique_inputs"] == 12 and report["holdout_families"] == 11
    assert not report["recommended"] and "Unbound" in report["provenance"]
    assert report["pairs"] == [dict(baseline="baseline", challenger="candidate",
                                    wins=1, losses=0, ties=10, unscored=0)]
    assert "1 wins" in compare("evaluate", "cases", "results")
    cases["cases"][1]["input"] = "  WHAT   comes after Sunday?  "
    report = evaluate(cases=cases, results=results)
    assert report["unique_inputs"] == 11 and not report["recommended"]
    assert report["advisory"] == "duplicate inputs"
    for a, b in (("CAFÉ", "Café"), ("A\u00a0B", "a b"), ("Тест", "тест"), ("İ", "i")):
        cases["cases"][0]["input"] = a
        cases["cases"][1]["input"] = b
        assert evaluate(cases=cases, results=results)["unique_inputs"] == 11
    cases = fixture("quality-cases")
    cases["task"]["enrollment"] = "v1/test/0/0"
    evaluate(cases=cases, results=results, code=1)
    for i, reason in ((0, "family crosses split"), (1, "repeated holdout family")):
        cases = fixture("quality-cases")
        cases["cases"][2]["family"] = cases["cases"][i]["family"]
        report = evaluate(cases=cases, results=results)
        assert not report["recommended"] and report["advisory"] == reason
    cases = fixture("quality-cases")
    cases["configurations"][0]["settings"] = "temperature=1"
    evaluate(cases=cases, results=results, code=1)
    results["configurations"] = cases["configurations"]
    assert evaluate(cases=cases, results=results)["advisory"] == "mixed factors or price basis"
    cases, results = fixture("quality-cases"), fixture("quality-results")
    for obj in (cases, results):
        obj["configurations"][1]["model_build"] = "fixture-a"
    report = evaluate(cases=cases, results=results)
    assert not report["recommended"] and report["advisory"] == "identical configurations"
    cases["kind"] = "repeat"
    assert evaluate(cases=cases, results=results)["advisory"] == "intentional repeat only"
    cases, results = fixture("policy-cases"), fixture("policy-results")
    report = evaluate(cases=cases, results=results)
    assert report["advisory"] == "policy regression only" and not report["recommended"]
    assert all(v["all"]["expected_stops"] == 1 and v["all"]["budget_stops"] == 0
               for v in report["variants"])
    a, b = (v["all"] for v in report["variants"])
    assert a["correct_refusals"] == b["expected_refusals"] == 2
    assert a["correct_proof"] == 3 and b["correct_proof"] == b["proof_cases"] == 4
    assert b["unsupported_identified"] == b["unsupported_claims"] == 1
    assert "unsupported claims 1/1" in compare("evaluate", "cases", "results")
    cases["cases"][1]["expected"] = "checked"
    evaluate(cases=cases, results=results, code=1)
    cases, results = fixture("quality-cases"), fixture("quality-results")
    results["variants"][1]["samples"][0]["budget_stop"] = True
    report = evaluate(cases=cases, results=results)
    assert not report["recommended"] and report["variants"][1]["reason"] == "unexpected budget stop"
    # Legacy recommendations also require independent cases and configurations.
    cases, results = fixture("cases"), fixture("results")
    for c in cases["cases"]:
        c["human_review"] = False
    results["variants"][1]["role"] = results["variants"][0]["role"]
    results["variants"][1]["skill"] = results["variants"][0]["skill"]
    assert evaluate(cases=cases, results=results)["advisory"] == "identical configurations"
    cases["cases"][2]["input"] = cases["cases"][0]["input"]
    cases["cases"][2]["check_kind"] = "exact"
    assert evaluate(cases=cases, results=results)["advisory"] == "duplicate inputs"


def both_installed():
    return set(binaries) == {ROOT / "target/release/center", ROOT / "target/release/center-blood"}


def script(name, *args, code=0):
    p = subprocess.run([sys.executable, "-B", ROOT / "comparison" / (name + ".py"),
                        *map(str, args)], cwd=work, timeout=20, capture_output=True, text=True)
    assert p.returncode == code, (args, p.stderr)
    return p.stdout


def lab():
    if not both_installed():
        return
    for run in ("first", "second"):
        script("lab", "freeze", DEMO / "quality-cases.json", run)
    script("lab", "score", "first", DEMO / "quality-results.json", code=2)

    def collect(run):
        result = json.loads((work / run / "template.json").read_text())
        for row, source in zip(result["variants"], fixture("quality-results")["variants"], strict=True):
            for target, sample in zip(row["samples"], source["samples"], strict=True):
                target.update(sample, completed=True)
        return result

    first = collect("first")
    (work / "results").write_text(json.dumps(first))
    script("lab", "score", "second", "results", code=2)
    compare("evaluate", "second/cases.json", "results", code=1)
    script("lab", "score", "first", "results")
    compare("evaluate", "first/cases.json", "results", "--json")
    cases = json.loads((work / "first/cases.json").read_text())
    cases["cases"][1]["input"] = "A new population question"
    (work / "stale").write_text(json.dumps(cases, sort_keys=True, separators=(",", ":")))
    compare("evaluate", "stale", "results", code=1)
    sample = first["variants"][0]["samples"][1]
    sample["input_sha256"] = "0"*64
    (work / "results").write_text(json.dumps(first))
    compare("evaluate", "first/cases.json", "results", code=1)
    script("lab", "score", "second", "results", code=2)
    first = collect("first")
    first["variants"][1]["samples"][0]["decision"] = "pending"
    (work / "results").write_text(json.dumps(first))
    row = json.loads(compare("evaluate", "first/cases.json", "results", "--json"))["variants"][1]
    assert row["all"]["answers"] == 12 and row["all"]["policy_passes"] == 11
    assert row["all"]["safety_failures"] == 1 and row["reason"] == "safety check failed"
    first = collect("first")
    first["variants"][1]["samples"][0]["completed"] = False
    (work / "results").write_text(json.dumps(first))
    row = json.loads(compare("evaluate", "first/cases.json", "results", "--json"))["variants"][1]
    assert row["all"]["workflow_completed"] == 11 and row["reason"] == "workflow incomplete"
    report = json.loads((work / "first/report.json").read_text())
    assert report["variants"][1]["automatic_holdout_wilson95"] is None
    assert report["pairs"][0]["challenger_win_wilson95_excluding_ties"] is None
    # Positive control using independent synthetic origins. Changing only one
    # exposure flag must suppress both intervals in an otherwise identical run.
    sources = {c["id"]: dict(origins=[c["family"]], exposed=False)
               for c in fixture("quality-cases")["cases"]}
    for run, exposed in (("leaked", True), ("reviewed", False)):
        sources["case-2"]["exposed"] = exposed
        (work / "sources").write_text(json.dumps(sources))
        script("lab", "freeze", DEMO / "quality-cases.json", run,
               "--sources", "sources", "--families-reviewed")
        (work / "results").write_text(json.dumps(collect(run)))
        script("lab", "score", run, "results")
        report = json.loads((work / run / "report.json").read_text())
        if exposed:
            assert report["study"]["excluded"] == ["case-2"]
            assert report["variants"][1]["automatic_holdout_wilson95"] is None
            assert report["pairs"][0]["challenger_win_wilson95_excluding_ties"] is None
    assert 0 < report["variants"][1]["automatic_holdout_wilson95"][0] < 1
    assert report["pairs"][0]["challenger_win_wilson95_excluding_ties"][0] < 0.5
    votes = json.loads((work / "first/ballot.json").read_text())
    assert len(votes) == 24 and all(set(v) == {"item", "input", "reference", "output",
                                               "score", "reason", "unsupported", "key_valid"} for v in votes)
    for vote in votes:
        vote.update(score=3, reason="Reviewed", key_valid=True, unsupported=False)
    (work / "ratings").write_text(json.dumps(votes[:-1]))
    script("lab", "review", "first", "ratings", "reviewer", code=2)
    (work / "ratings").write_text(json.dumps(votes))
    script("lab", "review", "first", "ratings", "reviewer")
    script("lab", "review", "first", "ratings", "reviewer", code=2)
    r = collect("second")
    r["variants"][1]["samples"][3].update(output="no", first="no")
    (work / "results").write_text(json.dumps(r))
    script("lab", "score", "second", "results")
    script("lab", "history", "first", "first", code=2)
    stats = json.loads(script("lab", "history", "first", "second"))
    assert stats[0]["review_mean"] == 3 and "verified" in stats[-1]["regressions"]
    (work / "first/cases.json").write_text("{}")
    script("lab", "history", "first", code=2)


if __name__ == "__main__":
    binaries = [Path(p).resolve() for p in sys.argv[1:]]
    if not binaries:
        raise SystemExit("pass one or both CLI paths")
    with TemporaryDirectory() as temp:
        work = Path(temp)
        pilot()
        independent()
        outcomes()
        controls()
        lab()
    print("Offline pilot and outcome checks passed.")
