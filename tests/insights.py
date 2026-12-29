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
    assert evaluate(cases=graded, results=r)["recommended"] == ["candidate"]
    r["variants"][1]["samples"] = r["variants"][0]["samples"]
    assert evaluate(cases=graded, results=r)["recommended"] == ["baseline", "candidate"]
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


if __name__ == "__main__":
    binaries = [Path(p).resolve() for p in sys.argv[1:]]
    if not binaries:
        raise SystemExit("pass one or both CLI paths")
    with TemporaryDirectory() as temp:
        work = Path(temp)
        pilot()
        outcomes()
    print("Offline pilot and outcome checks passed.")
