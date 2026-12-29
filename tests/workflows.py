"""Real binaries, isolated stores, crash recovery and mixed-writer checks."""
import hashlib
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
    # Seed the old hold before pinning the exact group member contents.
    t = json.loads(path.read_bytes())
    t["history"][1]["unix_seconds"] = 1
    path.write_text(json.dumps(t))
    c("envelope", "week", 20, "a")
    c("evidence", "a", "decision", "scope", "keep local")
    assert "available $0.00" in c("list") and "free 0" in c("handoff", "a", "--preview")
    committed = path.read_bytes()
    t = json.loads(committed)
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
    path.write_bytes(committed)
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
    group.pop("heads")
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


def enrollment(s):
    c = s.call
    for name in ("a", "b"):
        s.create(name)
        s.ask(name, 40)
    checked = ("envelope-checked", "week", 50)
    stale = ("a:1:0:0:100", "b:1:0:0:100")
    c("approve", "a", 1, "confirm", other=True)
    c(*checked, *stale, code=1)
    c("settle", "a", 1, 0, other=True)
    c("approve", "b", 1, "confirm", other=True)
    # The aggregate is still 40, but the hold belongs to a different task.
    for bad in ("a:3:40:0:100", "a:2:0:0:100", "a:3:0:1:100",
                "a:3:0:0:200", "a", "a:3:0:0:100:0", "a:3:0:0:100 "):
        c(*checked, bad, "b:2:40:0:100", code=1)
    c(*checked, "a:3:40:0:100", "b:2:0:0:100", code=1)
    assert not (s.db / ".envelopes").exists()
    assert "available 10c" in c(*checked, "a:3:0:0:100", "b:2:40:0:100")
    c(*checked, "a:3:0:0:100", "b:2:40:0:100", code=1)
    assert "pending" not in json.loads((s.db / ".envelopes").read_bytes())[0]
    assert "heads" not in s.data("summary")["groups"][0]
    c("doctor", other=True)


def rollback(s):
    # The initial writer is varied by the outer loop. Each substitution is
    # checked by both readers before the original, trusted file is restored.
    c = s.call
    s.pair()
    manifest = s.db / ".envelopes"

    def test_replacement(id, replacement):
        path = s.db / f"{id}.json"
        current = path.read_bytes()
        expected = len(json.loads(current)["history"])
        found = len(json.loads(replacement)["history"])
        group, = json.loads(manifest.read_bytes())
        assert group["heads"][group["members"].index(id)] == {
            "revision": expected, "sha256": hashlib.sha256(current).hexdigest()}
        path.write_bytes(replacement)
        sibling = "b" if id == "a" else "a"
        for other in (False, True):
            c("doctor", code=1, other=other)
            diagnostic = s.data("envelope-status", other=other)["members"]
            assert dict(id=id, group="week52", expected=expected, found=found,
                        status="mismatch") in diagnostic
            c("request", sibling, "briefing", "local", "draft", "write",
              "proposed", 1, other=other, code=1)
        assert set(s.data("summary", code=1)["inbox"]["errors"]) == {"a", "b"}
        assert len(json.loads(c("inspect", id))["history"]) == found
        for verb in ("backup", "migrate"):
            c(verb, "damaged", code=1, other=True)
            assert not (s.root / "damaged").exists()
        assert path.read_bytes() == replacement
        path.write_bytes(current)

    for id in ("a", "b"):
        path = s.db / f"{id}.json"
        enrolled = path.read_bytes()
        c("approve", id, 1, "confirmed")
        c("settle", id, 1, 15)
        test_replacement(id, enrolled)
        first = path.read_bytes()
        c("refund", id, 1, 10, "adjusted")
        test_replacement(id, first)
        s.ask(id, 10)
        c("approve", id, 5, "confirmed")
        c("incident", id, 5, 11, "excess")
        incident = path.read_bytes()
        c("resolve", id, 5, 7, "adjusted")
        test_replacement(id, incident)
        # Valid, same-length history and matching enrollment, wrong contents.
        altered = json.loads(path.read_bytes())
        altered["history"][1]["action"]["reason"] = "different"
        test_replacement(id, json.dumps(altered).encode())
    assert "available 76c" in c("envelope", other=True)
    assert c("envelope-status") == c("envelope-status", other=True)
    c("doctor", other=True)


