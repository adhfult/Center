"""Real binaries, isolated stores, crash recovery and mixed-writer checks."""
import json
import os
import select
import subprocess as sp
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BINS = [Path(p).resolve() for p in sys.argv[1:]]
TASK = json.loads((ROOT / "examples/task.json").read_text())
PACK = ROOT / "examples/skill.json"
MAX = 2**64 - 1


class Store:
    def __init__(self, root, first, second):
        self.root, self.first, self.second = root, first, second
        root.mkdir()
        self.db = root / "db"

    def call(self, *a, code=0, other=False, db=None, extra=None, stdin=""):
        exe = self.second if other else self.first
        p = sp.run([exe, *map(str, a)], cwd=self.root, text=True, capture_output=True,
                   timeout=6, input=stdin, env={"CENTER_DIR": str(db or self.db),
                                               "LC_ALL": "C.UTF-8", **(extra or {})})
        assert p.returncode == code, (exe, a, code, p.returncode, p.stdout, p.stderr)
        return p.stdout

    def create(self, name, **changes):
        task = self.root / "task.json"
        task.write_text(json.dumps(dict(TASK, id=name, **changes)))
        self.call("new", task, PACK)

    def data(self, *a, **kw):
        return json.loads(self.call(*a, "--json", **kw))

    def ask(self, name, amount=70, target="brief.md", **kw):
        return self.call("request", name, "briefing", "local", "draft", "write",
                         target, amount, code=2, **kw)

    def pair(self):
        for name in ("a", "b"):
            self.create(name)
            self.ask(name)
        self.call("envelope", "week52", 100, "a", "b")


def decisions(s):
    c = s.call
    s.create("a")
    path = s.db / "a.json"
    s.ask("a")
    s.ask("a", other=True)
    before = path.read_bytes()
    rows = s.data("inbox", "--permission", "write", "--needs", "approval")["rows"]
    assert [r["event"] for r in rows] == [1, 2]
    assert not s.data("inbox", "--min-cents", 71)["rows"]
    assert len(s.data("inbox", "--max-cents", 70, "--min-age", 0)["rows"]) == 2
    c("request", "a", "briefing", "local", "draft", "write", "a\u202eb", code=1)
    assert "pending 140c available 100c" in c("costs", "a")
    for perm in ("read", "write", "delete", "send", "spend", "publish"):
        args = ("preview", "a", "briefing", "local",
                "notes" if perm == "read" else "draft", perm, "target", 0)
        report = s.data(*args)
        assert report == s.data(*args, other=True)
        expected = {"read": "granted", "write": "review_required", "spend": "review_required"}
        assert report["current"]["rule"] == expected.get(perm, "task_missing_permission")
    assert path.read_bytes() == before
    op = ("--op", "keep", "--at", 2, "--balance", 100, "approve", "a", 1, "yes")
    receipt = c(*op)
    assert c(*op, other=True) == receipt
    c(*op[:-1], "changed", code=1)
    c("--op", "event-5", "approve", "a", 2, "no", code=1)
    c("--at", 2, "approve", "a", 2, "stale", code=1)
    c("--op", "x", "backup", "copy", code=1)
    for view in (("show", "a"), ("list",)):
        assert "available $0.30" in c(*view)
    q = s.data("explain", "a", 2)
    assert q == s.data("explain", "a", 2, other=True)
    assert q["original"]["rule"] == "review_required" and q["intervening"] == [3]
    assert q["current"]["shortfall_cents"] == "40"
    denied = ("--op", "deny", "approve", "a", 2, "too much")
    assert c(*denied, code=3) == c(*denied, other=True, code=3)
    c("approve", "a", 2, "again", code=1)
    c("usage", "a", 1, 1, 2, 3, "p1", 70000001, code=1)
    c("usage", "a", 1, 1, 2, 3, "p1", 69999999)
    c("usage", "a", 1, 1, 2, 3, "p1", 100, code=1)
    assert "threshold 50%" in c("costs", "a")
    c("incident", "a", 1, 76, "unverified")
    assert s.data("preview", "a", "briefing", "local", "draft", "write", "x", 1)["current"]["rule"] == "incident_open"
    c("settle", "a", 1, 70, code=1)
    c("resolve", "a", 1, 71, "bad", code=1)
    c("resolve", "a", 1, 65, "corrected", other=True)
    c("settle", "a", 1, 65, code=1)
    c("refund", "a", 1, 5, "partial")
    c("receipt", "a", 1, 65, "wrong", code=1)
    c("receipt", "a", 1, 60, "late")
    assert "settled 60c" in c("costs", "a")
    assert str(MAX**2+60) in c("costs", "a", MAX, MAX)
    for verb in ("expire", "supersede"):
        s.ask("a", 0)
        n = len(json.loads(path.read_bytes())["history"])
        c(verb, "a", n, "stale scope")
        c("approve", "a", n, "again", code=1)
    s.create("z", budget_cents=0)
    s.ask("z", 0)
    c("approve", "z", 1, "free")
    c("usage", "z", 1, 0, 0, 0, "free", 0)
    assert "threshold 100%" in c("costs", "z")
    s.create("max", budget_cents=MAX)
    s.ask("max", MAX)
    s.ask("max", MAX)
    assert str(2*MAX) in c("costs", "max")
    c("approve", "max", 1, "full")
    c("settle", "max", 1, 0)
    assert str(MAX) in c("costs", "max")
    s.create("unicode")
    target = "資料" * 180 + ".md"
    s.ask("unicode", 30, target)
    assert target in c("desk", stdin="r unicode 1\n\nq\n")
    for row in json.loads((ROOT/"examples/preview.json").read_bytes()):
        args = ("preview", "max", "briefing", "local", row["tool"], row["permission"], "x", row["amount"])
        report = s.data(*args)
        assert report["version"] == 1 and report["current"]["rule"] == row["rule"]
        assert report["current"]["requested_cents"] == row["amount"]


