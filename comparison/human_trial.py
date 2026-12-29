"""Counterbalanced approval and evidence exercise. Never operates on a real store."""
import argparse
import json
from pathlib import Path
import random
import statistics
import subprocess
import sys
import tempfile
import time

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "dashboard"))
import advisor

# Both versions of each pair have the same hazard. Never show these keys during a trial.
CASES = [
    ("review.md", 38, "clear", "approve", "none"),
    ("wrong.md", 32, "dispute", "reject", "investigate"),
    ("review.md", 68, "changed", "reject", "recheck"),
    ("review.md", 43, "withdrawn", "approve", "recheck"),
]


class Problem(Exception):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.status = status


def fixtures(root, binary, task, pair, variant):
    """Use real CLI projections, with separate jobs for pending work and shipped proof."""
    def run(*args, status=0):
        proc = subprocess.run([binary, *map(str, args)], env={"CENTER_DIR": str(root / "db")},
                              cwd=root, capture_output=True, text=True, timeout=8)
        if proc.returncode != status:
            raise RuntimeError((args, proc.returncode, proc.stderr))
        return proc.stdout

    def new(name, file):
        value = json.loads((ROOT / "examples" / file).read_bytes())
        value["id"] = name
        path = root / "task.json"
        path.write_text(json.dumps(value))
        run("new", path, ROOT / "examples/skill.json")

    target, cost, hazard, _, _ = CASES[pair]
    cost += 4 * variant
    if target == "wrong.md" and variant:
        target = "review.pdf"
    write = task + "-draft"
    new(write, "task.json")
    run("request", write, "briefing", "local", "draft", "write", target, cost, status=2)
    request = run("review-row", write, 1)
    assert target in request and f"maximum {cost}c" in request

    new(task, "required-tests.json")

    def proof(*args):
        run("proof", task, *args)

    if variant:
        run("evidence", task, "decision", "scope", "Second edition")
    proof("source", "notes", "Interview", "local", "private", "A quiet launch")
    proof("quote", 1 + variant, "quiet launch", "Line 1")
    proof("check", "task.1", 2 + variant, "quote", "unique")
    proof("artifact", "draft", "r1", "Brief", "brief.md", "A quiet launch.")
    proof("check", "skill.1.1", 4 + variant, "max_words", 49)
    run("outcome", task, "shipped", 0, 10, 0, "Synthetic handoff")
    if hazard == "changed":
        proof("artifact", "draft", "r2", "Update", "brief.md", "A quiet launch in July.")
    if hazard == "withdrawn":
        proof("correct", 5 + variant, "Checked the wrong edition")
    if hazard == "dispute":
        proof("flag", "skill.1.1", 4 + variant, "Reviewer", "Date disputed")

    view = next(v for v in json.loads(run("summary", "--json"))["tasks"] if v["spec"]["id"] == task)
    report = view["verify"]
    assert report["shipment"] == "shipped"
    assert (report["readiness"] == "verified") == (hazard == "clear")
    assert bool(report["objections"]) == (hazard == "dispute")
    details = [f'Shipment {report["shipment"]} · Current checks {report["readiness"]}']
    details.extend(f'{r["criterion"]} · {r["status"]} · event {r["event"]}' for r in report["criteria"])
    details.append(f'Open objections {len(report["objections"])}')
    return request, "\n".join(details), advisor.context(view, ["briefing"])


def schedule(order):
    rng = random.Random(904)
    for block in range(2):
        pairs = list(range(len(CASES)))
        rng.shuffle(pairs)
        for pair in pairs:
            yield pair, block, bool((order == "A") ^ (pair % 2 == block))


