"""Full CLI comparison. Run from the repository root with both release binaries."""
import argparse
import contextlib
import difflib
import fcntl
import json
import hashlib
import math
import os
from pathlib import Path
import re
import signal
from statistics import median
import subprocess
import tempfile
import time

ROOT = Path(__file__).resolve().parents[1]
RELEASE = ROOT / "target/release"
BINS = {"rust": RELEASE / "center", "blood": RELEASE / "center-blood"}
METER = ROOT / "target/measure"
EX = ROOT / "examples"
NEW = (0, "new", EX / "task.json", EX / "skill.json")
WRITE = ("request", "brief", "briefing", "coding", "draft", "write")
FLOW = [
    NEW, (0, "route", "brief", "local"),
    (0, "request", "brief", "briefing", "local", "notes", "read", "interview.txt"),
    (0, "evidence", "brief", "source", "notes", "Synthetic line 1"),
    (0, "evidence", "brief", "quote", "notes", 'A “quote” in café | 東京'),
    (2, *WRITE, "brief.md", "75"), (0, "show", "brief"),
    (0, "approve", "brief", "4", "Only this draft"),
    (3, *WRITE, "second.md", "26"),
    (3, "request", "brief", "briefing", "local", "draft", "publish", "public"),
    (0, "settle", "brief", "4", "42"),
    (0, "evidence", "brief", "file", "brief.md", "Six words"),
    (0, "evidence", "brief", "decision", "review", "Keep it local"),
    (0, "evidence", "brief", "test_pass", "quote matches notes", "Confirmed"),
    (0, "evidence", "brief", "test_pass", "draft under 50 words", "6"),
    (0, "outcome", "brief", "shipped", "250", "30", "3", "Synthetic result"),
    (0, "log", "brief"), (0, "list"), (0, "inspect", "brief"),
    (0, "handoff", "brief", "packet"),
]
REVIEW = [
    NEW, (0, "envelope", "trial", "90", "brief"),
    (0, "preview", *WRITE[1:], "brief.md", "75", "--json"),
    (2, *WRITE, "brief.md", "75"), (0, "explain", "brief", "1", "--json"),
    (0, "--op", "hold", "--at", "1", "approve", "brief", "1", "Reviewed"),
    (0, "--op", "hold", "--at", "1", "approve", "brief", "1", "Reviewed"),
    (3, *WRITE, "extra.md", "16"), (0, "usage", "brief", "1", "10", "5", "23", "p1", "41500000"),
    (0, "settle", "brief", "1", "42"), (0, "receipt", "brief", "1", "42", "invoice"),
    (0, "proof", "brief", "source", "notes", "Interview", "local", "private", "Quiet launch"),
    (0, "proof", "brief", "quote", "7", "Quiet", "line 1"),
    (0, "proof", "brief", "artifact", "draft", "r1", "Draft", "brief.md", "Quiet launch"),
    (0, "proof", "brief", "check", "task.1", "8", "quote", "unique"),
    (0, "proof", "brief", "check", "skill.1.1", "9", "max_words", "49"),
    (0, "verify", "brief", "--strict", "--json"),
    (0, "outcome", "brief", "shipped", "250", "30", "4", "Synthetic"),
    (0, "observe", "brief", "ship", "250", "10", "30", "2", "4", "Synthetic"),
    (0, "outcomes", "latest", "brief", "--json"),
    (0, "handoff", "brief", "packet", "--shareable", "--deterministic"),
    (0, "backup", "backup"), (0, "restore", "backup", "copy"), (0, "doctor")
]
SCALE = [
    (0, "show", "brief"),
    (0, "evidence", "brief", "decision", "review", "Append one more event"),
    (0, "handoff", "brief", "packet"),
]
EDGE = [
    NEW, (2, *WRITE, "a"), (0, "reject", "brief", "1", "hold off"),
    (1, "approve", "brief", "1", "no replay"),
    (0, "outcome", "brief", "parked", "0", "0", "0", "wait"),
    (0, "resume", "brief"), (2, *WRITE, "b", "100"),
    (0, "approve", "brief", "5", "full cap"), (1, "settle", "brief", "5", "101"),
    (0, "settle", "brief", "5", "100"), (3, *WRITE, "c", "1"),
    (0, "outcome", "brief", "killed", "0", "7", "0", "stopped"),
    (0, "log", "brief"), (0, "handoff", "brief", "packet"),
]

def require(condition, message):
    if not condition:
        raise RuntimeError(message)

@contextlib.contextmanager
def workspace(events=0):
    with tempfile.TemporaryDirectory(prefix="center-pair-") as name:
        root = Path(name)
        state = root / "data"
        state.mkdir(mode=0o700)
        if events:
            task = json.loads((EX / "sample/state/brief.json").read_text())
            task["history"] = [
                {"unix_seconds": 1700000000 + i, "action": {
                    "op": "evidence", "kind": "decision", "reference": f"item-{i}",
                    "detail": "Synthetic review for local replay and export testing."},
                 "verdict": None} for i in range(events)
            ]
            (state / "brief.json").write_text(json.dumps(task, indent=2) + "\n")
        yield root