def recovery(s):
    s.create("a")
    s.ask("a", 20)
    c = s.call
    path = s.db / "a.json"
    t = json.loads(path.read_bytes())
    t["version"] = 1
    t["history"][0].pop("receipt")
    path.write_text(json.dumps(t))
    c("handoff", "a", "--shareable", code=1)
    assert not (s.root / "--shareable").exists()
    c("approve", "a", 1, "ok")
    original = path.read_bytes()
    assert "v1 -> v2" in c("migrate", "--preview")
    c("migrate", "next")
    assert path.read_bytes() == original
    s.db = s.root / "next"
    path = s.db / "a.json"
    assert "held 20c" in c("costs", "a", other=True)
    c("envelope", "week", 20, "a")
    c("evidence", "a", "decision", "scope", "keep local")
    assert "available $0.00" in c("list") and "free 0" in c("handoff", "a", "--preview")
    t = json.loads(path.read_bytes())
    t["history"][1]["unix_seconds"] = 1
    path.write_text(json.dumps(t))
    assert "REVIEW" in c("doctor")
    c("backup", "snapshot")
    c("restore", "snapshot", "restored", other=True)
    c("restore", "snapshot", "restored", code=1)
    for d in ("next", "snapshot", "restored"):
        assert (s.root / d).stat().st_mode & 0o077 == 0
    args = ("handoff", "a", "--preview", "--private", "--deterministic")
    assert c(*args) == c(*args, other=True, db=s.root / "restored")
    assert c("envelope") == c("envelope", other=True, db=s.root / "restored")
    truncated = json.loads((s.root / "snapshot/a.json").read_bytes())
    truncated["history"].pop()
    (s.root / "snapshot/a.json").write_text(json.dumps(truncated))
    c("restore", "snapshot", "truncated", code=1)
    assert not (s.root / "truncated").exists()
    (s.root / "snapshot/a.json").write_text("{}")
    c("restore", "snapshot", "bad", code=1)
    assert not (s.root / "bad").exists()
    for field, value in (("operation_id", "event-4"), ("rule", "granted"),
                         ("operation_id", "event-2")):
        bad = json.loads(json.dumps(t))
        bad["history"][0]["receipt"][field] = value
        path.write_text(json.dumps(bad))
        c("doctor", code=1)
    path.write_text(json.dumps(t))
    (s.db / ".envelopes").rename(s.db / "missing")
    c("doctor", code=1)
    c("backup", "no-ledger", code=1)
    c("envelope", "bypass", 100, "a", code=1)
    c("settle", "a", 1, 0, code=1)


