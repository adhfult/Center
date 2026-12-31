"""Synthetic reviewer and telemetry probes, independent of the new blind cases."""
from copy import deepcopy
from pathlib import Path
import sys
import unittest

import advisor
import countercheck
import review_holdout as trial

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "comparison"))
import v035


class Review(unittest.TestCase):
    def decide(self, label, text, word="yes"):
        payload = dict(mode="critique", criteria={"q": label}, proposal=advisor.passage_map(text))
        reply = "1 " + word
        choices = advisor.details(label)
        if len(choices) > 1:
            reply = dict(focus=choices[0], decision=reply)
        return advisor.compact_review({"q": reply}, payload, wire=True)["ratings"]["q"]

    def test_access_and_compound(self):
        label = "Guests can use the meeting room."
        self.assertEqual(self.decide(label, "The meeting room is open to the public."), "addressed")
        self.assertNotEqual(self.decide(label, "Only employees can use the meeting room."), "addressed")
        for text in ("The meeting room is closed to public access.",
                     "The meeting room is closed to guests.",
                     "Guests are barred from the meeting room.",
                     "The meeting room is unavailable to guests.",
                     "The meeting room will not be open to everyone.",
                     "The meeting room is open to all employees."):
            self.assertNotEqual(self.decide(label, text), "addressed")
        self.assertTrue(countercheck.different_subject("Marta can use the meeting room.", "Meeting room is open."))
        label = "The instructor will conduct classes in French and German."
        text = "An instructor will lead classes in French and German."
        self.assertEqual(self.decide(label, text), "addressed")
        for word in ("no", "partial"):
            self.assertNotEqual(self.decide(label, text, word), "addressed")
        self.assertFalse(advisor.complete_conjunction("Select A and B.", "Select and B."))

    def test_quantity_conflict_does_not_define_material(self):
        text = "120 copies of the catalog. 130 copies of the catalog."
        self.assertEqual(countercheck.inspect(text, "Catalog material")["status"], "none")
        self.assertEqual(countercheck.inspect(text, "Quantity and material of the catalog")["status"], "conflict")

    def test_distinguish_sign_units_and_actors(self):
        for label, text in (
            ("Lara will pay Kevin.", "Kevin will pay Lara."),
            ("Lara will pay Kevin.", "Lara will call Kevin."),
            ("Guests can use the meeting room.", "Volunteers can use the meeting room."),
            ("The sensor reports -17.", "The sensor reports +17."),
            ("Crates weigh 50 kg.", "Crates weigh 50 g."),
            ("Rate is 17%.", "Rate is 17."),
            ("The box is 15 cm.", "The box is 1.5 cm."),
            ("Limit < 7 kg.", "Limit > 7 kg.")):
            self.assertNotEqual(self.decide(label, text), "addressed", label)

    def test_fixed_instructions_exclude_untrusted_text(self):
        payload = dict(mode="critique", criteria={"k":"secret label"}, proposal={"1":"secret proposal"})
        prompt = advisor.review_prompt(advisor.schema(payload, wire=True))
        self.assertNotIn("secret", prompt)
        self.assertIn("[[1]]", prompt)

    def test_different_roles_and_weak_schedules(self):
        for word in ("yes", "partial", "no"):
            self.assertEqual(self.decide("Morgan will operate the crane.",
                                         "Daria alone will operate the crane.", word), "missing")
            self.assertEqual(self.decide("Plant flowers on Lake Street.",
                                         "Plant flowers on Garden Avenue.", word), "missing")
            self.assertEqual(self.decide("The engineer will inspect the motor every week.",
                                         "The engineer will check the motor periodically.", word), "unclear")

    def test_reference_retention_includes_preexisting_losses(self):
        import v035_replay
        rows = v035_replay.reference_rows("v035", "blood", None)
        original = [dict(row, answers=list(row["answers"])) for row in rows[:12]]
        # Dropping all positives in a previous trial must not reset the baseline.
        misses = [dict(row, answers=["missing"] * 3) for row in original]
        self.assertTrue(v035_replay.lost_support(rows + misses, misses, "v035", trial.V035))

    def test_diagnoses(self):
        classify = v035.classify
        r = dict(candidates=[1, 3], line=1, verdict="addressed")
        self.assertEqual(classify("a", 2, "missing", r), "retrieval")
        self.assertEqual(classify("a", 3, "addressed", r), "selection")
        self.assertEqual(classify("a", 1, "unclear", r), "guard_override")
        self.assertEqual(classify("u", None, "addressed", r), "unsupported_accepted")
        self.assertEqual(classify("a", 1, None, None), "failed")
        self.assertEqual(classify("a", 1, "missing", dict(r, verdict="missing")), "verdict")

    def test_observer_replay_and_redaction(self):
        case = ["Mina will check private invoices.", "Mina checks invoices.", "Event time", "Event room"]
        payload = dict(mode="critique", proposal=advisor.passage_map(case[0]),
                       criteria=dict(zip(trial.IDS,case[1:])))
        reply = dict(zip(trial.IDS, ["1 yes", "1 no", "1 no"]))
        result = advisor.compact_review(reply, payload, wire=True)
        trace = v035.diagnose(advisor, payload, reply, result)
        self.assertNotIn("private", str(trace))
        row = dict(diagnostic=trace, answers=list(result["ratings"].values()), error=None,
                   passages=trial.cited_lines(payload, result))
        v035.verify_trace(advisor, case, row)
        for key, fake in (("line", 99), ("candidates", [2]), ("focus", True), ("guard", "fiction")):
            forged = deepcopy(row)
            forged["diagnostic"][0][key] = fake
            with self.assertRaises(ValueError):
                v035.verify_trace(advisor, case, forged)

    def test_destination_counts_must_match_the_local_clause(self):
        text = "The lab will put six sensors east and two west."
        for word in ("yes", "partial", "no"):
            self.assertEqual(self.decide("The lab will install six sensors west.", text, word), "missing")
        self.assertEqual(self.decide("The lab will install two sensors west.", text), "addressed")
        self.assertNotEqual(self.decide("The lab will install six sensors west.",
                                        "The lab will install six sensors east or west."), "addressed")

    def test_distinguish_methods_and_values(self):
        for question, support, wrong in (
                ("The host will email the outline.", "The host will send the outline by email.",
                 "The host will send the outline by courier."),
                ("The nurse will measure how long each visitor waits.",
                 "The nurse will time each visitor's wait.", "The nurse will visit each visitor.")):
            self.assertEqual(self.decide(question, support), "addressed")
            self.assertNotEqual(self.decide(question, wrong), "addressed")
        self.assertNotEqual(self.decide("What is the club email?", "The club uses email."), "addressed")

    def test_simple_lists_may_reorder_items_but_not_assignments(self):
        label = "The shop will provide brushes and pencils."
        text = "The shop will supply pencils and brushes."
        self.assertEqual(self.decide(label, text), "addressed")
        self.assertEqual(self.decide(label, text.replace("supply", "provide")), "addressed")
        self.assertNotEqual(self.decide(label, text, "partial"), "addressed")
        for problem in ("The shop will supply pencils and brushes only if funded.",
                        "The shop will supply pencils and paints.",
                        "The vendor will supply pencils and brushes."):
            self.assertNotEqual(self.decide(label, problem), "addressed")
        self.assertFalse(advisor.complete_conjunction("The shop will supply Tim and Ava.",
                                                      "The shop will supply Ava and Tim."))

    def test_named_times_compete_and_weekdays_recur(self):
        self.assertEqual(countercheck.inspect("The class starts at noon. The same class starts at 3 pm.",
                                              "Class start time")["status"], "conflict")
        self.assertEqual(countercheck.inspect("The class starts at noon. The same class starts at 12:00.",
                                              "Class start time")["status"], "none")
        self.assertFalse(countercheck.different_subject("Deliver every Friday", "Deliver on Fridays"))
        self.assertTrue(countercheck.different_subject("Deliver every Friday", "Deliver on Thursdays"))

    def test_quantity_stays_with_item_and_recipient(self):
        for label, proposal in (
            ("The lab will install two sensors west.",
             "The lab will put six sensors east and two cameras west."),
            ("We will set aside six meals for guests.",
             "We will set aside six meals for staff and two for guests."),
            ("We will set aside six meals for guests.",
             "We will set aside six meals for staff and six passes for guests."),
            ("We will press olives into oil.", "We will press seeds into oil."),
            ("The team will update the chart weekly.", "The team will update the chart each month."),
            ("Guests can use the library.", "The library is open to all volunteers.")):
            self.assertNotEqual(self.decide(label, proposal), "addressed", label)
        self.assertEqual(self.decide("We will set aside two meals for guests.",
                                     "We will set aside six meals for staff and two for guests."),
                         "addressed")
        self.assertEqual(self.decide("The team will update the chart weekly.",
                                     "The team will update the chart every week."), "addressed")

    def test_qualified_recipient(self):
        label = "The guests will receive green tickets."
        text = "We will issue green tickets to staff and blue tickets to guests."
        self.assertEqual(self.decide(label, text), "missing")
        self.assertEqual(self.decide(label, text.replace("staff", "guests")), "unclear")
        self.assertEqual(self.decide(label, "We will issue green tickets to guests."), "addressed")

    def test_object_coverage(self):
        for label, complete, incomplete in (
                ("We will paint all of the north fence.", "We will paint the entire north fence.",
                 "We will paint part of the north fence."),
                ("We will examine every document.", "We will examine each document.",
                 "We will examine some documents.")):
            self.assertEqual(self.decide(label, complete), "addressed")
            self.assertNotEqual(self.decide(label, incomplete), "addressed")

    def test_cannot_import_a_material_detail_from_a_different_sentence(self):
        self.assertNotEqual(self.decide("The office will reimburse ferry tickets.",
                                        "The office will reimburse train tickets."), "addressed")
        self.assertEqual(self.decide("The library will hold a third workshop.",
                                     "The library will hold a workshop. A third is under review."), "unclear")
        self.assertEqual(self.decide("The team will review costs every Thursday.",
                                     "The team will review costs periodically.", "no"), "unclear")
        self.assertEqual(self.decide("They will ship parcels within four days.",
                                     "They will ship parcels promptly.", "no"), "unclear")
