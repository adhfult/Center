"""Restore comparisons use private native copies and never replay the live store."""
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

import checkpoints
from server import Center, HERE


class RecoveryPreview(unittest.TestCase):
    def store(self, backend, names):
        root = TemporaryDirectory()
        self.addCleanup(root.cleanup)
        center = Center(root.name, backend)
        spec, pack = [json.loads((HERE.parent / f"examples/{kind}.json").read_bytes())
                      for kind in ("task", "skill")]
        for name in names:
            center.dispatch(dict(op="new", spec=dict(spec, id=name), skills=[pack]))
        return center

    @staticmethod
    def files(root):
        return {p.relative_to(root): p.read_bytes() for p in root.rglob("*")
                if p.is_file() and p.name != ".lock"}

    def test_preserve_and_compare(self):
        for writer, reader in (("blood", "rust"), ("rust", "blood")):
            with self.subTest(reader=reader):
                c = self.store(writer, ("a", "b", "keep", "lost", "edit", "fork"))
                c.run("envelope", "shared", "100", "a", "b")
                c.run("request", "a", "briefing", "local", "draft", "write", "note", "80",
                      accept=(2,))
                c.run("approve", "a", "1", "Approved")
                c.run("settle", "a", "1", "70")
                c.run("evidence", "fork", "decision", "Private", "PRIVATE_ORIGINAL")
                backup = c.dispatch(dict(op="recovery", action="backup", confirm=True))
                checkpoint = c.dispatch(dict(op="recovery", action="checkpoint"))
                other = Center(c.store, reader)
                verify = dict(op="recovery", action="verify", id=backup["id"])
                self.assertEqual(other.dispatch(verify)["changes"], [])
                other.run("refund", "a", "1", "20", "PRIVATE_REFUND")
                (c.store / "lost.json").rename(c.store / ".lost")
                for name, field, replacement in (("edit", "brief from", "brief with"),
                                                  ("fork", "PRIVATE_ORIGINAL", "PRIVATE_ALTERED")):
                    path = c.store / (name + ".json")
                    path.write_text(path.read_text().replace(field, replacement))
                other.run("evidence", "fork", "decision", "Private", "PRIVATE_LATER")
                before = self.files(c.store)
                for query in (verify, dict(op="recovery", action="compare", **checkpoint)):
                    response = other.dispatch(query)
                    self.assertNotIn("PRIVATE_", json.dumps(response))
                    rows = response["preview"]["rows"]
                    self.assertTrue(response["preview"]["ledgerChanged"])
                    index = {r["name"]: r for r in rows}
                    self.assertEqual([r["name"] for r in rows[:2]], ["a", "b"])
                    self.assertIn("70¢ authorized spend", index["a"]["before"])
                    self.assertIn("50¢ authorized spend", index["a"]["after"])
                    self.assertEqual(index["b"]["status"], "funding")
                    self.assertEqual(index["keep"]["status"], "unchanged")
                    self.assertEqual(index["lost"]["status"], "missing")
                    self.assertEqual(index["edit"]["status"], "conflicting")
                    if query == verify:
                        self.assertEqual(index["a"]["status"], "advanced")
                        self.assertEqual(index["fork"]["status"], "conflicting")
                    else:
                        self.assertEqual(index["a"]["status"], "unverified")
                        self.assertEqual(index["fork"]["status"], "unverified")
                    self.assertEqual(self.files(c.store), before)

    def test_verify_never_installs_pending_commit(self):
        for backend in ("blood", "rust"):
            c = self.store(backend, ("a", "b"))
            c.run("envelope", "shared", "100", "a", "b")
            backup = c.dispatch(dict(op="recovery", action="backup", confirm=True))
            member = c.store / "a.json"
            previous = member.read_bytes()
            c.run("evidence", "a", "decision", "Review", "Wait")
            ledger = c.store / ".envelopes"
            groups = json.loads(ledger.read_bytes())
            groups[0]["pending"] = [dict(index=0, before=checkpoints.digest(previous),
                                         body=member.read_text())]
            ledger.write_text(json.dumps(groups))
            member.write_bytes(previous)
            before = self.files(c.store)
            result = c.dispatch(dict(op="recovery", action="verify", id=backup["id"]))
            self.assertIsNone(result["preview"])
            self.assertIn("unavailable", str(result["changes"]))
            self.assertEqual(self.files(c.store), before)