def migrate_marked(s):
    c = s.call
    s.pair()
    ledger = s.db / ".envelopes"
    group, = json.loads(ledger.read_bytes())
    group.pop("heads")
    ledger.write_text(json.dumps([group]))
    for id in group["members"]:
        path = s.db / f"{id}.json"
        child = json.loads(path.read_bytes())
        child["enrollment"] = child["enrollment"].replace("v2/", "v1/")
        path.write_text(json.dumps(child))
    legacy = {p: p.read_bytes() for p in s.db.iterdir() if p.name != ".lock"}
    c("doctor", other=True)
    assert all(row["status"] == "legacy" and row["expected"] is None
               for row in s.data("envelope-status")["members"])
    c("approve", "a", 1, "needs migration", code=1)
    c("migrate", "--preview")
    c("migrate", "fresh", other=True)
    assert all(p.read_bytes() == raw for p, raw in legacy.items())
    c("doctor", db=s.root / "fresh")
    c("approve", "a", 1, "approved", db=s.root / "fresh")
    # Interrupted v1 enrollment: recover only at the exact entry revision.
    child.pop("enrollment")
    path.write_text(json.dumps(child))
    c("doctor", code=1)
    c("migrate", "repaired", other=True)
    c("doctor", db=s.root / "repaired")
    group["enrolled_at"][1] = 0
    ledger.write_text(json.dumps([group]))
    c("migrate", "wrong", code=1)


def interrupted_damage(s, lib):
    s.pair()
    c = s.call
    injection = {} if lib is None else {"LD_PRELOAD": str(lib)}
    cmd = ("--op", "reserve", "approve", "a", 1, "ok")
    c(*cmd, extra={**injection, "CENTER_TEST_STOP": "after-dir"}, code=91)
    ledger = s.db / ".envelopes"
    trusted, before = ledger.read_bytes(), (s.db / "a.json").read_bytes()
    assert not ledger.stat().st_mode & 0o077
    for change in ("index", "before", "body"):
        damaged = json.loads(trusted)
        entry = damaged[0]["pending"][0]
        entry[change] = 99 if change == "index" else "wrong"
        ledger.write_text(json.dumps(damaged))
        c("doctor", other=True, code=1)
        assert (s.db / "a.json").read_bytes() == before
    ledger.write_bytes(trusted)
    sibling = s.db / "b.json"
    good = sibling.read_bytes()
    sibling.write_bytes(good + b" ")
    c("doctor", other=True, code=1)
    assert (s.db / "a.json").read_bytes() == before
    sibling.write_bytes(good)
    # Recovery must durably flush a manifest first, even if the previous
    # writer died between its rename and directory sync.
    c(*cmd, extra={**injection, "CENTER_TEST_STOP": "after-dir"}, other=True, code=91)
    assert (s.db / "a.json").read_bytes() == before
    c(*cmd, extra={**injection, "CENTER_TEST_STOP": "after-dir", "CENTER_TEST_NTH": "2"},
      other=True, code=91)
    assert (s.db / "a.json").read_bytes() != before
    assert c(*cmd) == c(*cmd, other=True)
    assert "available 30c" in c("envelope")


def cohort_integrity(s):
    c = s.call
    for name in ("sale", "sibling", "unrelated"):
        s.create(name)
    c("envelope", "week", 100, "sale", "sibling")
    c("envelope", "separate", 100, "unrelated")
    c("outcome", "unrelated", "shipped", 10, 60, 4, "intact")
    c("outcome", "sale", "shipped", 5000, 60, 4, "original")
    sale = s.db / "sale.json"
    prior = sale.read_bytes()
    c("outcome", "sale", "shipped", 125, 60, 4, "correction", other=True)
    c("observe", "sale", "7d", 130, 0, 60, 7, 4, "week")
    c("observe", "sale", "30d", 140, 0, 60, 30, 4, "month")
    sibling = s.db / "sibling.json"
    for path, contents in ((sale, prior), (sale, sale.read_bytes().replace(b"month", b"other")),
                           (sibling, None)):
        original = path.read_bytes()
        assert original != contents
        if contents is None:
            path.unlink()
        else:
            path.write_bytes(contents)
        for point in ("ship", "7d", "30d", "latest"):
            for suffix in ((), ("--json",)):
                assert not c("outcomes", point, "unrelated", "sale", *suffix, code=1)
        assert s.data("outcomes", "latest", "unrelated")["total_net_cents"] == "10"
        path.write_bytes(original)
    assert s.data("outcomes", "latest", "sale")["total_net_cents"] == "140"


