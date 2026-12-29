"""Offline Linux write latency. Run after building both release binaries.

Each pair starts in a fresh 40-task copy with 2,000 events on the target.
The contended case queues a dashboard review read and native backup before
each write. Setup, peer startup, verification and cleanup are outside timing.
"""
import argparse
from contextlib import ExitStack
import fcntl
import hashlib
import json
import math
from pathlib import Path
import shutil
import signal
import statistics
import subprocess as sp
import tempfile
import time

ROOT = Path(__file__).resolve().parents[1]
EVENTS, TASKS = 2_000, 40
REQUEST = ("--op", "ask", "--at", str(EVENTS), "request", "brief",
           "briefing", "coding", "draft", "write", "local.md", "1")
APPROVE = ("--op", "reserve", "--at", str(EVENTS + 1), "--balance", "100",
           "approve", "brief", str(EVENTS + 1), "synthetic review")


def require(ok, message):
    if not ok:
        raise RuntimeError(message)


def invoke(binary, store, *args):
    result = sp.run([binary, *args], env={"CENTER_DIR": str(store)},
                    capture_output=True, timeout=20, check=True)
    return result.stdout


def fixture(binary, store, grouped):
    invoke(binary, store, "new", ROOT / "examples/task.json", ROOT / "examples/skill.json")
    target = store / "brief.json"
    sibling = json.loads(target.read_bytes())
    names = ["brief"]
    for index in range(1, TASKS):
        name = sibling["spec"]["id"] = f"peer-{index}"
        names.append(name)
        (store / f"{name}.json").write_text(json.dumps(sibling))
    # Copy the native evidence shape while preserving unique replay receipts.
    invoke(binary, store, "evidence", "brief", "decision", "review", "Synthetic observation")
    task = json.loads(target.read_bytes())
    event, = task["history"]
    task["history"] = [
        dict(event, unix_seconds=1_700_000_000 + i,
             receipt=dict(event["receipt"], operation_id=f"event-{i+1}"))
        for i in range(EVENTS)]
    target.write_text(json.dumps(task))
    if grouped:
        invoke(binary, store, "envelope", "week", "100", *names)
    invoke(binary, store, "doctor")


def queued(process, lock):
    # Our own child has reached the native lock once its descriptor is open.
    # Keep setup time out of the writer sample, including cold peer startup.
    end = time.monotonic() + 10
    while process.poll() is None and time.monotonic() < end:
        for descriptor in Path(f"/proc/{process.pid}/fd").iterdir():
            try:
                if descriptor.readlink() == lock:
                    return
            except FileNotFoundError:
                pass
        time.sleep(.0005)
    raise RuntimeError("review or backup failed to reach the lock")


def sample(binary, store, args, code, snapshot=None):
    env = {"CENTER_DIR": str(store)}
    before = tuple((store / f).read_bytes() for f in ("brief.json", ".envelopes")) if snapshot else ()
    writer_first = False
    with ExitStack() as stack:
        peers = []
        gate = None
        if snapshot is not None:
            lock = store / ".lock"
            gate = stack.enter_context(lock.open("rb"))
            fcntl.flock(gate, fcntl.LOCK_EX)
            # Redirect large summaries to avoid holding a lock on a full pipe.
            for job in [("summary", "--json"), ("backup", snapshot)]:
                peer = stack.enter_context(sp.Popen([binary, *job], env=env, stdout=sp.DEVNULL))
                stack.callback(peer.kill)
                peers.append(peer)
                queued(peer, lock)
        start = time.monotonic_ns()
        writer = stack.enter_context(sp.Popen([binary, *args], env=env, stdout=sp.PIPE, stderr=sp.PIPE))
        stack.callback(writer.kill)
        if gate is not None:
            fcntl.flock(gate, fcntl.LOCK_UN)
        out, err = writer.communicate(timeout=20)
        elapsed = (time.monotonic_ns() - start) / 1e6
        require(writer.returncode == code and out.startswith(b"receipt "), (args, out, err))
        for peer in peers:
            require(peer.wait(timeout=20) == 0, peer.args)
        if snapshot is not None:
            inventory = json.loads((snapshot / ".inventory").read_bytes())
            revision = inventory["revisions"][inventory["ids"].index("brief")]
            original = int(args[args.index("--at") + 1])
            require(revision in (original, original+1), f"unexpected revision {revision}")
            writer_first = revision == original + 1
            # File locks serialize access without guaranteeing FIFO scheduling.
            files = ("brief.json", ".envelopes")
            expected = tuple((store / f).read_bytes() for f in files) if writer_first else before
            require(tuple((snapshot / f).read_bytes() for f in files) == expected,
                    f"mixed backup at revision {revision}")
            invoke(binary, snapshot, "doctor")
        return elapsed, writer_first


def measure(binary, root, grouped, contended, samples):
    seed = root / "seed"
    fixture(binary, seed, grouped)
    timings = {"request": [], "approve": []}
    first = dict.fromkeys(timings, 0)
    for trial in range(samples + 1):
        with tempfile.TemporaryDirectory(dir=root) as temp:
            store = shutil.copytree(seed, Path(temp) / "store")
            for label, args, code in (("request", REQUEST, 2), ("approve", APPROVE, 0)):
                if label == "approve":
                    view = json.loads(invoke(binary, store, "summary", "--json"))
                    stamp = next(t["funding"] for t in view["tasks"] if t["spec"]["id"] == "brief")
                    args = ("--funding", stamp, *args)
                dest = Path(temp) / label if contended else None
                elapsed, writer_first = sample(binary, store, args, code, dest)
                if trial:
                    timings[label].append(elapsed)
                    first[label] += int(writer_first)
            require(b"held 1c pending 0c available 99c" in invoke(binary, store, "costs", "brief"),
                    "reservation missing")
            require(len(json.loads((store / "brief.json").read_bytes())["history"]) == EVENTS + 2,
                    "unexpected revision")
    for label, values in timings.items():
        p95 = sorted(values)[math.ceil(.95 * samples) - 1] if samples >= 20 else None
        print(binary.name, "grouped" if grouped else "independent",
              "review+backup" if contended else "idle", label,
              "median_ms", round(statistics.median(values), 2),
              "p95_ms", round(p95, 2) if p95 is not None else "smoke-only",
              "max_ms", round(max(values), 2),
              "above_8s", sum(v > 8000 for v in values), "writer_first", first[label] if contended else "-", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--samples", type=int, default=20, help="Use 1 for a smoke check")
    args = parser.parse_args()
    require(args.samples > 0, "positive sample count required")
    print("Synthetic local writes, external cost $0, 540 s cap,", TASKS, "tasks,", EVENTS,
          "initial events, one warmup,", args.samples, "pairs per case, nearest-rank p95",
          flush=True)
    for name in ("center-blood", "center"):
        binary = ROOT / "target/release" / name
        print(name, "sha256", hashlib.sha256(binary.read_bytes()).hexdigest(), flush=True)
        for grouped, contended in ((False, False), (True, False), (True, True)):
            with tempfile.TemporaryDirectory(prefix="center-writes-") as tmp:
                measure(binary, Path(tmp), grouped, contended, args.samples)


if __name__ == "__main__":
    def stop(*_):
        raise TimeoutError("write benchmark exceeded its 540-second budget")

    signal.signal(signal.SIGALRM, stop)
    signal.alarm(540)
    main()
