"""Check paired comparison integrity using invented labels only."""
from copy import deepcopy
import json
from pathlib import Path
import random
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "comparison"))
import v032_report as report
import review_holdout as trial


class Trial(unittest.TestCase):
    def setUp(self):
        order = list(range(12))
        random.Random(302).shuffle(order)
        self.before = [dict(case=i, answers=["addressed", "missing", "unclear"], error=None,
                            model="center-review", engine="blood", pins=trial.V032_REFERENCE, ms=1)
                       for i in order]
        self.after = [dict(row, pins=trial.V032) for row in deepcopy(self.before)]
        stub = patch.object(trial, "pinned", return_value=json.dumps(["amu"]*12))
        stub.start()
        self.addCleanup(stub.stop)

    def compare(self):
        return report.paired("blood", self.before, self.after)

    def test_malformed_runs_rejected(self):
        self.assertTrue(self.compare()["passed"])
        for change in (dict(engine="rust"), dict(model="other"), dict(case=self.after[1]["case"]),
                       dict(ms=-5), dict(pins=trial.V032_REFERENCE), dict(answers=["unclear"])):
            with self.assertRaises(ValueError):
                report.paired("blood", self.before, [dict(self.after[0], **change), *self.after[1:]])

    def test_known_review_cannot_replace_first_attempt(self):
        known = [dict(row, pins=trial.V032_RELEASE) for row in self.after]
        with self.assertRaises(ValueError):
            report.paired("blood", self.before, known)
        with self.assertRaises(ValueError):
            report.paired("blood", self.before, self.after, known=True)
        followup = report.paired("blood", self.before, known, known=True)
        self.assertTrue(followup["known_cases"])
        self.assertEqual(followup["threads"], [4, 1])
        self.assertEqual(self.compare()["threads"], [4, 4])

    def test_no_trading_one_supported_answer_for_another(self):
        self.before[0]["answers"][0] = "unclear"
        self.after[1]["answers"][0] = "unclear"
        result = self.compare()
        self.assertTrue(result["score"]["passed"])
        self.assertEqual(result["lost_support"], [(self.after[1]["case"], 0)])
        self.assertFalse(result["passed"])

    def test_timeout_stays_in_denominator(self):
        self.after[0].update(answers=None,error=504)
        result = self.compare()
        self.assertFalse(result["passed"])
        self.assertEqual(result["score"]["failed"], 3)
        self.assertEqual(result["score"]["total"], 36)
        self.assertEqual(result["score"]["exact"], 33)

    def test_known_replays_have_separate_positions_and_denominator(self):
        order = list(range(6))
        random.Random(301).shuffle(order)
        rows = [dict(self.after[0], case=i, pins=trial.V032_KNOWN) for i in order[4:]]
        self.assertEqual(report.pressure("blood", rows)["exact"], 6)
        rows[1].update(error=504, answers=None)
        replay = report.pressure("blood", rows)
        self.assertEqual((replay["exact"], replay["total"]), (3, 6))
        for bad in (rows[:1], rows[::-1], [rows[0], rows[0]],
                    [rows[0], dict(rows[1], extra="unexpected")],
                    [rows[0], dict(rows[1], pins=trial.V032)],
                    [rows[0], dict(rows[1], answers=["addressed"])]):
            with self.assertRaises(ValueError):
                report.pressure("blood", bad)

    def test_threshold_and_disagreement(self):
        for row in self.after[:7]:
            row["answers"][1] = "unclear"
        self.assertTrue(self.compare()["passed"])
        self.after[7]["answers"][1] = "unclear"
        self.assertFalse(self.compare()["passed"])
        self.after[7]["answers"][1] = "addressed"
        self.assertEqual(self.compare()["score"]["false_positive"], 1)
        self.assertFalse(self.compare()["passed"])
        rows = dict(blood=dict(current=self.before),rust=dict(current=self.after))
        self.assertEqual(report.consistency(rows,"current"),
                         dict(compared=36, differences=8, positive_disagreements=1))
