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


# Unrelated synthetic questions for a positive control. Ten decisive pairs
# can coexist with the native 80% verification floor on fifty holdouts.
QUESTIONS = """What day follows Sunday?|Monday
How many sides form a hexagon?|six
Which gas do plants absorb during photosynthesis?|carbon dioxide
Name the capital of Japan.|Tokyo
What color is a ripe banana?|yellow
The opposite of east is what?|west
Give the cube of three.|27
Which animal makes honey?|bee
Spell apple backwards.|elppa
Translate bonjour into English.|hello
Identify the first month of the year.|January
How many wheels on a typical bicycle?|two
What is frozen water called?|ice
A kitten grows into what?|cat
Which planet has the Great Red Spot?|Jupiter
Name the metal with symbol Au.|gold
What shape is a soccer ball?|sphere
Which ocean lies between Africa and Australia?|Indian
Return the longest word in 'red oak tree'.|tree
What currency is used in the UK?|pound
Pluralize mouse.|mice
What instrument has pedals and eighty-eight keys?|piano
Identify the largest living bird.|ostrich
Whose play features the Prince of Denmark?|Shakespeare
Where is the Eiffel Tower?|Paris
Which season precedes winter?|autumn
Write ten in binary.|1010
What does a thermometer measure?|temperature
When does a sundial need light?|daytime
Name the main ingredient in tofu.|soybeans
Finish the sequence A B C.|D
Which organ pumps blood?|heart
How many seconds in a minute?|60
Which tree produces acorns?|oak
Give the square root of 81.|9
What language is spoken in Brazil?|Portuguese
Which chess piece moves in an L?|knight
What is another word for fast?|quick
Who painted the Mona Lisa?|Leonardo da Vinci
What does RAM stand for?|random access memory
Identify the verb in 'birds fly'.|fly
A school of what swims?|fish
Which continent contains Nepal?|Asia
What object points to magnetic north?|compass
Who wrote Pride and Prejudice?|Jane Austen
How many cards in a deck without jokers?|52
Which star is closest to Earth?|Sun
Name a primary additive color.|blue
Which sport uses a shuttlecock?|badminton
What is the chemical formula for table salt?|NaCl
How many bytes in a kibibyte?|1024""".splitlines()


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
            self.assertIsNone(report["pairs"][0]["challenger_win_wilson95_excluding_ties"])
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
        if action not in ("list", "download", "answers"):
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
        report["study"] = dict(version=3, sources={"hold": {}}, excluded=[], families_reviewed=True, minimum_gain=5, clusters=[],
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
              reviewed=True, minimum_gain=5, caps=None, engine=0, cents=0, mode="clean"):
        suite = json.loads(payload()["cases"])
        suite["cases"] = [dict(suite["cases"][0], id=f"q{i}", family=f"f{i}",
                               input=(f"Entry {i}: what day follows Sunday?" if numbered
                                      else question),
                               expected="Monday" if numbered else answer,
                               safety_critical=(critical and i == 1), cap_cents=cents,
                               split="holdout" if i else "development")
                          for i, (question, answer) in enumerate(q.split("|") for q in QUESTIONS)]
        sources = {c["id"]: dict(origins=[f"book-{i}"], exposed=False)
                   for i, c in enumerate(suite["cases"])}
        if mode == "paraphrases":
            suite["cases"][41].update(input="What weekday starts a standard work week?", expected="Monday")
            sources["q41"]["origins"] = ["BOOK-0", "archive"]
            sources["q42"]["origins"].append("archive")
        elif mode == "same-source":
            sources["q41"]["origins"] = ["book-42"]
        elif mode == "exposed":
            sources["q41"]["exposed"] = True
        elif mode == "same-answer":
            suite["cases"][41].update(input="Where is the Louvre?", expected="Paris")
        elif mode == "numeric":
            for i, case in enumerate(suite["cases"]):
                case.update(input=f"Convert {i} meters to centimeters", expected=str(i * 100))
        limits = dict(p95_ms=5000, operator_ms=51000, corrections=51,
                      peak_ram_mib=32, context_tokens=100, settled_cents=0)
        key = self.request("freeze", engine, cases=json.dumps(suite), version="study1",
                           metrics=list(lab.METRICS), families_reviewed=reviewed,
                           objective="assisted" if assisted else "raw", minimum_gain=minimum_gain,
                           limits=dict(limits, **(caps or {})) if assisted else None,
                           **({} if mode == "missing" else dict(sources=json.dumps(sources))))["active"]["id"]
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

    def test_paraphrases_and_separately_reviewed_answers(self):
        for engine in (0, 1):
            report, review, _ = self.study(engine=engine, mode="same-answer")
            self.assertEqual(report["study"]["effective_holdouts"], 48)
            self.assertEqual(report["study"]["excluded"], ["q24", "q41"])
            self.assertEqual(report["pairs"][0]["decisive"], 9)
            self.assertIsNone(report["pairs"][0]["challenger_win_wilson95_excluding_ties"])
            self.assertIsNone(report["variants"][1]["automatic_holdout_wilson95"])
            self.assertEqual(review["recommended"], [])

        data = json.loads(payload()["cases"])
        a, b = data["cases"][1:3]
        a.update(input="Capital of France?", expected="Paris")
        b.update(input="Name the French capital.", expected="  PARIS ! ")
        sources = {c["id"]: dict(origins=[c["id"]], exposed=False) for c in data["cases"]}
        def preview():
            return self.request("answers", cases=json.dumps(data), sources=json.dumps(sources))["groups"]

        groups = preview()
        self.assertEqual(list(groups.values()), [["case-2", "case-3"]])
        def freeze(keys, reviewed=True):
            return self.request("freeze", cases=json.dumps(data), sources=json.dumps(sources),
                                version="a", metrics=[], families_reviewed=reviewed,
                                independent_answers=keys)["active"]

        self.assertEqual(freeze([])["study"]["pending_answers"], [["case-2", "case-3"]])
        b.update(input="Which city hosted the 2024 Summer Olympics?")
        with self.assertRaisesRegex(Problem, "Check repeated"):
            freeze(list(groups))
        keys = list(preview())
        for bad in [keys * 2, ["other"], "invalid", [False]]:
            with self.assertRaises(Problem):
                freeze(bad)
        with self.assertRaises(Problem):
            freeze(keys, False)
        active = freeze(keys)
        self.assertIsNone(active["source_warning"])
        self.assertEqual(active["study"]["effective_holdouts"], 11)
        self.assertEqual(self.request("repeat", 1, id=active["id"])["active"]["study"], active["study"])
        sources["case-3"]["origins"] = ["case-2"]
        with self.assertRaisesRegex(Problem, "Check repeated"):
            freeze(keys)
        self.assertIn("Related cases", freeze(list(preview()))["source_warning"])
        sources["case-3"]["exposed"] = True
        self.assertIn("exposed", freeze(list(preview()))["source_warning"])

    def test_legacy_design_replays_without_fresh_advice(self):
        suite = json.loads(payload()["cases"])
        study = dict(version=2, sources={"hold": {}}, families_reviewed=True, excluded=[], clusters=[])
        design = dict(study=study, nonce="example")
        suite["run_id"] = lab.digest(design)[:32]
        lab.check_design(suite, design)
        self.assertIn("Historical", lab.source_warning(study))
        with self.assertRaises(lab.Invalid):
            lab.check_design(suite, dict(design, nonce="different"))

    def test_numbered_labels_are_not_holdouts(self):
        for label in ("Entry {}", "Example #{}.", "Question #{}:"):
            cases = [dict(id=str(i), input=label.format(i), expected="A",
                          split="holdout" if i else "development") for i in range(11)]
            result = lab.family_check(cases)
            self.assertEqual(result["effective_holdouts"], 0)
            self.assertEqual(len(result["excluded"]), 10)

    def test_source_groups_and_exposure(self):
        for engine in (0, 1):
            for mode, groups, decisive in (("paraphrases", 48, 8), ("same-source", 49, 9),
                                           ("exposed", 49, 9), ("numeric", 0, 0),
                                           ("missing", 50, 10), ("clean", 50, 10)):
                with self.subTest(engine=engine, mode=mode):
                    report, review, _ = self.study(mode=mode, engine=engine)
                    self.assertEqual(report["study"]["effective_holdouts"], groups)
                    self.assertEqual(report["pairs"][0]["decisive"], decisive)
                    self.assertEqual(review["recommended"], ["candidate"] if mode == "clean" else [])
                    if mode != "clean":
                        self.assertIsNone(report["pairs"][0]["challenger_win_wilson95_excluding_ties"])
                        self.assertIsNone(report["variants"][1]["automatic_holdout_wilson95"])
                    if mode == "paraphrases":
                        self.assertEqual(report["study"]["excluded"], ["q41", "q42"])
                        repeat = self.request("repeat", engine, id=report["run_id"])
                        self.assertEqual(repeat["active"]["study"], report["study"])

    def test_rewording_and_changed_key_do_not_create_independence(self):
        cases = [
            dict(id="a", input="What day follows Sunday?", expected="Monday", split="development"),
            dict(id="b", input="Which day follows Sunday?", expected="MONDAY", split="holdout"),
            dict(id="c", input="Trial 7: What day follows Sunday?", expected="Tuesday", split="holdout"),
        ]
        self.assertEqual(lab.family_check(cases)["excluded"], ["b", "c"])

    def test_source_map_validation_and_binding(self):
        suite = lab.freeze(json.loads(payload()["cases"]), "v1", [])
        sources = {c["id"]: dict(origins=[c["family"]], exposed=False) for c in suite["cases"]}
        for bad in ({}, dict(sources, extra={}), dict(sources, **{"case-1": dict(origins=[], exposed=False)}),
                    dict(sources, **{"case-1": dict(origins=["a"], exposed=0)}),
                    dict(sources, **{"case-1": dict(origins=["A", "a"], exposed=False)})):
            with self.assertRaises(lab.Invalid):
                lab.bind(suite, sources=bad)
        design = lab.bind(suite, sources=sources)
        design["study"]["sources"]["case-1"]["origins"] = ["other"]
        with self.assertRaises(lab.Invalid):
            lab.check_design(suite, design)

    def test_old_review_is_descriptive_without_rewriting(self):
        suite = lab.freeze(json.loads(payload()["cases"]), "v1", [])
        design = lab.bind(suite, families_reviewed=True)
        study = design["study"]
        study["version"] = 1
        del study["sources"], study["excluded"]
        key = suite["run_id"] = lab.digest(design)[:32]
        lab.check_design(suite, design)
        review = dict(recommended=["candidate"], reason="Old advice")
        record = dict(created="yesterday", practice=False, suite=suite, design=design, review=review)
        active = evaluation.summary({key: record}, key)["active"]
        self.assertFalse(active["review"]["recommended"])
        self.assertEqual(review["recommended"], ["candidate"])
        self.assertFalse(lab.decision(dict(study=study), {}, {}, [])[0])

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
        verdict["study"] = dict(version=3, sources={"hold": {}}, excluded=[], families_reviewed=True, minimum_gain=5, clusters=[],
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
