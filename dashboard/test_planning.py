"""Disposable planning stores, both native engines, and malformed sidecar recovery."""
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import planning
from server import Center, HERE, Problem, config_lock


def task(task_id):
    return {"spec": {"id": task_id}, "history": []}


def plan(*dependencies):
    return dict(project="Launch", milestone="Review", due="2028-02-29", depends=list(dependencies),
                estimate="18446744073709551615", steps=[dict(title="Compile notes", done=False)])


class Planning(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.store = Path(tmp.name)
        self.folder = self.store / ".dashboard"
        self.path = self.folder / "planning.json"
        self.tasks = [task(i) for i in ("a", "b", "c")]

    def apply(self, revision, name, value, kind="plan"):
        data = dict(op="planning", revision=revision, name=name, kind=kind, value=value)
        with config_lock(self.store, create=True) as folder:
            return planning.change(folder, data, self.tasks, Problem)

    def test_graph(self):
        self.apply(0, "a", plan("b"))
        self.apply(1, "b", plan("c"))
        original = self.path.read_bytes()
        with self.assertRaisesRegex(Problem, "wait on each other"):
            self.apply(2, "c", plan("a"))
        for invalid in (("a",), ("b", "b"), ("missing",)):
            with self.assertRaises(Problem):
                self.apply(2, "a", plan(*invalid))
        self.assertEqual(self.path.read_bytes(), original)
        self.apply(2, "a", None)
        self.apply(3, "c", plan("a"))
        self.assertNotIn("a", planning.read(self.folder)["plan"])

    def test_concurrent_tabs_and_interrupted_replace(self):
        self.apply(0, "a", plan())
        original = self.path.read_bytes()
        with self.assertRaises(Problem) as exc:
            self.apply(0, "b", plan())
        self.assertEqual(exc.exception.status, 409)
        with patch("planning.os.replace", side_effect=OSError("interrupted")):
            with self.assertRaises(OSError):
                self.apply(1, "b", plan())
        self.assertEqual(original, self.path.read_bytes())
        self.assertEqual([self.path], list(self.folder.iterdir()))
        self.assertEqual(self.path.stat().st_mode & 0o077, 0)

    def test_validation(self):
        bad = [dict(extra="no"), dict(project="\u202e"), dict(milestone="x\ny"),
               dict(due="2027-02-29"), dict(estimate="18446744073709551616"),
               dict(estimate=1.5), dict(depends=[["a"]]), dict(steps=[dict(title="", done=False)]),
               dict(steps=[dict(title="step", done=1)])]
        for item in bad:
            with self.subTest(item=item), self.assertRaises(Problem):
                self.apply(0, "a", {**plan(), **item})
        self.assertFalse(self.path.exists())

    def test_views_and_templates(self):
        step = dict(title="Contact reviewer", done=False)
        workflow = dict(project="New", milestone="Draft", estimate="0", steps=[step], source="a")
        view = dict(focus="waiting", filter="", q="phase two", project="New")
        self.apply(0, "constructor", workflow, "template")
        self.apply(1, "My queue", view, "view")
        self.assertEqual(planning.read(self.folder)["template"]["constructor"], workflow)
        self.assertEqual(planning.read(self.folder)["view"]["My queue"], view)
        with self.assertRaises(Problem):
            self.apply(2, "Bad", dict(workflow, source="missing"), "template")
        with self.assertRaises(Problem):
            self.apply(2, "Bad", dict(workflow, steps=[dict(step, done=True)]), "template")
        with self.assertRaises(Problem):
            self.apply(2, "Bad", dict(view, focus="arbitrary"), "view")
        self.apply(2, "My queue", None, "view")
        self.assertEqual(planning.read(self.folder)["view"], {})

    def test_damage_is_visible_and_preserved(self):
        self.folder.mkdir()
        for raw in [b'{"version":1,"version":2}', b'{', b'x' * (planning.MAX_FILE + 1)]:
            self.path.write_bytes(raw)
            self.assertIn("error", planning.read(self.folder))
            with self.assertRaises(Problem):
                self.apply(0, "a", plan())
            self.assertEqual(self.path.read_bytes(), raw)
        self.path.unlink()
        self.path.symlink_to(self.store / "missing")
        with self.assertRaises(Problem):
            self.apply(0, "a", plan())
        self.assertTrue(self.path.is_symlink())

    def test_both_engines_keep_native_records_separate(self):
        root = HERE.parent / "examples"
        spec = json.loads((root / "task.json").read_bytes())
        pack = json.loads((root / "skill.json").read_bytes())
        for backend in ("blood", "rust"):
            store = self.store / backend
            center = Center(store, backend)
            center.dispatch(dict(op="new", spec=spec, skills=[pack, dict(pack, name="second")]))
            path = store / "brief.json"
            original = path.read_bytes()
            req = dict(op="planning", revision=0, name="brief", kind="plan", value=plan())
            center.dispatch(req)
            self.assertEqual(center.state()["planning"]["plan"]["brief"], plan())
            with self.assertRaises(Problem):
                center.dispatch(req)
            self.assertEqual(path.read_bytes(), original)
            (store / ".dashboard" / "planning.json").write_text("invalid")
            state = center.state()
            self.assertIn("error", state["planning"])
            self.assertEqual(state["tasks"][0]["spec"]["id"], "brief")


if __name__ == "__main__":
    unittest.main()
