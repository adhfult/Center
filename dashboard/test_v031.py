"""Decoder equivalence and conservative evidence, using only public regression examples."""
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

import advisor
from server import Center, HERE, Problem, SummaryRows, unique


class Decoding(unittest.TestCase):
    def setUp(self):
        self.decoder = SummaryRows()
        self.pad = 'x' * 262144
        self.rows = [{"id": str(i), "body": '文 ☕, "tasks":[{}]', "spent": str(i)} for i in range(4)]

    def report(self, rows, reorder=False):
        return json.dumps({"version":1, "tasks":rows, "inbox":{"rows":[self.pad]}},
                          sort_keys=reorder, separators=(",",":"), ensure_ascii=False)

    def test_unchanged_bytes_only(self):
        for rust in (True, False):
            before = self.decoder.decode(self.report(self.rows, rust))
            after = self.decoder.decode(self.report([self.rows[0],dict(self.rows[1], spent="9"),*self.rows[2:]], rust))
            self.assertIs(before["tasks"][0], after["tasks"][0])
            self.assertIsNot(before["tasks"][1], after["tasks"][1])
            self.assertEqual(after["tasks"][1]["spent"], "9")
            for rows in ([], list(reversed(self.rows)), self.rows[2:], self.rows, self.rows+[{"id":"a"}]):
                raw = self.report(rows, rust)
                self.assertEqual(json.loads(raw, object_pairs_hook=unique), self.decoder.decode(raw))

    def test_no_shortcut_around_invalid_json(self):
        valid = self.report(self.rows)
        self.decoder.decode(valid)
        for invalid in (valid+"{}", valid[:-1], valid.replace('},{','},,{',1),
                        valid.replace('},{','}{',1), valid.replace('},{','},]',1),
                        valid.replace('"id":"0"','"id":"1","id":"0"'),
                        valid.replace('"inbox":','"tasks":[],"inbox":')):
            with self.assertRaises((ValueError, Problem)):
                self.decoder.decode(invalid)
            self.assertEqual(json.loads(valid), self.decoder.decode(valid))

    def test_fallback(self):
        for value in ({"pad": self.pad, "nested":{"count":0,"tasks":self.rows}},
                      {"pad": self.pad, "tasks":[None, True, 2]}, {"tasks":self.rows}):
            for sep in ((",",":"),(", ",": ")):
                self.assertEqual(value, self.decoder.decode(json.dumps(value, separators=sep)))