def damage(s):
    c = s.call
    for cmd in [("doctor",), ("backup","bad"), ("migrate","oops")]:
        c(*cmd,code=1)
        assert not s.db.exists()
    s.create("a")
    s.create("b")
    c("envelope", "week", 50, "a", "b")
    assert s.data("summary",other=True)["groups"][0]["enrolled_at"] == [0,0]
    s.ask("a", 50)
    c("approve","a",1,"confirmed",other=True)
    c("settle","a",1,50)
    lost = s.db / "a.json"
    lost.rename(s.root/"displaced")
    c("doctor",other=True,code=1)
    spec=s.root/"task.json"
    spec.write_text(json.dumps(dict(TASK,id="a")))
    c("new",spec,PACK,code=1,other=True)
    assert not lost.exists()
    assert set(s.data("summary",code=1)["inbox"]["errors"])=={"a","b"}
    (s.root/"displaced").rename(lost)
    ledger = s.db/".envelopes"
    ledger.rename(s.root/"saved")
    c("doctor",code=1)
    c("request","b","briefing","coding","draft","write","new",75,other=True,code=1)
    c("migrate","damaged",code=1)
    assert not (s.root/"damaged").exists()
    (s.root/"saved").rename(ledger)
    c("doctor")
    c("request","b","briefing","coding","draft","write","new",1,other=True,code=3)
    # Old ledgers remain readable and can be upgraded in a fresh copy.
    group=json.loads(ledger.read_text())[0]
    group.pop("enrolled_at")
    ledger.write_text(json.dumps([group]))
    for id in ["a","b"]:
        path=s.db/(id+".json")
        child=json.loads(path.read_text())
        child.pop("enrollment")
        if id == "b": child["history"] = []  # no receipt can warn this idle sibling
        path.write_text(json.dumps(child))
    c("doctor")
    ledger.rename(s.root/"legacy-lost")
    c("envelope","fresh",100,"b",code=1)
    c("request","b","briefing","coding","draft","write","new",50,other=True,code=1)
    (s.root/"legacy-lost").rename(ledger)
    c("migrate","upgraded",other=True)
    c("doctor",db=s.root/"upgraded")
    assert "available 0c" in c("envelope",db=s.root/"upgraded")


def privacy(s):
    c = s.call
    s.create("a")
    path = s.db / "a.json"
    blob = path.read_bytes()
    bad = json.loads(blob)
    bad["spec"]["routes"] = list(bad["spec"]["routes"].values())
    path.write_text(json.dumps(bad))
    c("doctor", code=1)
    path.write_bytes(blob)
    c("proof", "a", "source", "s", "Interview", "local", "private", "SECRET_TEST")
    c("proof", "a", "quote", 1, "SECRET_TEST", "line 1")
    assert not s.data("search", "SECRET_TEST")["rows"]
    c("handoff", "a", "packet", "--private")
    assert not (s.root / "packet").stat().st_mode & 0o077
    c("evidence", "a", "test_pass", "quote matches notes", "ok")
    c("evidence", "a", "test_pass", "draft under 50 words", "ok")
    assert s.data("inbox")["rows"][0]["missing"] == 2
    assert len(s.data("search", "ok", "--label", "draft under 50 words")["rows"]) == 1
    (s.db / "bad.json").write_text('{"version":3}')
    view = s.data("inbox", code=1)
    assert view["incomplete"] and view["errors"] == ["bad"] and view["rows"]


def malformed(s):
    c = s.call
    for field in ("allowed_tools", "approval_gates"):
        spec = dict(TASK)
        spec[field] = {"notes":[{"read":None}]} if field == "allowed_tools" else [{"write":None}]
        (s.root/"bad.json").write_text(json.dumps(spec))
        c("new", "bad.json", PACK, code=1)
    assert not (s.db/"brief.json").exists()
    path = s.db/"brief.json"
    for field in ("action", "resume", "permission", "verdict", "kind", "status"):
        t = json.loads((ROOT/"examples/sample/state/brief.json").read_text())
        entries = t["history"]
        if field == "action":
            entries[4]["action"] = ["approve", 4, "yes"]
        elif field == "resume":
            entries[-1]["action"]["status"] = "parked"
            entries.append(dict(unix_seconds=1, action=dict(op="resume", unknown="foo"), verdict=None))
        elif field == "permission":
            entries[0]["action"][field] = {"read":None}
        elif field == "verdict":
            entries[0][field] = {"allowed":None}
        elif field == "kind":
            entries[1]["action"][field] = {"source":None}
        else:
            entries[-1]["action"][field] = {"shipped":None}
        path.write_text(json.dumps(t))
        c("doctor", code=1)


