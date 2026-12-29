"""Offline comparison API tests against both release builds."""
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import evaluation
import experiments as lab
from evaluation import EXAMPLES, LIMIT
from server import Center, Problem, config_lock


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
            self.assertFalse(report["recommended"])
            self.assertIn("Unbound", report["provenance"])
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


    def request(self, action, index=0, **args):
        data = dict(op="experiment", action=action, **args)
        if action not in ("list", "download"):
            data["confirm"] = True
        return evaluation.experiment(self.centers[index], data, config_lock, Problem)

    def test_frozen_run_cross_reads_and_review(self):
        cases = payload()["cases"]
        active = self.request("freeze", cases=cases, version="r1",
                              metrics=["context_tokens", "peak_ram_mib"])["active"]
        key = active["id"]
        self.assertEqual(self.request("list", 1, id=key)["active"], active)
        self.assertFalse(active["report"])
        results = json.loads(self.request("download", id=key, file="template")["text"])
        self.assertEqual(results["suite_sha256"], active["sha256"])
        for row, original in zip(results["variants"], json.loads(payload()["results"])["variants"]):
            for sample, values in zip(row["samples"], original["samples"]):
                sample.update(values, completed=True, peak_ram_mib=32, context_tokens=1000)
        second = self.request("repeat", 1, id=key)["active"]["id"]
        self.assertNotEqual(second, key)
        with self.assertRaises(Problem):
            self.request("score", id=second, results=json.dumps(results))
        with self.assertRaises(Problem):
            self.request("score", id=key, results=payload()["results"])
        scored = self.request("score", 1, id=key, results=json.dumps(results))
        with self.assertRaises(Problem):
            self.request("score", id=key, results=json.dumps(results))
        self.assertEqual(scored["history"][0]["peak_ram_mib"], "32")
        self.assertEqual(scored["active"]["report"]["pairs"][0]["decisive"], 1)
        votes = json.loads(self.request("download", id=key, file="ballot")["text"])
        self.assertNotIn("fixture-a", json.dumps(votes))
        self.assertEqual(len(votes), 24)
        for vote in votes:
            vote.update(score=3, reason="Synthetic", key_valid=True, unsupported=False)
        with self.assertRaises(Problem):
            self.request("review", id=key, reviewer="Jane", votes=json.dumps(votes[:-1]))
        votes[0]["key_valid"] = False
        votes[1]["unsupported"] = True
        state = self.request("review", id=key, reviewer="Jane", votes=json.dumps(votes))
        review = state["active"]["review"]
        self.assertFalse(review["recommended"])
        self.assertTrue(review["disputed"])
        self.assertEqual(sum(review["unsupported"].values()), 1)
        with self.assertRaises(Problem):
            self.request("review", 1, id=key, reviewer="Jane", votes=json.dumps(votes))
        self.assertEqual(state, self.request("list", 1, id=key))

    def test_history_protection(self):
        key = self.request("freeze", cases="practice", version="v1", metrics=[])["active"]["id"]
        state = self.request("practice", id=key)
        self.assertEqual(state["history"][0]["verified"], 10)
        with self.assertRaises(Problem):
            self.request("download", id=key, file="../../other")
        path = self.store / ".dashboard" / "experiments.json"
        state = json.loads(path.read_text())
        state["runs"][key]["suite"]["cases"][0]["input"] = "Altered"
        path.write_text(json.dumps(state))
        with self.assertRaises(Problem):
            self.request("list", id=key)
        with self.assertRaises(ValueError):
            evaluation.load(path.parent)

    def test_development_votes_cannot_reverse_held_out_review(self):
        report = dict(kind="quality", variants=[dict(id=name, reason="review required",
                      holdout=dict(samples=["hold"])) for name in ("a","b")],
                      pairs=[dict(decisive=10, difference_points=10, baseline="a", challenger="b",
                                  challenger_win_wilson95_excluding_ties=lab.interval(10, 10))])
        items, blank, votes = {}, [], []
        for name, held, dev in (("a", 4, 0), ("b", 3, 4)):
            for case, score in (("hold", held), ("dev", dev)):
                item = name + case
                items[item] = dict(case=case, variant=name)
                blank.append(dict(item=item, score=None, reason="", key_valid=None, unsupported=None))
                votes.append(dict(item=item, score=score, reason="Synthetic", key_valid=True, unsupported=False))
        result = lab.review(report, blank, dict(items=items), votes, "Tester")
        self.assertEqual(result["means"], {"a":4,"b":3})
        self.assertEqual(result["recommended"], [])

    def test_independent_selection_thresholds(self):
        verdict = dict(kind="quality", variants=[dict(reason="review required")]*2,
                       pairs=[dict(decisive=10, difference_points=10, baseline="a", challenger="b",
                                   challenger_win_wilson95_excluding_ties=lab.interval(10, 10))])
        def choose(a=3, b=4, unsupported=0):
            return lab.decision(verdict, dict(a=a,b=b), dict(a=0,b=unsupported), [])[0]
        self.assertEqual(choose(), ["b"])
        self.assertFalse(choose(b=3))
        self.assertFalse(choose(unsupported=1))
        verdict["pairs"][0]["difference_points"] = 1
        self.assertFalse(choose())
        verdict["pairs"][0]["difference_points"] = 10
        verdict["pairs"][0]["decisive"] = 1
        self.assertFalse(choose())
        verdict["pairs"][0]["decisive"] = 10
        verdict["variants"][1]["reason"] = "safety check failed"
        self.assertFalse(choose())


if __name__ == "__main__":
    unittest.main()
