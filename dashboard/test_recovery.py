"""Exercise backup consistency and independent-engine restores on synthetic stores."""
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from server import Center, HERE, Problem, ROUTES, save_default


class Recovery(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.spec = json.loads((HERE.parent / "examples/task.json").read_bytes())
        self.pack = json.loads((HERE.parent / "examples/skill.json").read_bytes())

    def seed(self, backend="blood"):
        c = Center(self.root / backend, backend)
        for task in ("a", "b"):
            c.dispatch(dict(op="new", spec=dict(self.spec, id=task), skills=[self.pack]))
        c.run("envelope", "shared", "50", "a", "b")
        c.run("request", "a", "briefing", "coding", "draft", "write", "note", "50", accept=(2,))
        c.run("approve", "a", "1", "Confirmed")
        c.run("settle", "a", "1", "50")
        save_default(c.store, "routes.json", dict(ROUTES, local="Synthetic"), ROUTES)
        save_default(c.store, "pack-briefing.json", self.pack, None)
        save_default(c.store, "pack-briefing.json", dict(self.pack, purpose="Revised"), self.pack)
        c.dispatch(dict(op="planning", kind="plan", revision=0, name="b", value=dict(
            project="Study", milestone="Draft", estimate="42", due="", depends=["a"], steps=[])))
        return c

    def action(self, c, action, **fields):
        return c.dispatch(dict(op="recovery", action=action, **fields))

    def backup(self, c):
        return self.action(c, "backup", confirm=True)

    def test_mixed_restore_preserves_ledger_and_dashboard(self):
        for a, b in [("blood", "rust"), ("rust", "blood")]:
            with self.subTest(writer=a):
                c = self.seed(a)
                self.assertTrue(self.action(c, "status")["healthy"])
                result = self.backup(c)
                self.assertEqual(result["tasks"], 2)
                self.assertEqual(self.action(c, "status")["copies"], [result["id"]])
                self.assertEqual(Path(result["path"]).stat().st_mode & 0o077, 0)
                other = Center(c.store, b)
                self.action(other, "verify", id=result["id"])
                # A backup must remain restorable after the live files become unreadable.
                (c.store / "a.json").write_bytes(b'{}')
                self.assertFalse(self.action(other, "status")["healthy"])
                identities = set()
                for _ in range(2):
                    dest = self.action(other, "restore", id=result["id"], confirm=True)
                    identities.add(dest["path"])
                    self.assertEqual(Path(dest["path"]).parent, c.store / ".recovered")
                    restored = Center(dest["path"], b)
                    self.assertTrue(self.action(restored, "status")["healthy"])
                    self.assertEqual((c.store / "a.json").read_bytes(), b'{}')
                    self.assertNotIn(".snapshots", os.listdir(restored.store))
                    state = restored.state()
                    self.assertEqual(state["routes"]["local"], "Synthetic")
                    self.assertEqual(state["skillsHistory"][0]["purpose"], self.pack["purpose"])
                    self.assertEqual(state["packs"][0]["purpose"], "Revised")
                    self.assertEqual(state["planning"]["plan"]["b"]["depends"], ["a"])
                    for item in state["tasks"]:
                        self.assertEqual(item["available"], "0")
                self.assertEqual(len(identities), 2)

    def test_modified_same_size_and_missing_component_rejected(self):
        c = self.seed()
        for name in ("a.json", ".inventory", ".envelopes", ".dashboard/planning.json",
                     ".dashboard/routes.json", ".dashboard/pack-briefing.json", ".manifest"):
            with self.subTest(file=name):
                r = self.backup(c)
                file = Path(r["path"]) / name
                if name == ".envelopes":
                    file.unlink()
                else:
                    raw = file.read_bytes()
                    file.write_bytes(raw.replace(b"Study", b"Other") if b"Study" in raw
                                     else b"!" + raw[1:])
                with self.assertRaises(Problem):
                    self.action(c, "verify", id=r["id"])
                with self.assertRaises(Problem):
                    self.action(c, "restore", id=r["id"], confirm=True)
                self.assertFalse((c.store / ".recovered").exists())

    def test_changes_during_capture_are_detected(self):
        c = self.seed()
        run = c.run

        def concurrent(*args):
            result = run(*args)
            run("evidence", "b", "decision", "Review", "Wait")
            return result

        with patch.object(c, "run", side_effect=concurrent):
            with self.assertRaisesRegex(Problem, "changed during backup"):
                self.backup(c)
        self.assertEqual(list((c.store / ".snapshots").iterdir()), [])

    def test_allowlist_and_confirmation(self):
        c = self.seed()
        for fields in (dict(action="backup"), dict(action="backup", confirm=1),
                       dict(action="backup", confirm=True, path="elsewhere"),
                       dict(action="verify", id="../a"), dict(action="restore", id="not-a-copy"),
                       dict(action="remove")):
            with self.assertRaises(Problem):
                self.action(c, **fields)
        self.assertFalse((c.store / ".snapshots").exists())
        bogus = self.root / "unrelated"
        bogus.mkdir()
        (c.store / ".snapshots").symlink_to(bogus)
        with self.assertRaises(Problem):
            self.backup(c)
        self.assertEqual(list(bogus.iterdir()), [])

    def test_rejects_linked_files_and_unexpected_dashboard_files(self):
        c = self.seed()
        backup = self.backup(c)
        ref = Path(backup["path"]) / "a.json"
        ref.unlink()
        ref.symlink_to(c.store / "a.json")
        with self.assertRaises(Problem):
            self.action(c, "verify", id=backup["id"])
        (c.store / ".dashboard" / "extra.json").write_bytes(b'{}')
        self.assertFalse(self.action(c, "status")["healthy"])
        with self.assertRaises(Problem):
            self.backup(c)

    def test_semantic_validation(self):
        c = self.seed("blood")
        folder = c.store / ".dashboard"
        for name, bad in [("pack-briefing.json",dict(name="briefing",cost_estimate_cents=0)),
                          ("pack-briefing.json",dict(self.pack,permissions=["invalid"])),
                          ("pack-briefing.json",dict(self.pack,name="mismatch")),
                          ("routes.json",dict(ROUTES, local=12))]:
            path = folder/name
            saved = path.read_bytes()
            path.write_text(json.dumps(bad))
            self.assertFalse(self.action(c,"status")["healthy"])
            with self.assertRaises(Problem):
                self.backup(c)
            path.write_bytes(saved)

    def test_unicode_skill_archive(self):
        c=Center(self.root/"multi","rust")
        original=dict(self.pack,inputs=["é"*3800+str(i) for i in range(24)])
        c.dispatch(dict(op="savePack",pack=original,expected=None))
        c.dispatch(dict(op="savePack",pack=self.pack,expected=original))
        self.assertEqual(c.state()["skillsHistory"][0]["inputs"],original["inputs"])
        self.assertEqual(self.backup(c)["tasks"],0)
        c.dispatch(dict(op="savePack",pack=original,expected=self.pack))
        for archive in (c.store/".dashboard").glob("revision-*"):
            archive.write_text("{}")
        with self.assertRaises(Problem):
            c.dispatch(dict(op="savePack",pack=self.pack,expected=original))

    def test_empty_workspace_is_identified(self):
        c = Center(self.root / "empty")
        self.assertEqual(self.action(c, "status")["tasks"], 0)
        r = self.backup(c)
        self.assertEqual(self.action(c, "verify", id=r["id"])["tasks"], 0)


if __name__ == "__main__":
    unittest.main()