def funding_review(s):
    c = s.call
    for name in ("a", "b"):
        s.create(name)
        s.ask(name, 80)
    guard = ("--op", "choose", "--at", 1, "--balance", 100)
    approve = ("approve", "a", 1, "reviewed")
    def review():
        token = s.data("summary")["tasks"][0]["funding"]
        assert f"--funding {token}" in c("review-row", "a", 1, other=True)
        return (*guard, "--funding", token, *approve)
    old = review()
    c("envelope", "team", 100, "a", "b", other=True)
    c(*old, code=1)
    c(*guard, *approve, code=1)
    grouped = review()
    sibling = s.data("summary", other=True)["tasks"][1]["funding"]
    c(*guard, "--funding", sibling, *approve, code=1)
    c("approve", "b", 1, "okay", other=True)
    c("settle", "b", 1, 0, other=True)
    c(*grouped, code=1)
    assert s.data("inbox", "--needs", "approval")["rows"][0]["event"] == 1
    current = review()
    assert c(*current) == c(*current, other=True)
    assert "available 20c" in c("envelope")


def reviewed_loss(s):
    s.create("a")
    s.ask("a", 80)
    c = s.call
    c("approve", "a", 1, "approved")
    c("incident", "a", 1, 130, "statement")
    c("loss", "a", 1, 130, "invoice", "verified", other=True)
    c("envelope-checked", "pool", 200, "a:4:0:80:100", code=1)
    c("envelope-checked", "pool", 200, "a:4:0:130:100", other=True)
    assert "available 70c" in c("envelope")


def external_losses(s):
    c = s.call
    s.create("a")
    s.create("b")
    c("envelope", "team", 100, "a", "b")
    s.ask("a", 80)
    c("approve", "a", 1, "within cap")
    s.ask("b", 20)
    c("incident", "a", 1, 130, "disputed", other=True)
    assert "disputed 130c exposure 130c deficit 30c PAUSED" in c("envelope")
    assert all(t["available"] == "0" for t in s.data("summary")["tasks"])
    c("approve", "b", 1, "frozen", code=3, other=True)
    c("loss", "a", 1, 129, "wrong bill", "review", code=1)
    c("loss", "a", 1, 130, "missing reason", code=1)
    op = ("--op", "confirm", "loss", "a", 1, 130, "PRIVATE", "verified charge")
    assert c(*op) == c(*op, other=True)
    c("resolve", "a", 1, 80, "double settle", code=1)
    assert "PRIVATE" not in c("summary", "--json")
    assert "external loss 50c disputed 0c exposure 130c deficit 30c" in c("envelope")
    assert "net 130c unused 0c" in c("costs", "a", other=True)
    c("receipt", "a", 1, 130, "original")
    c("outcome", "a", "shipped", 100, 60, 5, "done")
    assert "net -$0.30/hr" in c("show", "a")
    assert s.data("outcomes", "latest", "a", other=True)["total_net_cents"] == "-30"
    c("backup", "copy")
    c("doctor", db=s.root / "copy", other=True)
    c("refund", "a", 1, 40, "credit", other=True)
    t = s.data("summary")["tasks"][0]
    assert (t["spent"], t["loss"], t["available"]) == ("80", "10", "10")
    c("refund", "a", 1, 15, "second credit")
    assert "settled 75c" in c("costs", "a", other=True)
    c("refund", "a", 1, 75, "full credit", other=True)
    c("refund", "a", 1, 1, "too much", code=1)
    assert "available 100c" in c("envelope")
    assert s.data("outcomes", "latest", "a")["total_net_cents"] == "100"
    c("doctor")


