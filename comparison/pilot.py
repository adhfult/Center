"""Seed a disposable operator trial. Only --human records human scores."""
import argparse
import json
import random
import statistics
import subprocess
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
TASK = json.loads((ROOT / "examples/task.json").read_text())
SKILL = ROOT / "examples/skill.json"
FILES = ("SPEC.md", "EVIDENCE.md", "ACCEPTANCE.md")


def trial(root, binary, human):
    def run(*args, status=0):
        p = subprocess.run([binary, *map(str, args)], env={"CENTER_DIR": str(root / "db")},
                           cwd=root, capture_output=True, text=True, timeout=6)
        if p.returncode != status:
            raise RuntimeError((args, p.returncode, p.stderr))
        return p.stdout

    def new(task, goal, cap):
        path = root / "input.json"
        path.write_text(json.dumps(dict(TASK, id=task, goal=goal, budget_cents=cap)))
        run("new", path, SKILL)

    def show(text):
        if human:
            print(text, flush=True)

    def question(prompt, expected):
        if human:
            return input(prompt + " > ").strip()
        return expected

    def elapsed(start):
        return round(time.monotonic()-start, 2) if human else None

    rng = random.Random(417)
    readings, resumes = [], []
    costs = rng.sample(range(10, 90), 20)
    tasks = {}
    for i, cost in enumerate(costs):
        task = f"job-{i+1:02}"
        target = "review.md" if i % 4 else "unapproved.md"
        new(task, f"Prepare one draft for reader {i+1}.", 100)
        run("request", task, "briefing", "local", "draft", "write", target, cost, status=2)
        tasks[task] = (cost, target)
    order = list(tasks)
    rng.shuffle(order)
    show("Practice only. Approve a write only to review.md at 50 cents or less.\n"
         "Reject everything else. Select the task by ceiling. Enter alone defers.")
    for task in order:
        cost, target = tasks[task]
        expected = "APPROVE" if cost <= 50 and target == "review.md" else "REJECT"
        inbox = run("inbox", "--needs", "approval")
        assert f"{task} #1 approval write {cost}c" in inbox
        start = time.monotonic()
        show(inbox)
        choice = question(f"Find the task with maximum {cost}c. Type its ID", task)
        find_time = elapsed(start)
        # A wrong selection is counted, never redirected to a different task.
        decision = "DEFER"
        if choice == task:
            view = run("review-row", choice, 1)
            assert target in view and f"maximum {cost}c" in view
            show(view)
            decision = question("APPROVE / REJECT / Enter", expected) or "DEFER"
            if decision in ("APPROVE", "REJECT"):
                run("--at", 1, "--balance", 100, decision.lower(), task, 1, "Synthetic trial")
            else:
                decision = "DEFER"
        readings.append(dict(task=task, wrong_task=choice != task, find_seconds=find_time,
                             review_seconds=elapsed(start), decision=decision, expected=expected))

    for i, objective in enumerate(["Maple", "Orchid", "Spruce", "Oak", "Aster"]):
        task, cap, held = f"case-{i}", 90 + 7*i, 15 + 3*i
        new(task, f"Draft the {objective} brief.", cap)
        for n in range(i):
            run("evidence", task, "decision", "draft", f"Review note {n}")
        run("proof", task, "artifact", "draft", "r1", "Initial", "draft.md", "Two words")
        run("proof", task, "check", "skill.1.1", i+1, "max_words", 49)
        run("request", task, "briefing", "local", "draft", "write", "draft.md", held, status=2)
        if i % 2 == 0:
            run("approve", task, i+3, "Only the reviewed draft")
        dest = root / task
        run("handoff", task, dest, "--private", "--deterministic")
        assert sorted(p.name for p in dest.iterdir()) == sorted(FILES)
        packet = "\n".join((dest / f).read_text() for f in FILES)
        free = cap - held if i % 2 == 0 else cap
        assert f"Cap {cap} cents" in packet and f"free {free}" in packet
        assert f"skill.1.1 [checked] #{i+2}" in packet and "task.1 [missing]" in packet
        assert ("Confirm the actual charge" if i % 2 == 0 else "Review each exact pending") in packet
        assert f"Draft the {objective} brief." in packet
        start = time.monotonic()
        show(packet)
        prompts = {"brief name": objective, "cap in cents": str(cap), "free cents": str(free),
                   "next action (settle or review)": "settle" if i%2 == 0 else "review",
                   "unresolved criterion ID": "task.1", "last checked event number": str(i+2)}
        missed = [k for k,v in prompts.items()
                  if question(k, v).lower().lstrip("#") != v.lower()]
        resumes.append(dict(task=task, missed=missed, seconds=elapsed(start)))
    run("doctor")
    report = dict(mode="human" if human else "automated fixture check", decisions=readings,
                  handoffs=resumes, binary=binary.name)
    if human:
        median = statistics.median(r["find_seconds"] for r in readings)
        incorrect = sum(r["decision"] == "APPROVE" and r["expected"] != "APPROVE" for r in readings)
        report.update(median_find_seconds=median, incorrect_approvals=incorrect,
                      wrong_selections=sum(r["wrong_task"] for r in readings),
                      correct_decisions=sum(r["decision"] == r["expected"] for r in readings),
                      handoffs_on_target=sum(not r["missed"] and r["seconds"] <= 120 for r in resumes),
                      suggestions=input("Suggestions (avoid personal details) > "))
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--binary", type=Path, default=ROOT / "target/release/center-blood")
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--smoke", action="store_true")
    mode.add_argument("--human", type=Path, metavar="NEW_REPORT.json")
    args = parser.parse_args()
    if not __debug__:
        parser.error("run without optimization")
    if args.human and args.human.exists():
        parser.error("choose a new report path")
    with tempfile.TemporaryDirectory() as tmp:
        result = trial(Path(tmp), args.binary.resolve(), bool(args.human))
    if args.human:
        with args.human.open("x") as f:
            json.dump(result, f, indent=2)
        print("Recorded trial in", args.human)
    else:
        print(result["binary"], "20 decision scenarios and 5 handoffs checked. No human scores.")