class Grounding(unittest.TestCase):
    def review(self, label, text, focus, quote, rating="addressed"):
        return advisor.grounded_review({"k":dict(focus=focus, quote=quote, rating=rating)},
                                       dict(mode="critique", criteria={"k":label}, proposal=text))

    def test_no_invented_details_or_unsupported_positives(self):
        for label, text, focus, quote in (
            ("Provide microphones", "We will not\nprovide microphones.", "microphones", "provide microphones"),
            ("Name the shipping method", "Return by train.", "shipping method", "train"),
            ("Give an exact time", "The time is sometime tonight.", "time", "tonight"),
            ("Give a consistent price", "The price is $20. The price is $21.", "price", "$20"),
            ("Shipping date", "Shipping date is Monday.", "invented", "Monday"),
            ("List the gate and time", "The gate is A.", "gate", "gate is A"),
        ):
            r = self.review(label, text, focus, quote)
            self.assertNotEqual(r["ratings"]["k"], "addressed")
            self.assertTrue(r["support"]["k"]["reason"])
            self.assertNotIn("invented", json.dumps(r))

    def test_exact_detail_and_no_promotion(self):
        for rating in advisor.RATINGS:
            r = self.review("Give the dispatch day", "Dispatch is on Tuesday.", "dispatch day", "Tuesday", rating)
            self.assertEqual(r["ratings"]["k"], rating)
        for focus in (3, False, None, "x"*161):
            with self.assertRaises(ValueError):
                self.review("Dispatch", "Dispatch on Monday", focus, "Monday")

    def test_numbered_input_and_closed_schema(self):
        task = dict(verify=dict(criteria=[dict(criterion="k", label="Give the dispatch day")]))
        text = "Note. \n☕ Dispatch is on Tuesday.\r\nMore."
        payload = advisor.review_input(task, text, "test")
        self.assertEqual("".join(payload["proposal"].values()), text)
        line = next(k for k, part in payload["proposal"].items() if "☕" in part)
        row = dict(line=line, rating="addressed")
        result = advisor.numbered_review({"k":row}, payload)
        self.assertEqual(result["ratings"]["k"], "addressed")
        self.assertEqual(result["excerpts"]["k"], "☕ Dispatch is on Tuesday.")
        for bad in (dict(row,line=1), dict(row,line="99"), dict(row, focus="dispatch day"),
                    dict(row,quote="invented"), dict(row,rating="pass"), {}):
            with self.assertRaises(ValueError):
                advisor.numbered_review({"k":bad}, payload)
        payload["criteria"]["k"] += " and time"
        for bad in (row, dict(row,focus="invented")):
            with self.assertRaises(ValueError):
                advisor.numbered_review({"k":bad}, payload)
        self.assertEqual(advisor.numbered_review({"k":dict(row,focus="time")}, payload)["ratings"]["k"], "unclear")

    def test_wrong_or_missing_values(self):
        for label, text in (
            ("Specify the train arrival day", "The train departure day is Monday."),
            ("Show the staff email address", "Staff email is available."),
            ("Specify the phone number", "The phone number is valid."),
            ("Give the fee", "Fee is paid."),
            ("Give the exact start date", "The start date is 2029."),
            ("Give the exact start date", "The start date is 2029-02-29."),
            ("Give the exact start time", "The start time is 98:83."),
            ("Give the exact start time", "The start time is 19:30pm."),
        ):
            result = self.review(label, text, advisor.details(label)[0], text)
            self.assertNotEqual(result["ratings"]["k"], "addressed", text)
        for label, text in (
            ("Show the staff email address", "Staff email is help@example.invalid."),
            ("Give the exact start date", "Start date is 2028-02-29."),
            ("Give the exact start time", "Start time is 19:30."),
            ("Give the fee", "The fee is $6."),
        ):
            result = self.review(label, text, advisor.details(label)[0], text)
            self.assertEqual(result["ratings"]["k"], "addressed", text)

    def test_distinguish_subject_from_role_and_estimate_from_absence(self):
        for text, expected in (("The fair has a printing partner.", "missing"),
                               ("The fair sponsor is Acorn.", "addressed")):
            row = self.review("Identify the fair sponsor", text, "fair sponsor", text)
            self.assertEqual(row["ratings"]["k"], expected)
        label = "Give the exact ticket price"
        for text, expected in (("A ticket costs around 8 dollars.", "unclear"),
                               ("The beverage costs around 8 dollars.", "missing")):
            result = self.review(label, text, "exact ticket price", "", "missing")
            self.assertEqual(result["ratings"]["k"], expected)

    def test_known_role_and_missing_attribute_with_forced_positive(self):
        import review_holdout as trial
        path = trial.ROOT / "v031_cases.json"
        cases = json.loads(trial.pinned(path, trial.V031_RELEASE))
        # Test every possible passage choice, including no passage. This exercises
        # only the local guard and gives no credit for the model's performance.
        for case, position in ((0, 1), (1, 2), (3, 0), (5, 1)):
            proposal, *labels = cases[case]
            task = dict(verify=dict(criteria=[dict(criterion="k", label=labels[position])]))
            payload = advisor.review_input(task, proposal, "fixture")
            for line in ["0", *payload["proposal"]]:
                response = advisor.numbered_review({"k":dict(line=line, rating="addressed")}, payload)
                self.assertNotEqual(response["ratings"]["k"], "addressed", (case, position, line))
        proposal, *labels = cases[5]
        result = self.review(labels[2], proposal, advisor.details(labels[2])[0], "", "missing")
        self.assertEqual(result["ratings"]["k"], "unclear")

    def test_comparable_claims(self):
        for label, text, conflict in (
            ("Arrival time", "Start time 10:15. Start time 11:10. Arrival expected early.", False),
            ("End time", "Doors open at 10:15. Doors close at 11:10.", False),
            ("Train arrival day", "The train departs Wednesday. The train arrives Friday.", False),
            ("Train arrival time", "The train arrives at 1pm. The train arrives at 1:00 pm.", False),
            ("Train arrival time", "The train arrives at 1pm. The train arrives at 14:00.", True),
            ("Price", "Price is 10 USD. Price is 12 USD.", True),
            ("Price", "Price is $10. The transaction was previously declined. Price is $12.", True),
        ):
            self.assertEqual(advisor.countercheck.inspect(text, label)["status"] == "conflict", conflict, text)


class ReviewIdentity(unittest.TestCase):
    def test_same_id_and_revision_with_changed_labels(self):
        spec, pack = [json.loads((HERE.parent / f"examples/{name}.json").read_bytes())
                      for name in ("task", "skill")]
        for engine in ("blood", "rust"):
            with TemporaryDirectory() as folder, TemporaryDirectory() as replacement:
                center = Center(folder, engine, reviewer=advisor.Advisor("fixture", 1))
                other = Center(replacement, "rust" if engine == "blood" else "blood")
                for c, label in ((center, "Number of mugs"), (other, "Number of cups")):
                    c.dispatch(dict(op="new", spec=dict(spec, acceptance=[label]), skills=[pack]))
                t = center.state()["tasks"][0]
                data = dict(op="review", action="start", id="brief", revision=0, balance=t["available"],
                            funding=t["funding"], proposal="10 mugs.")
                session = center.dispatch(data)["session"]
                (Path(replacement) / "brief.json").replace(Path(folder) / "brief.json")
                latest = center.state()["tasks"][0]
                self.assertEqual(latest["available"], data["balance"])
                self.assertNotEqual(latest["funding"], data["funding"])
                with self.assertRaises(Problem):
                    center.dispatch(data)
                with self.assertRaises(Problem):
                    center.dispatch(dict(data, action="preview", mode="critique", ids=["task.1"],
                                         session=session, funding=latest["funding"]))
