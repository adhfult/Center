"""Independent v1 examples for the review, replay, and recovery contracts."""
import json
from pathlib import Path
from unittest import TestCase
from unittest.mock import patch

from server import Center, Problem
from test_workspace import WorkspaceTests as _Fixtures

ORDERS = (("blood", "rust"), ("rust", "blood"))


def task(center, name="brief"):
    return next(t for t in center.state()["tasks"] if t["spec"]["id"] == name)


def ask(c, name="brief", cost=80):
    c.run("request", name, "briefing", "local", "draft", "write", "note", str(cost), accept=(2,))


def event(t, verb, *args):
    return dict(op="event", verb=verb, id=t["spec"]["id"], args=list(args),
                revision=len(t["history"]), balance=t["available"],
                funding=t["funding"], key=f"example-{len(t['history'])}")


def replay(c, name="brief", **fields):
    t = task(c, name)
    return c.dispatch(dict(op="simulate", id=name, revision=len(t["history"]),
                           balance=t["available"], funding=t["funding"], **fields))


class Release(TestCase):
    seed = _Fixtures.seed
    plan = _Fixtures.plan

    def test_context_loss_and_credit(self):
        for a,b in ORDERS:
            c = self.seed(a)
            peer = Center(c.store, b)
            ask(c)
            old = event(task(c), "approve", "1", "Checked")
            peer.run("envelope", "week", "100", "brief", "next")
            self.assertEqual(old["balance"], task(peer)["available"])
            for data in (old, dict(old, funding=None)):
                with self.assertRaises(Problem):
                    c.dispatch(data)
            t = task(c)
            self.assertEqual(t["verify"]["approvals"], "1")
            c.dispatch(event(t, "approve", "1", "Reviewed pool"))
            peer.dispatch(event(task(peer), "incident", "1", "130", "Disputed"))
            self.assertEqual(task(c, "next")["available"], "0")
            self.assertTrue(replay(c, "next", scope="task")["frozen"])
            c.dispatch(event(task(c), "loss", "1", "130", "PRIVATE_BILL", "Reviewed"))
            self.assertNotIn("PRIVATE_BILL", json.dumps(peer.state()))
            self.assertEqual((task(peer)["spent"],task(peer)["loss"]), ("80","50"))
            peer.dispatch(event(task(peer), "refund", "1", "40", "Credit"))
            for mode in ("history", "proposed"):
                r = replay(c, scope="task", mode=mode)
                self.assertEqual((r["version"],r["mode"],r["skipped"]),(1,mode,0))
                row, = r["totals"]
                self.assertEqual((row["spent"],row["loss"],row["available"],row["held"]),
                                 ("90","10","10","0"))
            self.assertEqual(task(c, "next")["available"],"10")

    def test_late_group_and_explicit_closures(self):
        for a,b in ORDERS:
            c = self.seed(a)
            peer = Center(c.store, b)
            ask(c)
            c.run("approve","brief","1","Checked")
            peer.run("settle","brief","1","10")
            peer.run("envelope","small","50","brief")
            original = c.fingerprint()
            result = replay(c, scope="task")
            self.assertEqual(result["mode"], "history")
            self.assertIn("brief entered small after 3 events.",result["notes"])
            self.assertEqual([row["verdict"] for row in result["rows"][:2]],["pending","allowed"])
            row, = result["totals"]
            self.assertEqual((row["spent"],row["held"],row["available"],row["pending"]),
                             ("10","0","40",[]))
            projected = replay(c, scope="task", mode="proposed")
            self.assertEqual(projected["rows"][0]["verdict"],"over_budget")
            self.assertEqual(projected["skipped"],2)
            with self.assertRaises(Problem):
                replay(c, scope="task", mode="history", cap="80")
            self.assertEqual(original,c.fingerprint())
            for n,op in enumerate(("expire","supersede")):
                ask(peer,"next")
                c.run(op,"next",str(1+2*n),"PRIVATE_REASON")
            for mode in ("history","proposed"):
                r = replay(peer,"next",scope="task", mode=mode)
                self.assertEqual([x["verdict"] for x in r["rows"]],
                                 ["pending","expire","pending","supersede"])
                self.assertEqual((r["totals"][0]["pending"],r["skipped"]),([],0))
                self.assertNotIn("PRIVATE_REASON",json.dumps(r))

    def test_project_race(self):
        for a,b in ORDERS:
            c = self.seed(a)
            peer = Center(c.store,b)
            read = c.state
            def changed():
                result = read()
                ask(peer,"next")
                return result
            with patch.object(c,"state",side_effect=changed):
                with self.assertRaisesRegex(Problem,"workspace changed"):
                    c.dispatch(dict(op="simulate",id="brief",revision=0,balance="100",scope="project"))

    def test_restore_against_external_checkpoint(self):
        for a,b in ORDERS:
            c = self.seed(a)
            c.run("envelope","shared","100","brief","next")
            ask(c)
            def recover(action,**args):
                return c.dispatch(dict(op="recovery",action=action, confirm=True, **args))
            old = recover("backup")
            c.run("approve","brief","1","Verified")
            c.run("settle","brief","1","37")
            ask(c,"next",60)
            latest = recover("backup")
            # Independent synthetic invoice and decision register. Both complete
            # snapshots are internally valid, only one reflects later work.
            register = ("37","63",[("next",1)])
            for source, matches in ((old,False),(latest,True)):
                candidate = Center(Path(recover("restore",id=source["id"])["path"]),b)
                candidate.run("doctor")
                actual = (task(candidate)["spent"], task(candidate)["available"],
                          [(r["task"],r["event"]) for r in candidate.state()["inbox"]["rows"]
                           if r["need"]=="approval"])
                self.assertEqual(actual==register,matches)

    def test_independent_expectations_reject_mutations(self):
        for a,b in ORDERS:
            c = self.seed(a)
            ask(c)
            t = task(Center(c.store,b))
            def check(view):
                self.assertEqual(view["history"][0]["verdict"],"pending")
                self.assertEqual(view["available"],"100")
                self.assertFalse(view["work"]["ready"])
            check(t)
            for mutation in (dict(available="20"),dict(work=dict(ready=True)),
                             dict(history=[dict(verdict="allowed")])):
                with self.assertRaises(AssertionError):
                    check(dict(t,**mutation))


del _Fixtures  # Do not discover imported tests twice.
