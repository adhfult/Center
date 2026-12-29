"""Evidence support is a live projection. Human review dates remain historical."""
import unittest

from server import Problem
import test_workspace


class SupportTests(unittest.TestCase):
    seed = test_workspace.WorkspaceTests.seed
    plan = test_workspace.WorkspaceTests.plan

    def test_claim_freshness_and_dependency(self):
        for backend in ("blood", "rust"):
            with self.subTest(backend=backend):
                c = self.seed(backend)

                def proof(*args):
                    c.run("proof", "brief", *args)

                def facts(action="list", **values):
                    return c.dispatch(dict(op="knowledge", action=action, **values))["facts"]

                def waiting():
                    return next(t["work"]["waiting"] for t in c.state()["tasks"]
                                if t["spec"]["id"] == "next")

                proof("artifact", "draft", "1", "Notes", "local", "Draft")
                proof("check", "task.1", "1", "contains", "Draft")
                proof("check", "skill.1.1", "1", "max_words", "49")
                proof("source", "notes", "Notes", "sample", "private", "A quiet launch.")
                proof("quote", "4", "quiet launch", "line one")
                proof("claim", "A quiet launch", "5")
                proof("decision", "Delay", "Timing", "Date", "News", "6")
                c.run("outcome", "brief", "shipped", "0", "1", "4", "Done")
                value = dict(project="Spring", fact="A", source="Desk", quote="PRIVATE_NOTE",
                             task="brief", event=7)
                facts("save", revision=0, id=0, value=value, confirm=True)
                original = facts("verify", revision=1, id=1, confirm=True)[0]
                self.assertEqual(original["support"], "current")
                self.assertTrue(original["verified"])
                proof("source", "notes", "Notes", "sample", "private", "A quiet launch.")
                stale = facts()[0]
                self.assertEqual(stale["verified"], original["verified"])
                self.assertEqual(stale["support"], "review")
                with self.assertRaises(Problem):
                    facts("verify", revision=2, id=1, confirm=True)
                self.assertEqual(waiting(), [])
                proof("quote", "9", "quiet launch", "line one")
                proof("critical", "Launch", "10")
                self.assertEqual(waiting(), [])
                new = facts("save", revision=2, id=1, value=dict(value, event=11), confirm=True)
                self.assertEqual(new[1]["support"], "current")
                self.assertFalse(new[1]["verified"])
                self.assertEqual(new[0], dict(stale, superseded=True))
                proof("correct", "10", "Quote withdrawn")
                self.assertEqual(facts()[1]["support"], "review")
                self.assertEqual(waiting(), ["brief"])
                proof("critical", "Reviewed launch", "9")
                self.assertEqual(waiting(), ["brief"])
                proof("correct", "11", "Replaced by #13")
                self.assertEqual(waiting(), [])
                self.assertEqual(facts()[1]["support"], "review")
                (c.store / "brief.json").rename(c.store / ".missing")
                self.assertEqual(facts()[1]["support"], "missing")
