"""Permissionless counterchecks over real native snapshots and a controlled reviewer."""
import json
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import advisor
import countercheck
from server import Center, HERE, Problem


class ReviewTests(unittest.TestCase):
    def session(self, engine):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        c = Center(temp.name, engine, reviewer=advisor.Advisor("fake", 1))
        spec, pack = [json.loads((HERE.parent / f"examples/{name}.json").read_bytes())
                      for name in ("task", "skill")]
        c.dispatch(dict(op="new", spec=dict(spec, acceptance=["Mugs per carton", "Price"]), skills=[pack]))
        c.run("evidence", "brief", "decision", "Private", "NEVER_SHARE")
        t = c.state()["tasks"][0]
        base = dict(op="review", id="brief", revision=1, balance=t["available"], funding=t["funding"],
                    proposal="☕ 12 mugs per carton. Invoice: 15 mugs per carton.")
        s = c.dispatch(dict(base, action="start"))
        return c, dict(base, session=s["session"])

    def test_retry_is_selective_one_shot_and_never_mutates_history(self):
        for engine in ("rust", "blood"):
            c, d = self.session(engine)
            before = c.fingerprint()
            def preview(*keys, mode="critique"):
                return c.dispatch(dict(d, action="preview", mode=mode, ids=list(keys)))
            def run(ticket, **kw):
                return c.reviews.run(dict(d, **ticket, **kw))
            for ids in ([], ["task.1", "task.1"], ["other"]):
                with self.assertRaises(Problem):
                    preview(*ids)
            ticket = preview("task.1")
            self.assertNotIn("NEVER_SHARE", json.dumps(ticket))
            with patch.object(c.reviewer, "suggest", return_value=dict(ratings={"task.1":"addressed"})) as model:
                with self.assertRaises(Problem):
                    run(ticket, confirm=1)
                with self.assertRaises(Problem):
                    run(dict(ticket, context={}), confirm=True)
                model.assert_not_called()
                run(ticket, confirm=True)
                with self.assertRaises(Problem):
                    run(ticket, confirm=True)
                with self.assertRaises(Problem):
                    preview("task.1")
                ticket = preview("task.2")
                model.side_effect = Problem("disconnected", 502)
                with self.assertRaises(Problem):
                    run(ticket, confirm=True)
                state = c.dispatch(dict(d, action="status"))
                self.assertEqual(state["ratings"], {"task.1":"addressed"})
                self.assertEqual(state["attempts"][-1]["status"], "failed")
                retry = preview("task.2")
                self.assertNotEqual(ticket["attempt"], retry["attempt"])
                self.assertEqual(retry["context"]["criteria"], {"task.2":"Price"})
                model.side_effect = None
                model.return_value = dict(ratings={"task.2":"missing"})
                state = run(retry, confirm=True)
                self.assertEqual(len(state["ratings"]), 2)
                self.assertEqual([a["status"] for a in state["attempts"]], ["complete","failed","complete"])
                challenge = preview("task.1", mode="challenge")
                self.assertNotIn("addressed", json.dumps(challenge))
                model.return_value = dict(findings={"task.1":{"status":"none"}})
                self.assertEqual(run(challenge, confirm=True)["findings"][-1]["status"], "none")
            self.assertEqual(before, c.fingerprint())

    def test_local_counterevidence_and_append_only_decisions(self):
        for engine in ("blood", "rust"):
            c, d = self.session(engine)
            c.reviewer = None
            s = c.dispatch(dict(d, action="start"))
            d.update(session=s["session"], criterion="task.1")
            before = c.fingerprint()
            row = c.dispatch(dict(d, action="scan"))["findings"][0]
            self.assertEqual(row["status"], "conflict")
            self.assertIn("15 mugs", row["contrary"]["text"])
            for invalid in ([[True,2],[3,4]], [[1,4],[2,8]], [[0,2],[15,200]], [[2,2],[3,8]]):
                with self.assertRaises(Problem):
                    c.dispatch(dict(d, action="manual", ranges=invalid))
            state = c.dispatch(dict(d, action="manual", ranges=[[2,4],[32,34]]))
            self.assertEqual(state["findings"][1]["support"]["text"], "12")
            for verdict in ("refuted", "undecided"):
                state = c.dispatch(dict(d, action="decide", verdict=verdict, reason="Test", finding=1))
            self.assertEqual(len(state["decisions"]), 2)
            self.assertEqual(len(state["findings"]), 2)
            with self.assertRaises(Problem):
                c.dispatch(dict(d, action="export", proposal="Changed"))
            c.dispatch(dict(d, action="close"))
            with self.assertRaises(Problem):
                c.dispatch(dict(d, action="status"))
            self.assertEqual(before, c.fingerprint())

    def test_cancel_and_concurrent_change_reject_late_answer(self):
        for engine in ("blood", "rust"):
            for cancel in (False, True):
                c, d = self.session(engine)
                preview = c.dispatch(dict(d, action="preview", mode="critique", ids=["task.1"]))
                request = dict(d, **preview, confirm=True)
                def interrupt(*args):
                    with c.serial:
                        if cancel:
                            c.dispatch(dict(request, action="cancel"))
                        else:
                            other = Center(c.store, "blood" if engine == "rust" else "rust")
                            other.run("evidence", "brief", "decision", "Updated", "New")
                    return dict(ratings={"task.1":"addressed"})
                with patch.object(c.reviewer, "suggest", side_effect=interrupt):
                    with self.assertRaises(Problem):
                        c.reviews.run(request)
                session = c.reviews.sessions[d["session"]]
                self.assertFalse(session["ratings"])
                self.assertEqual(session["attempts"][0]["status"], "cancelled" if cancel else "stale")

    def test_cancel_before_model_registration(self):
        for engine in ("blood", "rust"):
            c, d = self.session(engine)
            preview = c.dispatch(dict(d, action="preview", mode="challenge", ids=["task.1"]))
            request = dict(d, **preview, confirm=True)
            send = c.reviewer.suggest
            def cancel_first(*args):
                c.dispatch(dict(request, action="cancel"))
                return send(*args)
            with patch.object(c.reviewer, "suggest", side_effect=cancel_first), \
                    patch("advisor.http.client.HTTPConnection") as connection:
                with self.assertRaises(Problem):
                    c.reviews.run(request)
                connection.assert_not_called()
            self.assertEqual(c.dispatch(dict(d, action="status"))["attempts"][0]["status"], "cancelled")

    def test_collector_uses_identical_first_input_and_one_criterion_probe(self):
        from io import StringIO
        import review_holdout as trial
        def answer(payload, problem, handle):
            if payload["mode"] == "challenge":
                self.assertEqual(list(payload["criteria"]), ["task.2"])
                return {"findings":{"task.2":{"status":"none"}}}
            return {"ratings":dict.fromkeys(payload["criteria"], "unclear")}
        with patch.object(advisor.Advisor, "suggest", side_effect=answer):
            for engine in ("blood", "rust"):
                with patch("sys.stdout", new_callable=StringIO) as output:
                    trial.collect(engine, "fixture", 1, 0, 6)
                    rows = [json.loads(line) for line in output.getvalue().splitlines()]
                    self.assertEqual(trial.score(rows)["unclear"], 18)
                    self.assertFalse(trial.score(rows)["passed"])
                    trial.probe(engine, "fixture", 1)
                    self.assertEqual(json.loads(output.getvalue().splitlines()[-1])["engine"], engine)

    def test_review_capacity_and_replaced_preview(self):
        c, data = self.session("blood")
        ticket = c.dispatch(dict(data, action="preview", mode="critique", ids=["task.2"]))
        c.dispatch(dict(data, action="scan", criterion="task.1"))
        with self.assertRaises(Problem):
            c.reviews.run(dict(data, **ticket, confirm=True))
        session = c.reviews.sessions[data["session"]]
        session["attempts"] = [{"status":"failed"}] * 126
        with self.assertRaises(Problem):
            c.dispatch(dict(data, action="preview", mode="challenge", ids=["task.2"]))
        c.dispatch(dict(data, action="scan", criterion="task.1"))
        with self.assertRaises(Problem):
            c.dispatch(dict(data, action="scan", criterion="task.1"))
        self.assertEqual(len(c.dispatch(dict(data, action="export"))["findings"]), 2)

    def test_clock_and_grouping(self):
        for text, label, conflict in (
            ("Each bag holds 4 apples. 24 apples altogether.", "How many apples per bag?", False),
            ("Price is $2.40. Price is $2.45.", "Price", True),
            ("Departure at 09:05. Departure at 9:05.", "Departure time", False),
            ("Departure at 09:05. Arrival at 10:45.", "Departure time", False),
            ("Departure at 09:05. Departure at 10:45.", "Departure time", True),
            ("Departure at 09:05. Revised departure at 10:45.", "Departure time", False),
        ):
            self.assertEqual(countercheck.inspect(text, label)["status"] == "conflict", conflict, text)

    def test_exact_counterquotes_and_units(self):
        text = "Cartons contain 15 mugs. The manifest says 12 mugs."
        context = dict(proposal=text, mode="challenge", criteria={"task.1":"Mugs per carton"})
        schema = advisor.schema(context)["properties"]["task.1"]["properties"]["support"]
        self.assertEqual(schema["enum"], ["", "Cartons contain 15 mugs.", "The manifest says 12 mugs."])
        duplicate = dict(context, proposal="One. One. Two.")
        self.assertNotIn("enum", advisor.schema(duplicate)["properties"]["task.1"]["properties"]["support"])
        def resolve(a,b):
            return advisor.resolve({"task.1":dict(support=a, contrary=b)}, context)["findings"]["task.1"]
        self.assertEqual(resolve("15 mugs","12 mugs")["status"], "conflict")
        for bad in [("12 mugs","11 mugs"), ("12 mugs","12 mugs"), ("","mugs"), ("12 mugs","")]:
            with self.assertRaises(ValueError):
                resolve(*bad)
        for text in ["12 mugs per carton. 15 cartons total.", "12 mugs. Now 15 mugs.", "15 mugs. 15 mugs."]:
            self.assertEqual(countercheck.inspect(text,"Mugs per carton")["status"], "none")
