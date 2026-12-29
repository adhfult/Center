"""Offline roadmap qualification on synthetic stores. Run on the device itself."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import json
import math
from pathlib import Path
import platform
import signal
from statistics import median
import subprocess
import tempfile
from threading import Event

ROOT = Path(__file__).resolve().parents[1]
SAMPLE = ROOT / "examples"
SPEC = json.loads((SAMPLE / "task.json").read_text())
SKILL = json.loads((SAMPLE / "skill.json").read_text())
QUERIES = (
    "cold restart", "citation missing", "quote ambiguity", "manual override",
    "budget review", "pilot feedback", "restore drill", "coverage gap",
    "scope change", "handoff ready",
)
LIMITS = {"inbox_ms": 250, "show_ms": 150, "rss_kib": 64 * 1024, "search_ms": 300}


def require(ok, message):
    if not ok:
        raise RuntimeError(message)


def request(permission="write", tool="draft", cost=5):
    return dict(op="request", skill="briefing", role="local", tool=tool,
                permission=permission, target="synthetic draft", ceiling_cents=cost)


def evidence(i, text):
    return dict(op="evidence", kind="decision", reference=f"case-{i}", detail=text)


def mixed(n):
    for i in range(0, n, 10):
        yield request(), "pending"
        yield dict(op="approve", id=i + 1, reason="Reviewed"), "allowed"
        yield request(cost=100), "over_budget"
        yield dict(op="settle", id=i + 1, actual_cents=0), None
        yield request(), "pending"
        yield dict(op="reject", id=i + 5, reason="Out of scope"), None
        yield request("read", "notes", 0), "allowed"
        yield request("publish", "draft", 0), "forbidden"
        yield evidence(i, "Synthetic review"), None
        yield request(), "pending"


def search_data():
    for i in range(10_000):
        index = i % 1000
        subject = QUERIES[index] if index < len(QUERIES) else "routine update"
        yield evidence(i, f"Reviewed {subject} for synthetic item {i}"), None


def seed(folder, name, events):
    # Stream the history to keep fixture generation small on a 4 GiB host.
    task = {"version": 1, "spec": dict(SPEC, id=name), "skills": [SKILL]}
    with (folder / f"{name}.json").open("x") as out:
        out.write(json.dumps(task)[:-1] + ',"history":[')
        for i, (action, verdict) in enumerate(events):
            if i:
                out.write(",")
            out.write(json.dumps(dict(unix_seconds=1700000000 + i,
                                      action=action, verdict=verdict)))
        out.write("]}")


def summary(rows):
    ns = sorted(r[0] for r in rows)
    return {"median_ms": median(ns) / 1e6, "p95_ms": ns[math.ceil(len(ns) * .95) - 1] / 1e6,
            "peak_kib": max(r[1] for r in rows), "samples_ns_kib": rows}


class Suite:
    def __init__(self, exe, root, meter, samples):
        self.exe, self.root, self.meter, self.samples = exe, root, meter, samples

    def call(self, folder, *args, expected=0, measure=False):
        cmd = [self.exe, *args]
        if measure:
            cmd.insert(0, self.meter)
        p = subprocess.run(cmd, cwd=self.root, env={"CENTER_DIR": str(folder), "LC_ALL": "C.UTF-8"},
                           capture_output=True, text=True, timeout=12)
        require(p.returncode == expected,
                f"{cmd} returned {p.returncode}: {p.stderr[:300]} {p.stdout[:120]}")
        if not measure:
            return p.stdout
        ns, rss, code = map(int, p.stdout.split())
        require(code == 0 and ns > 0 and rss > 0, f"invalid measurement: {cmd} {p.stdout}")
        return ns, rss

    def rows(self, folder, *args):
        result = json.loads(self.call(folder, *args, "--json"))
        require(not result["incomplete"] and not result["errors"], "incomplete projection")
        return result["rows"]

    def inbox(self, size, iteration):
        folder = self.root / f"inbox-{size}-{iteration}"
        folder.mkdir()
        for i in range(size - 1):
            seed(folder, f"task-{i}", [(request(), "pending")])
        self.call(folder, "new", SAMPLE / "task.json", SAMPLE / "skill.json")
        self.call(folder, "request", "brief", "briefing", "local", "draft",
                  "write", "draft", "5", expected=2)

        def verify():
            rows = self.rows(folder, "inbox")
            require(len(rows) == size and len({r["task"] for r in rows}) == size
                    and all(r["need"] == "approval" and r["ceiling_cents"] == "5" for r in rows),
                    "inbox lost or duplicated a proposal")

        verify()
        ready, stop = Event(), Event()

        def write():
            count = 0
            while not stop.is_set():
                self.call(folder, "evidence", "brief", "decision", f"note-{count}", "Synthetic")
                count += 1
                ready.set()
            return count

        with ThreadPoolExecutor(max_workers=1) as pool:
            writer = pool.submit(write)
            try:
                if not ready.wait(12):
                    stop.set()
                    writer.result()
                    raise RuntimeError("writer failed to start")
                samples = [self.call(folder, "inbox", "--json", measure=True)
                           for _ in range(self.samples)]
            finally:
                stop.set()
            appends = writer.result()
        verify()
        state = json.loads((folder / "brief.json").read_text())
        require(state["version"] == 2 and appends >= 2 and len(state["history"]) == appends + 1,
                "expected a live v2 writer and complete history")
        return dict(summary(samples), writer_appends=appends)

    def history(self, n):
        folder = self.root / f"history-{n}"
        folder.mkdir()
        seed(folder, "brief", mixed(n))
        view = self.call(folder, "show", "brief")
        require(f"pending {n // 10}\n" in view and "available $1.00" in view,
                "incorrect replay balances or pending count")
        samples = [self.call(folder, "show", "brief", measure=True) for _ in range(self.samples)]
        return dict(summary(samples), pending=n // 10)

    def search(self):
        folder = self.root / "evidence"
        folder.mkdir()
        seed(folder, "brief", search_data())
        results = []
        for i, query in enumerate(QUERIES):
            rows = self.rows(folder, "search", query)
            require(sorted(r["event"] for r in rows) == list(range(i + 1, 10001, 1000)),
                    f"wrong search matches for {query}")
            ns, rss = self.call(folder, "search", query, "--json", measure=True)
            results.append(dict(query=query, ms=ns / 1e6, peak_kib=rss))
        return results

    def run(self, device):
        self.root.mkdir()
        inbox = {str(n): [self.inbox(n, i) for i in range(3 if n == 100 else 1)]
                 for n in (100, 1000)}
        history = {str(n): self.history(n) for n in (2000, 10000, 50000)}
        search = self.search()
        peak = max(r["peak_kib"] for r in history.values())
        slow = sum(r["ms"] > LIMITS["search_ms"] for r in search)
        lock = all(r["p95_ms"] > LIMITS["inbox_ms"] for r in inbox["100"])
        triggers = {
            "inbox_main": lock if device == "main" else None,
            "replay": history["10000"]["p95_ms"] > LIMITS["show_ms"] or peak > LIMITS["rss_kib"],
            "search_index": slow >= 3,
        }
        return dict(inbox=inbox, show=history, search=search, slow_queries=slow,
                    triggers=triggers if self.samples >= 20 else None)


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--rust", type=Path, default=ROOT / "target/release/center")
    p.add_argument("--blood", type=Path, default=ROOT / "target/release/center-blood")
    p.add_argument("--only", choices=("rust", "blood"), help="single-binary diagnostic")
    p.add_argument("--device", choices=("main", "arm64", "other"), default="other")
    p.add_argument("--smoke", action="store_true", help="two samples, suppress thresholds")
    args = p.parse_args()
    host = platform.machine().lower()
    require(platform.system() == "Linux", "requires Linux wait4 RSS units")
    if args.device == "arm64":
        require(host in ("aarch64", "arm64"), "run directly on a Linux ARM64 host")
    results = {}
    samples = 2 if args.smoke else 20
    with tempfile.TemporaryDirectory(prefix="center-qualification-") as temp:
        root = Path(temp)
        meter = root / "meter"
        subprocess.run(["cc", "-O2", "-Wall", "-Werror", ROOT / "comparison/measure.c",
                        "-o", meter], check=True, timeout=15)
        for name, binary in (("rust", args.rust), ("blood", args.blood)):
            if args.only and args.only != name:
                continue
            exe = binary.resolve(strict=True)
            if args.device == "arm64":
                with exe.open("rb") as f:
                    header = f.read(20)
                require(header[:6] == b"\x7fELF\x02\x01" and header[18:20] == b"\xb7\x00",
                        f"{name} is not a native little-endian AArch64 ELF")
            results[name] = Suite(exe, root / name, meter, samples).run(args.device)
    print(json.dumps(dict(version=1, linux_arch=host, device=args.device,
                          samples=samples, limits=LIMITS, results=results), indent=2))


if __name__ == "__main__":
    signal.alarm(580)
    main()
