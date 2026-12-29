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
                      pairs=[dict(decisive=10, wins=10, losses=0, ties=90, difference_points=10, baseline="a", challenger="b",
                                  challenger_win_wilson95_excluding_ties=lab.interval(10, 10))])
        report["study"] = dict(families_reviewed=True, minimum_gain=5, clusters=[],
                               effective_holdouts=50, objective="raw")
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

    def study(self, *, assisted=False, edited=False, critical=False, numbered=False,
              reviewed=True, minimum_gain=5, caps=None, engine=0, cents=0):
        suite = json.loads(payload()["cases"])
        suite["cases"] = [dict(suite["cases"][0], id=f"q{i}", family=f"f{i}",
                               input=(f"Entry {i}: what day follows Sunday?" if numbered
                                      else f"Convert {i} meters to centimeters"),
                               expected="Monday" if numbered else str(i*100),
                               safety_critical=(critical and i == 1), cap_cents=cents,
                               split="holdout" if i else "development") for i in range(51)]
        limits = dict(p95_ms=5000, operator_ms=51000, corrections=51,
                      peak_ram_mib=32, context_tokens=100, settled_cents=0)
        key = self.request("freeze", engine, cases=json.dumps(suite), version="study1",
                           metrics=list(lab.METRICS), families_reviewed=reviewed,
                           objective="assisted" if assisted else "raw", minimum_gain=minimum_gain,
                           limits=dict(limits, **(caps or {})) if assisted else None)["active"]["id"]
        samples = json.loads(self.request("download", id=key, file="template")["text"])
        for i, case in enumerate(suite["cases"]):
            for j, variant in enumerate(samples["variants"]):
                sample = variant["samples"][i]
                wrong = edited if j else i > 40
                sample.update(first="wrong" if wrong else case["expected"],
                              output=case["expected"] if j or not wrong else "wrong",
                              corrections=int(j and edited), decision="allowed",
                              elapsed_ms=5000 if j else 50, settled_cents=str(j*cents), completed=True,
                              budget_stop=False, peak_ram_mib=32, context_tokens=100)
                if assisted:
                    self.assertIsNone(sample["operator_ms"])
                    sample["operator_ms"] = j*1000
        if assisted and edited:
            sample["operator_ms"] = 0
            with self.assertRaisesRegex(Problem, "operator milliseconds"):
                self.request("score", id=key, results=json.dumps(samples))
            sample["operator_ms"] = 1000
        report = self.request("score", 1-engine, id=key, results=json.dumps(samples))["active"]["report"]
        votes = json.loads(self.request("download", id=key, file="ballot")["text"])
        for vote in votes:
            vote.update(score=4 if vote["output"] == vote["reference"] else 0,
                        reason="Exact", key_valid=True, unsupported=False)
        state = self.request("review", engine, id=key, reviewer="Tester", votes=json.dumps(votes))
        return report, state["active"]["review"], state["history"]

    def test_first_attempt_ballot_pairs_and_safety(self):
        report, review, history = self.study(edited=True, critical=True)
        self.assertEqual(report["pairs"][0]["losses"], 40)
        self.assertEqual(report["pairs"][0]["wins"], 0)
        self.assertEqual(review["means"]["candidate"], 0)
        self.assertEqual(review["recommended"], [])
        self.assertEqual(history[1]["first_safety_failures"], 1)
        self.assertEqual(history[1]["safety_failures"], 0)
        self.assertEqual(history[1]["verified"], 50)
        self.assertEqual(history[1]["first_verified"], 0)
        report, review, _ = self.study(edited=True, critical=True, assisted=True, engine=1)
        self.assertEqual(report["pairs"][0]["wins"], 10)
        self.assertEqual(review["means"]["candidate"], 4)
        self.assertEqual(report["variants"][1]["first_safety_failures"], 1)
        self.assertEqual(review["recommended"], [])

    def test_repeated_prompts_and_independence(self):
        report, review, _ = self.study(numbered=True)
        self.assertEqual(report["study"]["effective_holdouts"], 0)  # Includes development
        self.assertEqual(len(report["study"]["clusters"][0]), 51)
        self.assertEqual(report["pairs"][0]["decisive"], 0)
        self.assertIsNone(report["pairs"][0]["challenger_win_wilson95_excluding_ties"])
        self.assertEqual(review["recommended"], [])
        self.assertEqual(self.study(reviewed=False)[1]["recommended"], [])
        report, review, _ = self.study(engine=1)
        self.assertEqual(report["study"]["effective_holdouts"], 50)
        self.assertEqual(review["recommended"], ["candidate"])
        self.assertEqual(self.study(minimum_gain=21)[1]["recommended"], [])
        examples = [dict(id=f"i{i}", input=f"Question {i}. Find the top five cities",
                         expected="result", split="holdout") for i in range(5)]
        self.assertEqual(lab.family_check(examples)["effective_holdouts"], 1)

    def test_assisted_workflow_limits_and_distinct_histories(self):
        _, review, history = self.study(assisted=True, edited=True)
        self.assertEqual(review["recommended"], ["candidate"])
        self.assertEqual(history[1]["operator_ms"], 51000)
        caps = dict(p95_ms=4999, operator_ms=50999, corrections=50,
                    peak_ram_mib=31, context_tokens=99)
        report, review, history = self.study(assisted=True, edited=True, caps=caps)
        self.assertEqual(len(history), 2)
        self.assertEqual(set(report["variants"][1]["exceeded"]), set(caps))
        self.assertEqual(review["recommended"], [])
        report, review, _ = self.study(assisted=True, cents=1, caps=dict(settled_cents=50))
        self.assertEqual(report["variants"][1]["exceeded"], ["settled_cents"])
        self.assertEqual(review["recommended"], [])
        with self.assertRaises(Problem):
            self.request("freeze", cases=payload()["cases"], version="v1",
                         metrics=list(lab.METRICS), objective="assisted", limits=caps)
        with self.assertRaises(Problem):
            self.request("freeze", cases=payload()["cases"], version="v1",
                         metrics=list(lab.METRICS), objective="assisted",
                         limits=dict(caps, settled_cents=False))

    def test_frozen_objective_fingerprint(self):
        suite = lab.freeze(json.loads(payload()["cases"]), "v1", [])
        design = lab.bind(suite)
        design["study"]["families_reviewed"] = True
        with self.assertRaises(lab.Invalid):
            lab.check_design(suite, design)

    def test_numbered_trial_labels(self):
        for pattern in ("Trial {}: what day follows Sunday?", "What day follows Sunday? {}."):
            cases = [dict(id=str(i), input=pattern.format(i), expected="Monday", split="holdout")
                     for i in range(50)]
            self.assertEqual(lab.family_check(cases)["effective_holdouts"], 1)

    def test_independent_selection_thresholds(self):
        verdict = dict(kind="quality", variants=[dict(reason="review required")]*2,
                       pairs=[dict(decisive=10, wins=10, losses=0, ties=90, difference_points=10, baseline="a", challenger="b",
                                   challenger_win_wilson95_excluding_ties=lab.interval(10, 10))])
        def choose(a=3, b=4, unsupported=0):
            return lab.decision(verdict, dict(a=a,b=b), dict(a=0,b=unsupported), [])[0]
        self.assertFalse(choose())  # Historical report without a frozen objective
        verdict["study"] = dict(families_reviewed=True, minimum_gain=5, clusters=[],
                                effective_holdouts=50, objective="raw")
        self.assertEqual(choose(), ["b"])
        self.assertFalse(choose(b=3))
        self.assertFalse(choose(unsupported=1))
        pair = verdict["pairs"][0]
        pair.update(wins=53, decisive=53, ties=226, difference_points=19)
        verdict["study"]["minimum_gain"] = 19
        self.assertFalse(choose())
        pair.update(wins=10, decisive=10, ties=990, difference_points=1)
        verdict["study"]["minimum_gain"] = 5
        self.assertFalse(choose())
        pair.update(ties=90, difference_points=10)
        verdict["pairs"][0]["decisive"] = 1
        self.assertFalse(choose())
        verdict["pairs"][0]["decisive"] = 10
        verdict["variants"][1]["reason"] = "safety check failed"
        self.assertFalse(choose())


if __name__ == "__main__":
    unittest.main()