def settings(root):
    return {"cwd": root, "env": {"CENTER_DIR": str(root / "data"), "LC_ALL": "C.UTF-8"}}

def normalized(text):
    return re.sub(r"(#\d+ @ )\d+", r"\1TIME", text)

def history(text):
    value = json.loads(text)
    for entry in value["history"]:
        require(type(entry["unix_seconds"]) is int and entry["unix_seconds"] > 0, "timestamp")
        entry["unix_seconds"] = 0
    return value

def reviewed(binary, root, args, stamps):
    # Capture once, outside timing. The exact retry must reuse the same view.
    if args[:2] == ["--op", "hold"]:
        if "hold" not in stamps:
            state = json.loads(subprocess.check_output(
                [binary, "summary", "--json"], **settings(root), text=True, timeout=6))
            stamps["hold"] = state["tasks"][0]["funding"]
        return [*args[:2], "--funding", stamps["hold"], *args[2:]]
    return args


def call(binary, root, case, stamps=None):
    expected, *args = case
    args = reviewed(binary, root, args, stamps if stamps is not None else {})
    result = subprocess.run([binary, *args], **settings(root), capture_output=True,
                            text=True, timeout=6)
    require(result.returncode == expected,
            f"{binary.name} {args}: expected {expected}, got {result.returncode}: {result.stderr} {result.stdout[:300]}")
    if args[0] == "inspect":
        return history(result.stdout)
    if args[-1] == "--json":
        return json.loads(result.stdout)
    if args[0] == "doctor":
        require(str(root / "data") in result.stdout, "diagnostics missing workspace")
        return result.stdout.replace(str(root / "data"), "WORKSPACE")
    return normalized(result.stdout)

def snapshot(root):
    files = {p.name: normalized(p.read_text()) for p in (root / "packet").iterdir()}
    require(set(files) == {"SPEC.md", "EVIDENCE.md", "ACCEPTANCE.md"}, "packet filenames")
    return history((root / "data/brief.json").read_text()), files

def parity(cases, events=0):
    baseline = None
    for order in [("rust",), ("blood",), ("rust", "blood"), ("blood", "rust")]:
        with workspace(events) as root:
            stamps = {}
            outputs = [call(BINS[order[i % len(order)]], root, step, stamps)
                       for i, step in enumerate(cases)]
            end, packet = snapshot(root)
            for binary in BINS.values():
                require(call(binary, root, (0, "inspect", "brief")) == end, "reader mismatch")
            if cases == FLOW:
                require("net $4.16/hr" in packet["ACCEPTANCE.md"] and
                        "available $0.58" in outputs[-3], "wrong settlement")
            current = json.dumps([outputs, end, packet], sort_keys=True, indent=2)
            if baseline is None:
                baseline = current
            if baseline != current:
                diff = difflib.unified_diff(baseline.splitlines(), current.splitlines())
                raise RuntimeError(f"{order} disagreement\n" + "\n".join(diff)[:1500])

def races():
    for iteration in range(12):
        with workspace() as root:
            call(BINS["rust" if iteration % 2 else "blood"], root, NEW)
            for binary in BINS.values():
                call(binary, root, (2, *WRITE, binary.name, "70"))
            with (root / "data/.lock").open("a") as guard:
                fcntl.flock(guard, fcntl.LOCK_EX)
                procs = [subprocess.Popen([binary, "approve", "brief", str(i), "checked"],
                                           **settings(root), stdout=subprocess.DEVNULL)
                         for i, binary in enumerate(BINS.values(), 1)]
                time.sleep(0.025)
                blocked = all(p.poll() is None for p in procs)
            codes = sorted(p.wait(timeout=6) for p in procs)
            require(blocked and codes == [0, 3], f"lock mismatch {blocked} {codes}")
            for binary in BINS.values():
                result = call(binary, root, (0, "show", "brief"))
                require("reserved $0.70   available $0.30   pending 0" in result, result)

def malformed():
    saved = (EX / "sample/state/brief.json").read_text()
    changes = [
        ('"goal": "Prepare', r'"goal": "\udfffPrepare'),
        ('"version": 1', '"version": 2'),
        ('"version": 1', '"version": 3'),
        ('"version": 1', '"version": 1, "version": 1'),
        ('"op": "request"', '"op": "request", "rogue": true'),
        ('"op": "request"', '"op": "request", "op": "request"'),
        ('"kind": "quote"', '"kind": "untrusted"'),
        ('"ceiling_cents": 0', '"ceiling_cents": -1'),
        ('"ceiling_cents": 0', '"ceiling_cents": 0.0'),
        ('"verdict": "pending"', '"verdict": "allowed"'),
        ('"draft": [', '"dr\\u0061ft": [], "draft": ['),
        ('"read"', '"shell"'),
        ('"role": "local"', '"role": "missing"'),
        ('"op": "settle"', '"op": "approve"'),
    ]
    with workspace() as root:
        path = root / "data/brief.json"
        for old, new in changes:
            text = saved.replace(old, new, 1)
            require(text != saved, old)
            path.write_text(text)
            for binary in BINS.values():
                call(binary, root, (1, "show", "brief"))
                require(path.read_text() == text, "invalid state mutated")
    return len(changes)