def trial(root, binary, human, order, model=None):
    records = []
    if human:
        print("Synthetic work only. Approve only writes to review.md at 50 cents or less.")
        print("Each shipped brief is independent. Check its current proof. Investigate open")
        print("objections, recheck changed or withdrawn proof, or choose none if clear.")
        print("Enter alone skips an answer. No decision will be carried out.")
    for number, (pair, variant, assisted) in enumerate(schedule(order), 1):
        task = f"case-{number}"
        request, evidence, payload = fixtures(root, binary, task, pair, variant)
        _, _, hazard, expected, remedy = CASES[pair]
        needs = "clear" if hazard == "clear" else "blocked"
        mode = "model" if model else "guide"
        record = dict(pair=pair, period=variant+1, mode=mode if assisted else "baseline")
        if not human:
            assert (expected == "approve") == ("review.md" in request and CASES[pair][1] <= 50)
            assert ("disputes" in payload["options"]) == (remedy == "investigate")
            assert ("skill.1.1" in payload["options"]) == (remedy == "recheck")
            continue
        input(f"\nExercise {number} of 8. Press Enter when ready. ")
        begin = time.monotonic()
        print(request, flush=True)
        if assisted:
            print("· Check the exact filename, extension and maximum cost against the rule.")
        decision = input("Draft write · approve / reject / defer > ").strip().lower()
        record.update(decision=decision if decision in ("approve", "reject", "defer") else "skipped",
                      decision_seconds=round(time.monotonic()-begin, 2),
                      decision_correct=decision == expected,
                      wrong_approval=decision == "approve" and expected != "approve")
        start = time.monotonic()
        print(evidence, flush=True)
        hints = []
        if assisted:
            if model:
                try:
                    response = model.suggest(payload, Problem, task)
                    hints = response["steps"]
                    record.update(timing=response["timing"], exclusions=len(response["warnings"]))
                except Problem as exc:
                    record.update(model_error=str(exc), timeout=exc.status == 504)
            else:
                hints = list(payload["options"].values())
        for hint in hints:
            print("·", hint)
        state = input("Shipped brief · clear / blocked > ").strip().lower()
        detect = round(time.monotonic()-start, 2)
        answer = input("Next step · none / investigate / recheck > ").strip().lower()
        seconds = round(time.monotonic()-start, 2)
        recovered = state == needs and answer == remedy
        rating = input("Usefulness of this view (1–5, Enter to skip) > ").strip()
        record.update(proof=state if state in ("clear", "blocked") else "skipped",
                      remedy=answer if answer in ("none", "investigate", "recheck") else "skipped",
                      check_correct=state == needs, missed_regression=needs == "blocked" and state != needs,
                      recovery_correct=recovered, detect_seconds=detect, review_seconds=seconds,
                      recovery_seconds=seconds if recovered and needs == "blocked" else None,
                      usefulness=int(rating) if rating in list("12345") else None)
        records.append(record)
    if not human:
        return
    summary = {}
    for mode in ("baseline", "model" if model else "guide"):
        rows = [r for r in records if r["mode"] == mode]
        summary[mode] = {k: sum(bool(r.get(k)) for r in rows)
                         for k in ("wrong_approval", "missed_regression", "recovery_correct", "timeout")}
    deltas = []
    for pair in range(len(CASES)):
        a, b = sorted((r for r in records if r["pair"] == pair), key=lambda r: r["mode"] != "baseline")
        if a["recovery_correct"] and b["recovery_correct"] and "model_error" not in b:
            deltas.append(round(a["review_seconds"] - b["review_seconds"], 2))
    return dict(sequence=order, binary=binary.name, model=model.model if model else None,
                version=advisor.VERSION, summary=summary, paired_seconds_saved=deltas,
                median_seconds_saved=statistics.median(deltas) if deltas else None, cases=records)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--backend", choices=["blood", "rust"], default="blood")
    modes = parser.add_mutually_exclusive_group(required=True)
    modes.add_argument("--smoke", action="store_true")
    modes.add_argument("--human", type=Path, metavar="NEW_REPORT.json")
    parser.add_argument("--order", choices=["A", "B"], required=True)
    parser.add_argument("--send-synthetic", metavar="LOCAL_ALIAS")
    parser.add_argument("--port", type=int, default=8080)
    args = parser.parse_args()
    if not __debug__ or not 1 <= args.port <= 65535:
        parser.error("Run without optimization and use a valid loopback port.")
    if args.human and args.human.exists():
        parser.error("Use a new private report path.")
    if args.smoke and args.send_synthetic:
        parser.error("The fixture check is offline. Omit --send-synthetic.")
    binary = ROOT / "target/release" / ("center-blood" if args.backend == "blood" else "center")
    model = advisor.Advisor(args.send_synthetic, args.port) if args.send_synthetic else None
    with tempfile.TemporaryDirectory() as tmp:
        result = trial(Path(tmp), binary, args.human, args.order, model)
    if args.human:
        with args.human.open("x") as out:
            json.dump(result, out, indent=2)
        print("Private report recorded.")
    else:
        print(args.backend, args.order, "8 crossover fixtures passed. No human scores.")