def wide_losses(s):
    # Exposure can exceed the largest task balance. Do not wrap a loss to credit.
    for name in ("a", "b"):
        s.create(name, budget_cents=MAX)
        s.ask(name, 1)
        s.call("approve", name, 1, "reviewed")
    s.call("envelope", "wide", MAX, "a", "b")
    for name in ("a", "b"):
        s.call("incident", name, 1, MAX, "disputed")
        s.call("loss", name, 1, MAX, "statement", "verified", other=True)
    expected = f"exposure {2*MAX}c deficit {MAX}c"
    assert expected in s.call("envelope")
    assert expected in s.call("envelope", other=True)
    s.call("refund", "a", 1, MAX, "fully reversed")
    assert "available 0c" in s.call("envelope")
    s.call("refund", "b", 1, 1, "partial")
    assert "available 1c" in s.call("envelope", other=True)


def loss_restart(s, lib):
    s.pair()
    s.call("approve", "a", 1, "reviewed")
    s.call("incident", "a", 1, 130, "disputed")
    op = ("--op", "close", "loss", "a", 1, 130, "invoice", "verified")
    injection = {} if lib is None else {"LD_PRELOAD": str(lib)}
    s.call(*op, code=91, extra={**injection, "CENTER_TEST_STOP": "after-dir"})
    s.call("doctor", other=True)
    assert s.call(*op, other=True) == s.call(*op)
    assert "exposure 130c deficit 30c" in s.call("envelope")
    assert len(s.data("summary")["tasks"][0]["history"]) == 4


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
    desk_change(s, lambda: s.call("approve", "b", 1, "other", other=True), b"balance changed")
    assert len(s.data("inbox", "--needs", "approval")["rows"]) == 1
    s.call("desk", stdin="i\nr a 1\nREJECT\nexceeds cap\nq\n")
    assert not s.data("inbox", "--needs", "approval")["rows"]


def desk_enrollment(s):
    s.create("a")
    s.create("b")
    s.ask("a")
    desk_change(s, lambda: s.call("envelope", "team", 100, "a", "b", other=True), b"funding changed")
    assert len(s.data("inbox", "--needs", "approval")["rows"]) == 1


def desk_change(s, mutate, error):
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
        mutate()
        assert error in p.communicate(b"APPROVE\nyes\nq\n", timeout=5)[0]


def crash(s, lib, point, parent, nth=1):
    if parent:
        s.create("a")
        s.create("b")
        cmd = ("envelope", "group", 100, "a", "b")
    else:
        s.pair()
        stamp = s.data("summary")["tasks"][0]["funding"]
        cmd = ("--funding", stamp, "--op", "reserve", "--at", 1, "--balance", 100, "approve", "a", 1, "ok")
    # An emulator launcher injects its guest shim itself, after host startup.
    injection = {} if lib is None else {"LD_PRELOAD": str(lib)}
    s.call(*cmd, extra={**injection, "CENTER_TEST_STOP": point, "CENTER_TEST_NTH": str(nth)}, code=91)
    committed = nth > 1 or point.endswith("dir")
    # The manifest rename commits all writes. A normal open finishes redo,
    # even when the other engine opens the store before any child was written.
    if committed:
        ledger = json.loads((s.db / ".envelopes").read_bytes())[0]
        assert ("pending" in ledger) == (nth < (4 if parent else 3) or point.endswith("file"))
        if "pending" in ledger:
            s.call("backup", "incomplete", code=1)
            assert not (s.root / "incomplete").exists()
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
            for test in (decisions, recovery, damage, privacy, malformed, race, desk,
                         enrollment, rollback, migrate_marked, cohort_integrity,
                         funding_review, reviewed_loss, external_losses, wide_losses, desk_enrollment):
                test(fresh(test.__name__))
            loss_restart(fresh("loss-restart"), lib)
            interrupted_damage(fresh("interrupted-damage"), lib)
            for point in ("before-file", "after-file", "before-dir", "after-dir"):
                for nth in (1,2,3):
                    crash(fresh(point+"reserve"+str(nth)), lib, point, False, nth)
                for nth in (1,2,3,4):
                    crash(fresh(point + str(nth)), lib, point, True, nth)
            print(exe.name, "decisions, recovery, privacy, sibling race, desk, cohort integrity, funding, loss recovery, rollback, 32 interruptions passed")