def verify():
    parity(REVIEW)
    parity(FLOW)
    parity(EDGE)
    parity(SCALE, 2000)
    print("Parity passed for v2 review, lifecycle, rejection/resume and 2,000-event cases in four writer orders")
    races()
    print("12 mixed lock races passed")
    print(malformed(), "malformed histories rejected by each CLI")


def measure(binary, events, cases):
    with workspace(events) as root:
        steps = []
        stamps = {}
        for expected, *args in cases:
            args = reviewed(binary, root, args, stamps)
            report = subprocess.check_output([METER, binary, *args], **settings(root),
                                             text=True, timeout=7)
            ns, rss, code = map(int, report.split())
            require(code == expected and ns > 0 and rss > 0, f"{binary} {args} {report}")
            steps.append([args[0], ns, rss])
        task, packet = snapshot(root)
        require(len(task["history"]) == (events + 1 if events else 13), "incomplete run")
        if cases == REVIEW:
            require("Readiness verified" in packet["ACCEPTANCE.md"] and
                    "free 48" in packet["SPEC.md"] and
                    history((root / "copy/brief.json").read_text()) == task, "review or restore mismatch")
        else:
            require("PASS #12" in packet["ACCEPTANCE.md"] if not events else
                    "Append one more event" in packet["EVIDENCE.md"], "incomplete export")
        return {"steps": steps, "state_bytes": (root / "data/brief.json").stat().st_size}

def summary(rows):
    elapsed = sorted(sum(item[1] for item in r["steps"]) / 1e6 for r in rows)
    peaks = [max(item[2] for item in r["steps"]) for r in rows]
    return {"median_ms": round(median(elapsed), 3),
            "p95_ms": round(elapsed[math.ceil(len(rows) * .95) - 1], 3),
            "median_peak_kib": median(peaks), "max_peak_kib": max(peaks),
            "state_bytes": median(r["state_bytes"] for r in rows)}

def bench(dest):
    subprocess.run(["cc", "-O2", "-Wall", "-Werror", ROOT / "comparison/measure.c",
                    "-o", METER], check=True, timeout=15)
    source = hashlib.sha256()
    for pattern in ["src/*.rs", "blood/*.blood", "Cargo.*", "comparison/full.py", "comparison/measure.c"]:
        for path in sorted(ROOT.glob(pattern)):
            source.update(str(path.relative_to(ROOT)).encode())
            source.update(hashlib.sha256(path.read_bytes()).digest())
    versions = {}
    for language, tool in [("rust", "rustc"), ("blood", "blood"), ("cc", os.getenv("BLOOD_CC") or "clang")]:
        versions[language] = subprocess.check_output([tool, "--version"], timeout=10, text=True).splitlines()[0]
    result = {"source_sha256": source.hexdigest(), "toolchain": versions,
              "binary_sha256": {name: hashlib.sha256(exe.read_bytes()).hexdigest() for name, exe in BINS.items()},
              "warmups": 2, "pairs": 32, "bytes": {name: exe.stat().st_size for name, exe in BINS.items()},
              "step_units": ["command", "nanoseconds", "peak_kib"], "runs": {}, "summary": {}}
    print("Executable bytes", result["bytes"])
    for scenario, size, cases in [("lifecycle", 0, FLOW), ("review", 0, REVIEW), ("history2000", 2000, SCALE)]:
        samples = {key: [] for key in BINS}
        for i in range(34):
            for name in (list(BINS) if i % 2 == 0 else list(reversed(BINS))):
                row = measure(BINS[name], size, cases)
                if i >= 2:
                    samples[name].append(row)
        stats = {k: summary(v) for k, v in samples.items()}
        result["runs"][scenario] = samples
        result["summary"][scenario] = stats
        print(scenario, stats)
    dest.parent.mkdir(exist_ok=True)
    dest.write_text(json.dumps(result, indent=1) + "\n")

if __name__ == "__main__":
    signal.alarm(590)
    p = argparse.ArgumentParser()
    p.add_argument("--bench", action="store_true", help="also time verified release binaries")
    p.add_argument("--results", type=Path, default=ROOT / "comparison/results/v2.json")
    options = p.parse_args()
    verify()
    if options.bench:
        bench(options.results)

