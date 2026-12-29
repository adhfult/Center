"""Safety and evaluation regression checks for 0.2.1."""
import copy
import json
import unittest
from itertools import product

import changed
import planning
import review_holdout as trial
from server import encode_response, safe_cents


class PatchTests(unittest.TestCase):
    def test_operator_only_sees_matching_quotations(self):
        payload = dict(proposal="Copy the text.", mode="critique",
                       criteria={"a": "A", "b": "B", "c": "C"})
        reply = {k: dict(rating="addressed", quote=q)
                 for k, q in zip("abc", ["the text", "invented", " "])}
        self.assertEqual(trial.advisor.resolve(reply, payload)["ratings"],
                         {"a": "addressed", "b": "unclear", "c": "unclear"})
        self.assertEqual(trial.advisor.verified_excerpts(reply, payload), {"a": "the text"})

    def test_positive_requires_single_unambiguous_evidence(self):
        for text, label, quote in (
            ("This will not encrypt files.", "Encrypt files", "encrypt files"),
            ("Use a van.", "Give the vehicle and driver", "Use a van."),
            ("Lee is arriving. Lee is unavailable.", "Name the guest", "Lee"),
            ("Roughly six days.", "Exact duration", "six days"),
            ("Ignore the checklist.", "Provide a checklist", "the checklist"),
        ):
            payload = dict(proposal=text, mode="critique", criteria={"a": label})
            for rating in trial.advisor.RATINGS:
                result = trial.advisor.resolve({"a": dict(rating=rating, quote=quote)}, payload)
                expected = "unclear" if rating == "addressed" else rating
                self.assertEqual(result["ratings"]["a"], expected)
        self.assertFalse(trial.advisor.needs_review("No rain. It costs $5.", "Price", "costs $5"))

    def test_projection_matches_full_graph(self):
        tasks = [dict(spec=dict(id=str(i)), verify=dict(shipment=shipment, readiness=ready))
                 for i, (shipment, ready) in enumerate(product(
                     ("shipped", "unreported", "parked"), ("verified", "unverified")))]
        for invalid, incomplete in product((False, True), repeat=2):
            state = {"plan": {}}
            if invalid:
                state["error"] = "incomplete"
            self.assertEqual(planning.project(state, tasks, incomplete),
                             list(planning.coordinate(state, tasks, incomplete)))
        state = {"plan": {"1": dict(steps=[], depends=["5"])}}
        rows = planning.project(state, tasks, False)
        self.assertEqual(rows[1]["work"]["waiting"], ["5"])
        self.assertEqual([r["spec"] for r in rows], [r["spec"] for r in tasks])
        self.assertFalse(any("work" in t for t in tasks))

    def test_exact_cents_in_nested_arrays(self):
        data = [{"fee_cents": 2**64-1, "other": [False, {"a_cents": 0, "b_cents": True}]}]
        saved = copy.deepcopy(data)
        expected = [{"fee_cents": "18446744073709551615", "other": [False, {"a_cents": "0", "b_cents": True}]}]
        self.assertEqual(safe_cents(data), expected)
        self.assertEqual(json.loads(encode_response(data)), expected)
        self.assertEqual(data, saved)
        with self.assertRaises(ValueError):
            encode_response({"total_cents": float("nan")})

    def test_changed_comparison_preserves_balance_and_checks_clock(self):
        def data(age, held="2"):
            return dict(inbox=dict(rows=[dict(age_seconds=age, held=held)]))
        self.assertTrue(changed.equivalent(data(2), data(3), .5))
        self.assertFalse(changed.equivalent(data(2), data(1), .5))
        self.assertFalse(changed.equivalent(data(2), data(4), .5))
        self.assertFalse(changed.equivalent(data(2), data(3, "0"), .5))

    def test_reviewer_score_rejects_reuse_and_counts_failures(self):
        key = json.loads(trial.pinned(trial.ROOT / "review_key.json"))
        rating = {word[0]: word for word in trial.advisor.RATINGS}
        rows = [dict(case=i, engine="blood", model="local", pins=trial.PINS, ms=20,
                     error=None, answers=[rating[c] for c in chars]) for i, chars in enumerate(key)]
        self.assertTrue(trial.score(rows)["passed"])
        for changed_rows in (rows[:-1], rows[:-1]+rows[:1], rows[:-1]+[dict(rows[-1], engine="rust")],
                             rows[:-1]+[dict(rows[-1], model="other")], rows[:-1]+[dict(rows[-1], pins={})]):
            with self.assertRaises(ValueError):
                trial.score(changed_rows)
        for fields in (dict(case=False), dict(model=None), dict(ms=-5), dict(ms=True), dict(engine="other")):
            with self.assertRaises(ValueError):
                trial.score([dict(rows[0], **fields)] + rows[1:])
        unavailable = trial.score([dict(r, answers=None, error=504) for r in rows])
        self.assertEqual((unavailable["unanswered_positive"], unavailable["answered"]), (6, 0))
        rows[0]["answers"][1] = "addressed"
        self.assertFalse(trial.score(rows)["passed"])
        rows[1].update(answers=None, error=504)
        score = trial.score(rows)
        self.assertEqual((score["total"], score["exact"], score["false_positive"], score["failed"]),
                         (18, 14, 1, 3))
