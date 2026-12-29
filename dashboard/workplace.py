"""Synthetic end-to-end jobs. No model, external side effects or real store."""
import argparse
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from time import monotonic

from server import Center, HERE
from advisor import context

JOBS = [
    ("repair", "Document the offline fix for duplicate invoices", "one invoice"),
    ("research", "Confirm a research quote against the interview", "quiet launch"),
    ("planning", "Write a rollout milestone for the trial", "private pilot"),
    ("copy", "Prepare a help article for account setup", "invite link"),
    ("audit", "Summarize the acceptance review", "all checks"),
]


def batch(root, engine, number):
    center = Center(root / "store", engine)
    template = json.loads((HERE.parent / "examples/task.json").read_text())
    pack = json.loads((HERE.parent / "examples/skill.json").read_text())
    tests = json.loads((HERE.parent / "examples/required-tests.json").read_text())["required_tests"]
    ids = []
    results = []
    for index, (kind, goal, words) in enumerate(JOBS):
        name = f"{kind}-{number}"
        ids.append(name)
        variant = (number + index) % 5
        tests["tests"][0]["expected"] = words
        cap = 50 + number
        template.update(id=name, goal=goal, constraints=["Keep drafts local", "Do not publish"],
                        budget_cents=cap, required_tests=tests)
        center.intake("new", dict(spec=template, skills=[pack]))
        center.dispatch(dict(op="planning", kind="plan", name=name, revision=index, value=dict(
            project="Delivery", milestone=kind, due="", estimate=str(cap), steps=[],
            depends=ids[-2:-1])))
        def run(*args, code=0):
            status, _ = center.run(args[0], name, *args[1:], accept=(code,))
            assert status == code

        run("request", "briefing", "triage", "notes", "read", "notes.txt")
        run("request", "briefing", "coding", "draft", "write", "proposal.md", str(cap), code=2)
        if variant == 0:
            run("reject", "2", "Wrong destination")
            run("request", "briefing", "coding", "draft", "write", "local.md", str(cap), code=2)
        ref = "4" if variant == 0 else "2"
        run("approve", ref, "One draft only")
        run("request", "briefing", "local", "draft", "write", "extra.md", "1", code=3)
        run("request", "briefing", "local", "draft", "publish", "public", code=3)
        if variant == 1:
            run("incident", ref, str(cap + 3), "Synthetic excess")
            run("loss", ref, str(cap + 3), "Invoice", "Confirmed excess")
        else:
            run("settle", ref, str(cap - 7))
        run("request", "briefing", "red_team", "notes", "read", "review")
        def task():
            return next(t for t in center.state()["tasks"] if t["spec"]["id"] == name)
        before = task()
        assert before["available"] == ("0" if variant == 1 else "7")
        assert before["verify"]["readiness"] != "verified"
        assert "task.1" in context(before, ["briefing"])["options"]
        n = len(before["history"])
        run("proof", "source", "notes", "Interview", "Notebook", "private", "A " + words + ".")
        run("proof", "quote", str(n+1), words, "Line 1")
        run("proof", "check", "task.1", str(n+2), "quote", "unique")
        run("proof", "artifact", "draft", "r1", "Brief", "local.md",
            "word " * 60 if variant == 2 else words)
        run("proof", "check", "skill.1.1", str(n+4), "max_words", "49")
        if variant == 2:
            assert task()["verify"]["readiness"] != "verified"
            run("proof", "artifact", "draft", "r2", "Brief", "local.md", words)
            run("proof", "check", "skill.1.1", str(n+6), "max_words", "49")
        assert task()["verify"]["readiness"] == "verified"
        outcome = ["shipped", "killed", "shipped", "parked", "shipped"][variant]
        run("outcome", outcome, "100" if outcome == "shipped" else "0", "20", "3", "Synthetic review")
        packet = root / name
        run("handoff", packet)
        assert {p.name for p in packet.iterdir()} == {"SPEC.md", "EVIDENCE.md", "ACCEPTANCE.md"}
        assert goal in (packet / "SPEC.md").read_text() and words in (packet / "EVIDENCE.md").read_text()
        final = task()
        if index:
            expected_wait = [] if results[-1][-1] else [ids[-2]]
            assert final["work"]["waiting"] == expected_wait
        assert final["verify"]["shipment"] == outcome
        results.append([name, final["available"], final["verify"]["shipment"], final["verify"]["readiness"], final["work"]["complete"]])
    return results


def run(engine, count):
    start = monotonic()
    rows = []
    for n in range(count):
        with TemporaryDirectory() as folder:
            rows.extend(batch(Path(folder), engine, n))
    print(json.dumps(dict(backend=engine, seconds=round(monotonic()-start, 3), tasks=len(rows),
                          denied=2*len(rows), results=rows)))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("engine", choices=("blood", "rust"))
    parser.add_argument("--batches", type=int, default=40)
    args = parser.parse_args()
    run(args.engine, args.batches)
