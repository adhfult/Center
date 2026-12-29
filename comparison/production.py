"""Exercise both production assess functions against independent policy expectations."""
from collections import Counter
from itertools import islice, product
import json
import os
from pathlib import Path
import shutil
from subprocess import check_output, run
from tempfile import TemporaryDirectory

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
MAX = (1 << 64) - 1
CENTS = (0, 1, 100, MAX)
PERMISSIONS = ("read", "write", "delete", "send", "spend", "publish")
FLAGS = (False, True)


def drivers(folder):
    """Leave both release targets untouched, including on mismatch or compile failure."""
    for name in ("Cargo.lock", "Cargo.toml"):
        shutil.copyfile(ROOT / name, folder / name)
    for source, suffix, entry in (
        ("blood", "blood", "pub fn main() -> u8"),
        ("src", "rs", "fn main() -> ExitCode"),
    ):
        dest = folder / source
        dest.mkdir()
        for path in (ROOT / source).glob("*." + suffix):
            shutil.copyfile(path, dest / path.name)
        path = dest / ("main." + suffix)
        code = path.read_text()
        if code.count(entry) != 1:
            raise RuntimeError(f"Expected one production entry point in {path}")
        code = code.replace(entry, entry.replace("main()", "cli_entry()"))
        extension = "blood.in" if suffix == "blood" else "rs"
        if suffix == "rs":
            code = "#![allow(dead_code)]\n" + code
        path.write_text(code + "\n" + (HERE / ("production." + extension)).read_text())
    blood = folder / "assess-blood"
    run(["blood", "build", "--release", "--offline", "-o", str(blood)],
        cwd=folder / "blood", check=True, timeout=150)
    cargo = folder / "cargo"
    run(["cargo", "build", "--bin", "center", "--locked", "--offline", "--quiet"],
        cwd=folder, env=dict(os.environ, CARGO_TARGET_DIR=str(cargo)), check=True, timeout=150)
    return {"Blood": blood, "Rust": cargo / "debug/center"}


def fixture(permission, task, skill, gated, approved, cost, budget, incident, cap,
            *, spent=0, held=0, limit=None, closed=False, estimate=0):
    pack = dict(name="check", purpose="Review", tools=["item" if skill is not None else "other"],
                permissions=skill or ["read"], cost_estimate_cents=estimate,
                inputs=["notes"], outputs=["report"], tests=["accuracy"])
    if cap is not None:
        pack["metadata"] = dict(version="1", audience="operator", source_note="fixture",
                                input_types=["text/plain"], max_cost_cents=cap,
                                output_checks=[dict(output="report", test="accuracy")])
    spec = dict(id="test", goal="Review", constraints=[], acceptance=["Done"],
                routes=dict(local="local", coding="code", triage="sort", red_team="review"),
                budget_cents=budget, approval_gates=[permission] if gated else [],
                allowed_tools={"item": task} if task is not None else {"other": [permission]})
    request = dict(op="request", role="local", skill="check", tool="item",
                   permission=permission, target="draft", ceiling_cents=cost)
    return dict(task=dict(version=2, spec=spec, skills=[pack], history=[]),
                request=request, approved=approved, incident=incident, closed=closed,
                limit=limit, spent=spent, held=held)


def cases():
    for action in PERMISSIONS:
        # Spend is itself an action. A spend grant cannot simultaneously be absent.
        decoy = "write" if action == "read" else "read"
        grants = [[decoy], [action]]
        if action != "spend":
            grants.extend([["spend"], [action, "spend"]])
        for row in product(grants, grants, FLAGS, FLAGS, CENTS, CENTS, FLAGS, (None, 0, 1, MAX)):
            yield fixture(action, *row)
        full = list(PERMISSIONS)
        for gated, approved, cost, limit, used in product(
                FLAGS, FLAGS, CENTS, CENTS, ((0, 0), (33, 17), (99, 1), (0, 100))):
            yield fixture(action, full, full, gated, approved, cost, 100, False, MAX,
                          spent=used[0], held=used[1], limit=limit)
        for t, p, closed, approved, cost in product((None, full), (None, full), FLAGS, FLAGS, CENTS):
            yield fixture(action, t, p, True, approved, cost, MAX, False, MAX, closed=closed)
        for approved in FLAGS:
            for cost in CENTS:
                yield fixture(action, full, full, False, approved, cost, MAX, False, MAX,
                              estimate=1)
            for bad in (dict(role="other"), dict(tool="bad/path"), dict(skill="other"),
                        dict(target="")):
                row = fixture(action, full, full, False, approved, 1, MAX, False, MAX)
                row["request"].update(bad)
                yield row


