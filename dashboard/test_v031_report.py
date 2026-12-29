"""Reject incomparable trials without loading private data or real answer keys."""
from copy import deepcopy
import hashlib
import json
from pathlib import Path
import random
import sys
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "comparison"))
import v031_report as report
import review_holdout as trial


class Qualification(unittest.TestCase):
    def test_adapter_provenance_and_ranges(self):
        ids = ["90a4c63c3592e09d1cb920188b3f1171b1c5617bcf39781686a5de7f797cdf68",
               hashlib.sha256((ROOT / "dashboard/server.py").read_bytes()).hexdigest()]
        rows = [dict(engine="blood", baseline="v03", adapters=ids, tasks=n,
                     samples=[[[10, 8, 5]]*6, [[9, 8, 6]]*6], median_ms=[10,9])
                for n in (2000, 10000)]
        self.assertEqual(report.refresh_trials("blood", rows)[0]["median_bytes"], [5,6])
        for change in [dict(engine="rust"), dict(adapters=ids[::-1]), dict(baseline="v022"),
                       dict(median_ms=[1,2]), dict(samples=[[], []])]:
            with self.assertRaises(ValueError):
                report.refresh_trials("blood", [dict(rows[0], **change), rows[1]])
        for bad in ([10, 11, 5], [10, 0, 5], [10, 8, -5], [float("inf"), 4, 1]):
            bad_rows = deepcopy(rows)
            bad_rows[0]["samples"][0][0] = bad
            with self.assertRaises(ValueError):
                report.refresh_trials("blood", bad_rows)

    def test_lost_positive_order_and_identity(self):
        order = list(range(6))
        random.Random(301).shuffle(order)
        def make(pins):
            return [dict(case=i, pins=pins, engine="rust", model="sample", ms=1, error=None,
                         answers=["addressed", "missing", "unclear"]) for i in order]
        old, new = make(trial.V031_REFERENCE), make(trial.V031)
        def synthetic(path, pins):
            if path.name.endswith("labels.json"):
                return json.dumps(["amu"]*6)
            if path.name.endswith("conflicts.json"):
                return json.dumps([[0,2],[1,2]])
            return b""
        with patch.object(trial, "pinned", synthetic):
            self.assertTrue(report.paired_review(old, new, "rust")["passed"])
            for bad in (new[::-1], new[:-1]+[new[0]], [dict(r, model="other") for r in new],
                        old, [dict(r, engine="blood") for r in new]):
                with self.assertRaises(ValueError):
                    report.paired_review(old, bad, "rust")
            release = make(trial.V031_RELEASE)
            self.assertTrue(report.regression_review(release, new)["passed"])
            release[0]["answers"][0] = "unclear"
            self.assertFalse(report.regression_review(release, new)["passed"])
            new[0]["answers"][0] = "unclear"
            score = report.paired_review(old, new, "rust")
            self.assertTrue(score["score"]["passed"])
            self.assertEqual(score["lost_support"], [(order[0], 0)])
            self.assertFalse(score["passed"])
