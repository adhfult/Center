"""Offline comparison API tests against both release builds."""
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from evaluation import EXAMPLES, LIMIT
from server import Center, Problem


def payload():
    return dict(op="evaluate", cases=(EXAMPLES / "quality-cases.json").read_text(),
                results=(EXAMPLES / "quality-results.json").read_text())


class Evaluation(unittest.TestCase):
    def setUp(self):
        d = TemporaryDirectory()
        self.addCleanup(d.cleanup)
        self.store = Path(d.name) / "workspace"
        self.centers = [Center(self.store, engine) for engine in ("blood", "rust")]

    def test_examples_and_local_files(self):
        values = []
        for center in self.centers:
            with patch.object(center, "run", wraps=center.run) as call:
                report = center.dispatch(dict(op="evaluate", sample="quality"))
                command, cases, results, flag = call.call_args.args
                self.assertEqual((command, flag), ("evaluate", "--json"))
                self.assertFalse(cases.exists() or results.exists())
            self.assertEqual(report["recommended"], ["candidate"])
            self.assertEqual(report["pairs"][0]["wins"], 1)
            self.assertEqual(report, center.dispatch(payload()))
            policy = center.dispatch(dict(op="evaluate", sample="policy"))
            self.assertEqual(policy["recommended"], [])
            self.assertEqual(policy["variants"][0]["all"]["expected_stops"], 1)
            self.assertNotIn("incoming shipment", json.dumps(policy))
            self.assertNotIn("Invoice outstanding", json.dumps(policy))
            values.append((report, policy))
        self.assertEqual(*values)
        self.assertFalse([p for p in self.store.iterdir() if p.name != ".lock"])

    def test_reject_paths_and_oversize_before_running(self):
        center = self.centers[0]
        with patch.object(center, "run") as command:
            for data in (dict(sample="../../examples"), dict(sample="quality", path="ignored"),
                         dict(sample=["policy"]), dict(cases="cases.json", results="{}"),
                         dict(cases="{", results="{" * LIMIT), dict(cases=None, results="{}")):
                with self.assertRaises(Problem):
                    center.dispatch(dict(op="evaluate", **data))
            command.assert_not_called()

    def test_native_validation_keeps_raw_json_and_drops_private_errors(self):
        for center in self.centers:
            for text in ('{"private":"do not expose"', '{"version":2,' + payload()["cases"][1:]):
                with self.assertRaises(Problem) as raised:
                    center.dispatch(dict(payload(), cases=text))
                self.assertEqual(raised.exception.status, 409)
                self.assertNotIn("do not expose", str(raised.exception))
            with patch.object(center, "run", side_effect=Problem("Private", 409)) as command:
                with self.assertRaises(Problem) as raised:
                    center.dispatch(payload())
                self.assertNotIn("Private", str(raised.exception))
                self.assertFalse(command.call_args.args[1].exists())


if __name__ == "__main__":
    unittest.main()