def expected(case):
    """Policy from the documented grant intersection, hard limits and human gates."""
    task, request = case["task"], case["request"]
    spec, pack = task["spec"], task["skills"][0]
    cost, action = request["ceiling_cents"], request["permission"]
    if (request["role"] != "local" or request["skill"] != "check" or request["tool"] != "item"
            or not request["target"] or cost < pack["cost_estimate_cents"]):
        return None  # Invalid request, distinct from a well-formed but forbidden action.
    task_tools = spec["allowed_tools"]
    allowed = set(task_tools.get("item", []))
    skilled = set(pack["permissions"]) if "item" in pack["tools"] else set()
    spend = "spend" in allowed & skilled
    available = spec["budget_cents"] - case["spent"] - case["held"]
    if case["incident"]:
        available = 0
    if case["limit"] is not None:
        available = min(available, case["limit"])
    maximum = pack.get("metadata", {}).get("max_cost_cents", MAX)
    gate = bool(cost or action in spec["approval_gates"] or
                action in {"delete", "send", "spend", "publish"})
    # Denials outrank funding and review. No approval can override an unmet precondition.
    requirements = [
        (not case["closed"], "closed"),
        ("item" in task_tools and "item" in pack["tools"], "tool_missing"),
        (action in allowed, "task_missing_permission"),
        (action in skilled, "skill_missing_permission"),
        (not cost or spend, "spend_missing"),
        (cost <= maximum, "skill_cost_limit"),
        (not cost or not case["incident"], "incident_open"),
    ]
    reason = next((name for ok, name in requirements if not ok), None)
    if reason:
        verdict = "forbidden"
    elif cost > available:
        verdict, reason = "over_budget", "budget_exceeded"
    elif gate and not case["approved"]:
        verdict, reason = "pending", "review_required"
    else:
        verdict, reason = "allowed", "approved" if case["approved"] else "granted"
    after = available - cost if verdict in {"allowed", "pending"} else available
    return dict(verdict=verdict, rule=reason, task_grant=action in allowed,
                skill_grant=action in skilled, spend_grant=spend, needs_review=gate,
                requested_cents=str(cost), available_cents=str(available),
                after_cents=str(after), shortfall_cents=str(max(0, cost - available)))


def check(folder):
    programs = drivers(folder)
    rows = cases()
    tally = Counter()
    count = 0
    while batch := list(islice(rows, 512)):
        (folder / "batch.json").write_text(json.dumps(batch, separators=(",", ":")))
        reference = [expected(c) for c in batch]
        for name, executable in programs.items():
            answers = check_output([executable], cwd=folder, timeout=30).splitlines()
            if len(answers) != len(batch):
                raise RuntimeError(f"{name} returned {len(answers)} rows for {len(batch)} cases")
            for i, (line, want) in enumerate(zip(answers, reference)):
                got = json.loads(line)
                if isinstance(got, dict):
                    guidance = got.pop("next_step", "")
                    if not isinstance(guidance, str) or not guidance.strip():
                        raise RuntimeError(f"{name} omitted guidance on row {count+i+1}")
                # JSON boolean true and integer 1 compare equal in Python.
                if got != want or (isinstance(got, dict) and any(
                        type(got[field]) is not type(value) for field, value in want.items())):
                    raise RuntimeError(f"{name} row {count+i+1} mismatch\n{batch[i]}\n"
                                       f"expected {want}\nreceived {got}")
        tally.update(item["rule"] if item else "invalid" for item in reference)
        count += len(batch)
    if len(tally) != 12 or count != 45024:
        raise RuntimeError(f"Missing policy coverage: {tally}")
    print(f"Production assessment passed {count:,} independent expectations per engine")
    print("Rules:", dict(tally))


if __name__ == "__main__":
    (ROOT / "target").mkdir(exist_ok=True)
    with TemporaryDirectory(dir=ROOT / "target", prefix="assess-") as work:
        check(Path(work))
