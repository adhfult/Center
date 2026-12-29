"""One synthetic workspace, real native engines. No requests leave this machine."""
import json
from pathlib import Path
import tempfile
import unittest

from server import Center, HERE, Problem, save_default, safe_cents


def workflow(*depends, steps=None):
    return dict(project="Spring", milestone="Print", steps=steps or [],
                depends=list(depends), due="", estimate="90")


class WorkspaceTests(unittest.TestCase):
    def seed(self, backend):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        c = Center(temp.name, backend)
        spec, pack = [json.loads((HERE.parent / f"examples/{name}.json").read_text())
                      for name in ("task", "skill")]
        for i in ("brief", "next"):
            c.dispatch(dict(op="new", spec=dict(spec, id=i), skills=[pack]))
        self.plan(c, "brief", workflow())
        self.plan(c, "next", workflow("brief"))
        return c

    def plan(self, c, name, plan):
        c.dispatch(dict(op="planning", kind="plan", name=name, value=plan,
                        revision=c.state()["planning"]["revision"]))

    def test_conditional_display_rechecks_workspace_inputs(self):
        for engine, writer in (("blood", "rust"), ("rust", "blood")):
            c = self.seed(engine)
            peer = Center(c.store, writer)
            def read(previous=""):
                return c.dispatch(dict(op="state", ifCurrent=previous))

            marker = read()["snapshotId"]
            self.assertEqual(read(marker), {"unchanged": True})
            self.plan(peer, "brief", workflow(steps=[dict(title="New step", done=False)]))
            after = read(marker)
            self.assertEqual(after["tasks"][0]["work"]["incomplete"], 1)
            marker = after["snapshotId"]
            peer.run("envelope", "shared", "100", "brief", "next")
            after = read(marker)
            self.assertEqual(after["groups"][0]["name"], "shared")
            marker = after["snapshotId"]
            save_default(c.store, "routes.json", dict(after["routes"], local="new"), after["routes"])
            after = read(marker)
            self.assertEqual(after["routes"]["local"], "new")
            marker = after["snapshotId"]
            peer.run("evidence", "brief", "decision", "Sample", "Changed")
            self.assertNotEqual(read(marker)["snapshotId"], marker)
            marker = read()["snapshotId"]
            (c.store / "brief.json").rename(c.store / ".missing")
            self.assertTrue(read(marker)["inbox"]["incomplete"])

    def test_incremental_transport(self):
        for engine, writer in (("blood", "rust"), ("rust", "blood")):
            c = self.seed(engine)
            peer = Center(c.store, writer)
            def read(marker=""):
                return c.dispatch(dict(op="state", ifCurrent=marker, incremental=True))

            with self.assertRaises(Problem):
                read({})
            first = read()["snapshotId"]
            self.assertEqual(read(first), {"unchanged": True})
            self.plan(peer, "brief", workflow(steps=[dict(title="New step", done=False)]))
            step = read(first)
            self.assertEqual(step["deltaFrom"], first)
            self.assertEqual([t["spec"]["id"] for t in step["tasks"]], ["brief"])
            self.assertEqual(step["tasks"][0]["work"]["incomplete"], 1)
            self.assertEqual(step["taskOrder"], ["brief", "next"])
            peer.run("evidence", "brief", "decision", "Local", "NEVER_ECHO")
            delta = read(step["snapshotId"])
            self.assertNotIn("NEVER_ECHO", json.dumps(delta))
            self.assertEqual(len(delta["tasks"]), 1)
            self.assertEqual(len(read(first)["tasks"]), 2)  # missed generation
            self.assertNotIn("deltaFrom", c.state(first))  # legacy clients
            peer.run("envelope", "shared", "100", "brief", "next")
            full = read(delta["snapshotId"])
            self.assertEqual(len(full["tasks"]), 2)
            self.assertNotIn("deltaFrom", full)
            (c.store / "brief.json").rename(c.store / ".missing")
            broken = read(full["snapshotId"])
            self.assertTrue(broken["inbox"]["incomplete"])
            self.assertNotIn("deltaFrom", broken)

    def test_incremental_removal_and_funding(self):
        for engine in ("blood", "rust"):
            c = self.seed(engine)
            peer = Center(c.store, "rust" if engine == "blood" else "blood")
            spec, pack = [json.loads((HERE.parent / f"examples/{name}.json").read_text())
                          for name in ("task", "skill")]
            peer.dispatch(dict(op="new", spec=dict(spec, id="third"), skills=[pack]))
            peer.run("envelope", "shared", "100", "brief", "next")
            before = c.refresh("")
            peer.run("request", "brief", "briefing", "local", "draft", "write", "draft.md", "80", accept=(2,))
            peer.run("approve", "brief", "1", "Approved")
            update = c.refresh(before["snapshotId"])
            self.assertEqual({t["spec"]["id"] for t in update["tasks"]}, {"brief", "next"})
            sibling = next(t for t in update["tasks"] if t["spec"]["id"] == "next")
            self.assertEqual(sibling["available"], "20")
            self.assertEqual(sibling["history"], [])
            (c.store / "third.json").rename(c.store / ".removed")
            deleted = c.refresh(update["snapshotId"])
            self.assertEqual(deleted["taskOrder"], ["brief", "next"])
            self.assertEqual(deleted["tasks"], [])

    def test_unfinished_and_withdrawn(self):
        for engine in ("blood", "rust"):
            c = self.seed(engine)
            def check(*args):
                c.run("proof", "brief", *args)
            def state():
                return {t["spec"]["id"]: t["work"] for t in c.state()["tasks"]}
            check("artifact", "draft", "1", "Title", "local", "Draft")
            check("check", "task.1", "1", "contains", "Draft")
            check("check", "skill.1.1", "1", "max_words", "49")
            self.assertTrue(state()["brief"]["ready"])
            step = dict(title="Review", done=False, origin=dict(source="guide", model="offline",
                        revision=2, version="1"))
            with self.assertRaises(Problem):
                self.plan(c, "brief", workflow(steps=[step]))
            step["origin"]["revision"] = 3
            self.plan(c, "brief", workflow(steps=[step]))
            self.assertFalse(state()["brief"]["ready"])
            c.run("outcome", "brief", "shipped", "0", "1", "4", "Done")
            self.assertEqual(state()["next"]["waiting"], ["brief"])
            step["done"] = True
            self.plan(c, "brief", workflow(steps=[step]))
            self.assertEqual(state()["next"]["waiting"], [])
            marker = c.refresh("")["snapshotId"]
            check("correct", "3", "Withdraw")
            refreshed = c.refresh(marker)
            self.assertEqual(next(t["work"]["waiting"] for t in refreshed["tasks"]
                                  if t["spec"]["id"] == "next"), ["brief"])
            self.assertEqual(state()["next"]["waiting"], ["brief"])
            self.assertIn("failed", [r["need"] for r in c.state()["inbox"]["rows"]])
            check("flag", "task.1", "1", "Editor", "Check")
            check("check", "skill.1.1", "1", "max_words", "49")
            self.assertFalse(state()["brief"]["complete"])
            check("resolve_flag", "6", "Editor", "Done")
            self.assertTrue(state()["brief"]["complete"])
            self.assertEqual(state()["next"]["waiting"], [])

    def test_notebook_backup_and_missing_task(self):
        c = self.seed("blood")
        def act(action, **kw):
            return c.dispatch(dict(op="knowledge", action=action, **kw))
        value = dict(project="Spring", task="brief", event=0, fact="A", source="Desk", quote="PRIVATE_NOTE")
        act("save", revision=0, id=0, confirm=True, value=value)
        with self.assertRaises(Problem):
            act("remove", revision=0, id=1, confirm=True)
        self.assertNotIn("PRIVATE_NOTE", json.dumps(c.state()))
        self.assertTrue(act("verify", revision=1, id=1, confirm=True)["facts"][0]["verified"])
        new = act("save", revision=2, id=1, value=dict(value, fact="B"), confirm=True)
        self.assertEqual(new["facts"][1]["replaces"], 1)
        def recovery(action, **kw):
            return c.dispatch(dict(op="recovery", action=action, **kw))
        full = recovery("backup", confirm=True)
        self.assertEqual(recovery("verify", id=full["id"])["changes"], [])
        result = act("remove", revision=3, id=3, confirm=True)
        self.assertTrue(result["facts"][0]["superseded"])
        with self.assertRaises(Problem):
            act("verify", revision=4, id=1, confirm=True)
        self.assertIn("Project facts differ.", recovery("verify", id=full["id"])["changes"])
        (c.store / "brief.json").rename(c.store / ".moved")
        self.assertFalse(recovery("status")["healthy"])
        copy = recovery("backup", confirm=True)
        self.assertGreaterEqual(len(copy["issues"]), 3)
        self.assertTrue(recovery("verify", id=copy["id"])["issues"])
        with self.assertRaises(Problem):
            recovery("restore", id=copy["id"], confirm=True)
        recovery("restore", id=copy["id"], confirm=True, inspection=True)
        self.assertIn("brief appears only in the backup.", recovery("verify", id=full["id"])["changes"])
        restored = recovery("restore", id=full["id"], confirm=True)
        c = Center(restored["path"], "rust")
        self.assertEqual(len(act("list")["facts"]), 2)
        self.assertEqual(len(act("remove", revision=3, id=1, confirm=True)["facts"]), 1)

    def test_read_only_group_requires_migration(self):
        for engine in ("blood", "rust"):
            c = self.seed(engine)
            c.run("envelope", "old", "50", "brief", "next")
            ledger = c.store / ".envelopes"
            group, = json.loads(ledger.read_bytes())
            group.pop("heads")
            ledger.write_text(json.dumps([group]))
            for name in group["members"]:
                path = c.store / (name + ".json")
                child = json.loads(path.read_bytes())
                child["enrollment"] = child["enrollment"].replace("v2/", "v1/")
                path.write_text(json.dumps(child))
            health = c.dispatch(dict(op="recovery",action="status"))
            self.assertFalse(health["healthy"])
            self.assertIn("Migrate", health["issues"][0])

    def test_disposable_replay(self):
        for backend in ("blood","rust"):
            c = self.seed(backend)
            c.run("envelope", "week", "100", "brief", "next")
            c.run("request", "brief", "briefing", "coding", "draft", "write", "test", "45", accept=(2,))
            c.run("approve","brief","1","Yes")
            c.run("settle","brief","1","35")
            c.run("refund","brief","1","5","Adjustment")
            c.run("request", "brief","briefing","local","notes","read","inline","0")
            c.run("outcome","brief","killed","0","5","0","Stopped")
            alt = dict(c.state()["tasks"][0]["skills"][0], permissions=["read"])
            save_default(c.store, "pack-briefing.json", alt, None)
            baseline = c.fingerprint()
            def simulation(**fields):
                return c.dispatch(dict(op="simulate", id="brief", revision=6, balance="70",
                                       scope="milestone", role="local", route="What if", **fields))
            run = simulation(cap="200", gates=["read"])
            self.assertEqual(run["sharedGaps"], ["80"])
            self.assertEqual(next(x["spent"] for x in run["totals"] if x["id"]=="brief"), "30")
            self.assertEqual(run["rows"][-1]["verdict"], "pending")
            self.assertEqual(run["rows"][-1]["route"], "What if")
            self.assertEqual(simulation(cap="40")["rows"][0]["verdict"], "over_budget")
            self.assertEqual(simulation(skill=safe_cents(alt))["rows"][0]["verdict"], "forbidden")
            self.assertEqual(c.fingerprint(), baseline)
