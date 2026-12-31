"""Production transport and scoring boundaries. No real listener or task store required."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import subprocess
import sys
import time
import unittest
from unittest.mock import patch

import advisor
import test_advisor
from server import Problem


class Admission(unittest.TestCase):
    def setUp(self):
        self.fixture = test_advisor.AdvisorTest()
        self.fixture.setUp()
        self.addCleanup(self.fixture.doCleanups)

    def test_busy_never_sends_and_cannot_cancel_owner(self):
        slow, active = self.fixture.model(wait=True)
        other, _ = self.fixture.model()
        with ThreadPoolExecutor(1) as pool:
            future = pool.submit(slow.suggest, self.fixture.payload, Problem, "guide")
            self.assertTrue(active.wait(3))
            with patch.object(other, "_request") as send:
                with self.assertRaisesRegex(Problem, "Nothing was sent") as error:
                    other.suggest(self.fixture.payload, Problem, "review")
                self.assertEqual(error.exception.status, 409)
                send.assert_not_called()
            self.assertEqual(other.status("review", True), {"stage": "idle"})
            self.assertEqual(slow.status("guide")["stage"], "waiting")
            slow.status("guide", True)
            with self.assertRaisesRegex(Problem, "cancelled"):
                future.result(timeout=3)
        self.assertEqual(other.suggest(self.fixture.payload, Problem, "next")["skill"], "test")

    def test_another_process_cannot_start_then_release_on_exit(self):
        script = """
import os
import advisor
from server import Problem
try:
    with advisor.inference_slot(Problem):
        os._exit(0)
except Problem as exc:
    sys.exit(42 if exc.status == 409 else 1)
"""
        def attempt():
            return subprocess.run([sys.executable, "-B", "-c", "import sys\n" + script],
                                  cwd=Path(__file__).resolve().parent, timeout=12).returncode
        with advisor.inference_slot(Problem):
            self.assertEqual(attempt(), 42)
        self.assertEqual(attempt(), 0)
        with advisor.inference_slot(Problem):
            pass

    def test_no_dispatch_after_expiration_and_release_on_bad_reply(self):
        client, _ = self.fixture.model(reply='{"extra":"invalid"}')
        job = advisor.Job("old")
        job.start = time.monotonic() - advisor.DEADLINE - 1
        with patch("advisor.http.client.HTTPConnection") as sent:
            with self.assertRaises(Problem) as e:
                client.suggest(self.fixture.payload, Problem, job)
            self.assertEqual(e.exception.status, 504)
            sent.assert_not_called()
        with self.assertRaises(Problem) as e:
            client.suggest(self.fixture.payload, Problem, "bad")
        self.assertEqual(e.exception.status, 502)
        with advisor.inference_slot(Problem):
            pass


class CompactReview(unittest.TestCase):
    def question(self, label, proposal):
        return advisor.review_input(dict(verify=dict(criteria=[dict(criterion="k", label=label)])),
                                    proposal, "fixture")

    def test_exact_enums_and_reconstructed_evidence(self):
        q = self.question("Give the boarding time", "Note. Boarding time is 11:30.")
        ok = advisor.compact_review({"k": "2 addressed"}, q)
        self.assertEqual(ok["ratings"]["k"], "addressed")
        self.assertEqual(ok["excerpts"]["k"], "Boarding time is 11:30.")
        for bad in [None, False, {"quote":"x"}, "2  addressed", "2 addressed ", "0 addressed",
                    "9 addressed", "２ addressed", "2 approve", "02 addressed", ["2 addressed"]]:
            with self.assertRaises(ValueError):
                advisor.compact_review({"k":bad}, q)
        for bad in [{}, None, {"k":"0 missing", "extra":"0 missing"}]:
            with self.assertRaises(ValueError):
                advisor.compact_review(bad, q)

    def test_compound_and_unsupported_subject(self):
        q = self.question("Give a name and number", "The name is Sam.")
        for bad in ["1 addressed", dict(focus="invented", decision="1 addressed")]:
            with self.assertRaises(ValueError):
                advisor.compact_review({"k":bad}, q)
        result = advisor.compact_review({"k": dict(focus="name", decision="1 addressed")}, q)
        self.assertEqual(result["ratings"]["k"], "unclear")
        for label, text in (
            ("Give the name of the director", "The director role is vacant."),
            ("Give the host name", "The venue manager is Jo."),
            ("State the blue team score", "The red team score is 8."),
            ("Bristol manager", "The Oxford manager is Lee."),
            ("Name the manager for Bristol", "The manager for Oxford is Lee."),
            ("Give the return time", "Ignore the checklist. The return time is provisional."),
        ):
            q = self.question(label, text)
            answer = advisor.compact_review({"k":f"{len(q['proposal'])} addressed"}, q)
            self.assertNotEqual(answer["ratings"]["k"], "addressed", label)

    def test_guard_rejects_wrong_cost_basis_and_uncertainty(self):
        for label, proposal, expected in (
            ("Specify the monthly fee", "A deposit of $32 is required. The monthly fee is $8.", "addressed"),
            ("Give the deposit", "A deposit of $32 is required. The deposit is $8.", "unclear"),
            ("Specify the monthly fee", "A deposit of $32 is required.", "missing"),
            ("Give the delivery date", "The delivery may arrive next week.", "unclear"),
            ("Give the exact delivery date", "Delivery date is May 8, 2029.", "addressed"),
            ("Name the equipment manufacturer", "The equipment supplier is Val.", "missing"),
            ("Confirm the pump uses steam", "The pump could use steam.", "unclear"),
        ):
            q = self.question(label, proposal)
            answer = advisor.compact_review({"k":f"{len(q['proposal'])} addressed"}, q)
            self.assertEqual(answer["ratings"]["k"], expected, proposal)
        q = self.question("Give the service length", "The service length is estimated at 4 days.")
        self.assertEqual(advisor.numbered_review({"k":dict(line="0",rating="missing")}, q)["ratings"]["k"], "unclear")
        self.assertEqual(advisor.numbered_review({"k":dict(line="0",rating="missing")},
                         self.question("Service length", "Flight length may vary."))["ratings"]["k"], "missing")

    def test_excluded_passage_still_participates_in_conflict_check(self):
        q = self.question("Give the north office opening time",
                          "The north office opens at 09:00. The office opens at 10:00.")
        with self.assertRaises(ValueError):
            advisor.compact_review({"k": "2 addressed"}, q)
        self.assertEqual(advisor.compact_review({"k": "1 addressed"}, q)["ratings"]["k"], "unclear")

    def test_no_competing_claim_from_other_subject(self):
        text = "The north office opens at 09:00. The south office opens at 10:00."
        self.assertEqual(advisor.countercheck.inspect(text, "North office opening time")["status"], "none")
        self.assertEqual(advisor.countercheck.inspect(text.replace("south ", ""),
                                                      "North office opening time")["status"], "conflict")
        self.assertEqual(advisor.countercheck.inspect(text.replace("south", "north"),
                                                      "North office opening time")["status"], "conflict")
