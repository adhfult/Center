"""v0.2 tests use only synthetic records and both local executables."""
from pathlib import Path
from tempfile import TemporaryDirectory
import json
import unittest
from unittest.mock import patch

import advisor
import checkpoints
from server import Center, HERE, Problem
import workplace


class Release(unittest.TestCase):
    def test_workplace(self):
        rows = []
        for engine in ("blood", "rust"):
            with TemporaryDirectory() as folder:
                rows.append(workplace.batch(Path(folder), engine, 1))
        self.assertEqual(rows[0], rows[1])
        self.assertTrue(any(row[2] == "shipped" and not row[4] for row in rows[0]))

    def test_review_contract(self):
        payload = {"mode": "critique", "criteria": {"task.1": "test"}, "proposal": "Exact text"}
        self.assertFalse(advisor.schema(payload)["additionalProperties"])
        for bad in (None, {}, {"task.1": "allowed"}, {"task.1": "addressed", "extra": "send"},
                    {"task.1": ["missing"]}):
            with self.assertRaises(ValueError):
                advisor.resolve(bad, payload)
        for rating in advisor.RATINGS:
            reply = {"task.1": dict(rating=rating, quote="Exact text")}
            self.assertEqual(advisor.resolve(reply, payload), {"ratings": {"task.1": rating}})
        for quote in ("", " ", "EXACT TEXT", "invented"):
            reply = {"task.1": dict(rating="addressed", quote=quote)}
            self.assertEqual(advisor.resolve(reply, payload), {"ratings": {"task.1": "unclear"}})
        for item in (dict(rating="addressed"), dict(rating="pass", quote="text"),
                     dict(rating="missing", quote=0), dict(rating="missing", quote="x" * 161),
                     dict(rating="addressed", quote="text", command="send")):
            with self.assertRaises(ValueError):
                advisor.resolve({"task.1": item}, payload)

    def test_repeated_labels_and_reversed_reply(self):
        task = dict(verify=dict(criteria=[dict(criterion=key, label="Evidence")
                                          for key in ("task.1", "skill.1.1")]))
        preview = advisor.review_input(task, "Evidence", "test")
        self.assertEqual(list(preview["criteria"].values()),
                         ["task.1 · Evidence", "skill.1.1 · Evidence"])
        reply = {"skill.1.1": dict(quote="", rating="missing"),
                 "task.1": dict(quote="Evidence", rating="addressed")}
        result = advisor.resolve(reply, preview)
        self.assertEqual(list(result["ratings"].items()),
                         [("task.1", "addressed"), ("skill.1.1", "missing")])

    def test_sync_workspace_before_publication_and_after_failed_sync(self):
        import recovery
        with TemporaryDirectory() as folder:
            root = Path(folder)
            for name in (".snapshots", ".recovered"):
                with patch.object(recovery, "sync_dir", side_effect=OSError("test")) as sync:
                    with self.assertRaises(OSError):
                        recovery.directory(root / name, create=True)
                    sync.assert_called_once_with(root)
                with patch.object(recovery, "sync_dir") as sync:
                    recovery.directory(root / name, create=True)
                    sync.assert_called_once_with(root)

    def test_independent_preview_and_stale_reply(self):
        for backend in ("blood", "rust"):
            with TemporaryDirectory() as folder:
                c = Center(folder, backend)
                c.run("new", HERE.parent / "examples/required-tests.json", HERE.parent / "examples/skill.json")
                c.run("proof", "brief", "source", "notes", "Notes", "local", "private", "PRIVATE_DATA")
                t = c.state()["tasks"][0]
                data = dict(op="critiquePreview", id="brief", revision=1, funding=t["funding"],
                            balance=t["available"], proposal="Address the review.")
                with self.assertRaises(Problem):
                    c.dispatch(data)
                c.reviewer = advisor.Advisor("fixture", 1)
                preview = c.dispatch(data)
                self.assertEqual(preview.keys(), {"mode", "criteria", "proposal", "reviewer"})
                for excluded in ("PRIVATE_DATA", "quiet launch", t["spec"]["goal"]):
                    self.assertNotIn(excluded, json.dumps(preview))
                request = dict(data, op="critique", confirm=True, context=preview, job="sample")
                with patch.object(c.reviewer, "suggest") as call:
                    for change in (dict(proposal="changed"), dict(confirm=1), dict(context={}),
                                   dict(funding="bad"), dict(revision=9), dict(proposal="x"*4097)):
                        with self.assertRaises(Problem):
                            c.suggest(dict(request, **change))
                    call.assert_not_called()
                    def modify(*unused):
                        c.run("evidence", "brief", "decision", "changed", "Revision changed")
                        return {}
                    call.side_effect = modify
                    with self.assertRaises(Problem):
                        c.suggest(request)
                    call.assert_called_once()
                    self.assertEqual(len(c.state()["tasks"][0]["history"]), 2)

    def test_full_store_remains_readable(self):
        for engine in ("blood", "rust"):
            with TemporaryDirectory() as folder, patch.object(checkpoints, "MAX_TASKS", 1):
                c = Center(folder, engine)
                spec = json.loads((HERE.parent / "examples/task.json").read_bytes())
                pack = json.loads((HERE.parent / "examples/skill.json").read_bytes())
                c.intake("new", dict(spec=spec, skills=[pack]))
                with self.assertRaises(Problem) as caught:
                    c.intake("new", dict(spec=dict(spec, id="overflow"), skills=[pack]))
                self.assertEqual(caught.exception.status, 413)
                self.assertEqual(len(c.state()["tasks"]), 1)
                c.dispatch(dict(op="recovery", action="checkpoint"))

    def test_batched_disk_stage_and_flush_failure(self):
        import recovery
        with TemporaryDirectory() as raw:
            base = Path(raw)
            source = base / "source"
            source.mkdir(mode=0o700)
            for i in range(102):
                (source / f"item{i}.json").write_bytes(str(i).encode())
            recovery.copy_native(source, base / "dest")
            for path in source.iterdir():
                self.assertEqual(path.read_bytes(), (base/"dest"/path.name).read_bytes())
            with patch.object(recovery.os, "fsync", side_effect=OSError("test")):
                with self.assertRaises(OSError):
                    recovery.copy_native(source, base/"failed")
            (source/"rogue.json").symlink_to(source/"item1.json")
            with self.assertRaises(ValueError):
                recovery.copy_native(source, base/"invalid")

    def test_file_limit_with_and_without_ledger(self):
        with TemporaryDirectory() as folder, patch.object(checkpoints, "MAX_TASKS", 2):
            c = Center(folder)
            for file in ("a.json", "b.json", ".envelopes"):
                (c.store / file).touch()
            self.assertEqual(len(c.fingerprint()), 3)
            (c.store / "c.json").touch()
            for ledger in (True, False):
                if not ledger:
                    (c.store / ".envelopes").unlink()
                with self.assertRaises(Problem) as error:
                    c.fingerprint()
                self.assertEqual(error.exception.status, 413)