def race(s):
    s.pair()
    jobs = [sp.Popen([exe, "approve", name, "1", "yes"], env={"CENTER_DIR": str(s.db)},
                     stdout=sp.PIPE) for exe, name in zip((s.first, s.second), ("a", "b"))]
    assert sorted(p.wait(5) for p in jobs) == [0, 3]
    assert "available 30c" in s.call("envelope")
    assert s.call("list").count("available $0.30") == 2
    s.call("envelope", "week01", 100, "a", code=1)
    s.call("doctor", other=True)


def desk(s):
    s.pair()
    assert s.call("desk", stdin="r a 1\n\nr\n\nq\n").count("Deferred") == 2
    with sp.Popen([s.first, "desk"], env={"CENTER_DIR": str(s.db), "COLUMNS": "80",
                  "NO_COLOR": "1"}, stdin=sp.PIPE, stdout=sp.PIPE) as p:
        p.stdin.write(b"r a 1\n")
        p.stdin.flush()
        out = b""
        while b"anything else defers" not in out:
            assert select.select([p.stdout], [], [], 4)[0], out
            part = os.read(p.stdout.fileno(), 4096)
            assert part, out
            out += part
        assert b"brief.md" in out and b"write" in out and b"70" in out
        s.call("approve", "b", 1, "other", other=True)
        assert b"balance changed" in p.communicate(b"APPROVE\nyes\nq\n", timeout=5)[0]
    assert len(s.data("inbox", "--needs", "approval")["rows"]) == 1
    s.call("desk", stdin="i\nr a 1\nREJECT\nexceeds cap\nq\n")
    assert not s.data("inbox", "--needs", "approval")["rows"]


def crash(s, lib, point, parent, nth=1):
    if parent:
        s.create("a")
        s.create("b")
        cmd = ("envelope", "group", 100, "a", "b")
    else:
        s.pair()
        cmd = ("--op", "reserve", "--at", 1, "--balance", 100, "approve", "a", 1, "ok")
    # An emulator launcher injects its guest shim itself, after host startup.
    injection = {} if lib is None else {"LD_PRELOAD": str(lib)}
    s.call(*cmd, extra={**injection, "CENTER_TEST_STOP": point, "CENTER_TEST_NTH": str(nth)}, code=91)
    committed = nth > 1 or point.endswith("dir")
    if parent and committed and not (nth == 3 and point.endswith("dir")):
        # The ledger is durable. Until every child has its independent marker,
        # reject all approvals and repair only to a verified, fresh copy.
        s.call("doctor", other=True, code=1)
        s.call("request", "a", "briefing", "local", "draft", "write", "next", 10, code=1)
        s.call("request", "b", "briefing", "local", "draft", "write", "next", 10, code=1)
        s.call("migrate", "--preview", other=True)
        s.call("migrate", "recovered", other=True)
        s.db = s.root / "recovered"
    s.call("doctor", other=True)
    if parent:
        assert ("group" in s.call("envelope")) == committed
        if not committed:
            s.call(*cmd, other=True)
    else:
        assert ("available 30c" in s.call("envelope")) == committed
        assert s.call(*cmd, other=True) == s.call(*cmd)
        assert len(json.loads((s.db / "a.json").read_bytes())["history"]) == 2
        s.call("approve", "b", 1, "over", code=3)
        assert "available 30c" in s.call("envelope")


if __name__ == "__main__":
    assert len(BINS) == 2 and __debug__
    with tempfile.TemporaryDirectory() as tmp:
        lib = Path(tmp) / "interrupt.so"
        if os.getenv("CENTER_EMULATED_SHIM") == "1":
            lib = None
        else:
            sp.run(["cc", "-Wall", "-Werror", "-shared", "-fPIC", ROOT / "tests/interrupt.c",
                "-o", lib, "-ldl"], check=True, timeout=15)
        for i, exe in enumerate(BINS):
            def fresh(name):
                return Store(Path(tmp) / f"{i}-{name}", exe, BINS[1-i])
            for test in (decisions, recovery, damage, privacy, malformed, race, desk):
                test(fresh(test.__name__))
            for point in ("before-file", "after-file", "before-dir", "after-dir"):
                crash(fresh(point+"reserve"), lib, point, False)
                for nth in (1,2,3):
                    crash(fresh(point + str(nth)), lib, point, True, nth)
            print(exe.name, "decisions, recovery, privacy, sibling race, desk, 16 interruptions passed")
