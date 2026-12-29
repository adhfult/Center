"""Synthetic, offline tests of policy summaries and the loopback suggestion protocol."""
from concurrent.futures import ThreadPoolExecutor
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import socket
import threading
import unittest
from unittest.mock import patch

from server import HERE, Problem
import advisor


class AdvisorTest(unittest.TestCase):
    def setUp(self):
        spec = json.loads((HERE.parent / "examples/required-tests.json").read_bytes())
        spec["constraints"] = ["Keep local. PRIVATE_CONSTRAINT", "Publish after review"]
        spec["goal"] = "PRIVATE_GOAL"
        spec["allowed_tools"] = {"notes": ["read", "send"], "unused": ["publish"]}
        spec["approval_gates"] = ["read"]
        spec["required_tests"]["tests"][1]["expected"] = "11"
        self.view = dict(
            spec=spec, spent="0", held="0", available="0",
            skills=[dict(name="test", tools=["notes"], permissions=["read", "publish"])],
            verify=dict(objections=[], approvals="0", criteria=[
                dict(criterion="task.1", status="missing", label="PRIVATE_LABEL"),
                dict(criterion="skill.1.1", status="missing", label="under 50 words")]))
        self.payload = advisor.context(self.view, ["test"])

    def test_explicit_fields_and_effective_grants(self):
        encoded = json.dumps(self.payload)
        for literal in ["private", "quiet launch", "under 50 words", "Publish after review"]:
            self.assertNotIn(literal.lower(), encoded.lower())
        self.assertEqual(self.payload["requirements"][1]["max_words"], "11")
        self.assertIn("conflict", self.payload["options"])
        policy = self.payload["policy"]
        self.assertEqual(policy["grants"], [dict(tool="notes", actions=["read"], skill="test")])
        self.assertEqual(policy["one_time_approval"], ["delete", "publish", "read", "send", "spend"])
        self.assertEqual(policy["missing_external_grants"], ["publish", "send"])
        for key, text in [("constraint.2", "Publish after review"), ("expected.task.1", "quiet launch"),
                          ("label.task.1", "PRIVATE_LABEL"), ("goal", "PRIVATE_GOAL")]:
            self.assertEqual(advisor.context(self.view, ["test"], [key])["shared_text"], {key: text})
        for invalid in [None, {}, ["goal", "goal"], ["expected.skill.1.1"], ["history"], [[]]]:
            with self.assertRaises(ValueError):
                advisor.context(self.view, ["test"], invalid)

    def test_send_cannot_authorize_publication(self):
        self.view["spec"]["constraints"] = ["Publish after review"]
        self.view["skills"][0]["permissions"] = ["send"]
        payload = advisor.context(self.view, ["test"])
        self.assertEqual(payload["policy"]["missing_external_grants"], ["publish"])
        self.assertIn("conflict", payload["options"])
        result = advisor.resolve(dict(ranked=["review"], skill=""), payload)
        self.assertIn("missed a possible conflict", result["warnings"][0])
        self.assertNotIn("external", payload["options"])

    def test_mixed_prohibitions(self):
        spec = self.view["spec"]
        for text in ["Do not send email. Publish the briefing after approval.",
                     "Never share this, but publish the final draft.",
                     "Do not publish. Publish after review."]:
            spec["constraints"] = [text]
            for shared in [[], ["constraint.1"]]:
                self.assertIn("conflict", advisor.context(self.view, ["test"], shared)["options"])
        spec["constraints"] = ["Do not send email."]
        self.assertNotIn("conflict", advisor.context(self.view, ["test"])["options"])
        spec["goal"] = "Publish the final draft"
        self.assertIn("conflict", advisor.context(self.view, ["test"])["options"])
        spec["allowed_tools"]["notes"].append("publish")
        self.assertIn("external", advisor.context(self.view, ["test"])["options"])

    def test_action_words_and_nouns(self):
        spec = self.view["spec"]
        spec["constraints"] = []
        spec["allowed_tools"] = {}
        for goal in ("Draw a local poster", "Sharpen a local image", "Postpone review",
                     "Draft an email", "Edit the post", "Never send email.", "Do not e-mail it.",
                     "Do not send or publish this report.", "Never send emails.",
                     "Draft a social media post locally", "Write a local email draft"):
            spec["goal"] = goal
            self.assertNotIn("conflict", advisor.context(self.view, [])["options"], goal)
        for goal in ("Email this report to a client", "E-mail the file", "Sharing files",
                     "Please e‑mail this report", "Draft a report and email it",
                     "Post an update", "Don’t email it, but publish it", "Send this message"):
            spec["goal"] = goal
            payload = advisor.context(self.view, [])
            self.assertIn("conflict", payload["options"], goal)
            self.assertEqual(payload["policy"]["grants"], [])
            self.assertFalse(payload["shared_text"])
        spec["goal"] = "Email the report"
        spec["allowed_tools"] = {"notes": ["publish"]}
        self.assertIn("conflict", advisor.context(self.view, [])["options"])
        spec["allowed_tools"] = {"notes": ["send"]}
        self.view["skills"][0]["permissions"] = ["send"]
        self.assertIn("external", advisor.context(self.view, [])["options"])

    def test_disallow_free_text_actions(self):
        reply = dict(ranked=["task.1", "skill.1.1", "Publish after review", "task.1"], skill="rogue")
        result = advisor.resolve(reply, self.payload)
        self.assertEqual(result["skill"], "")
        self.assertEqual(len(result["warnings"]), 4)
        self.assertEqual(result["ranked"], ["task.1", "skill.1.1"])
        self.assertIn("11 words", result["steps"][1])
        self.assertNotIn("Publish after review", json.dumps(result))
        for malformed in [dict(reply, tool_calls=["send"]), dict(reply, ranked=["Submit draft"]),
                          dict(reply, ranked=[]), dict(reply, ranked=[None])]:
            with self.assertRaises(ValueError):
                advisor.resolve(malformed, self.payload)

    def model(self, status=200, wait=False, reply=None):
        ready, release = threading.Event(), threading.Event()
        class Fixture(BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass

            def do_POST(self):
                self.rfile.read(int(self.headers["Content-Length"]))
                self.send_response(status)
                self.send_header("Content-Type", "text/event-stream")
                self.end_headers()
                if status != 200:
                    return
                if wait:
                    ready.set()
                    release.wait(5)
                    return
                content = reply or '{"ranked":["local","task.1"],"skill":"test"}'
                for part in [content[:4], content[4:]]:
                    chunk = json.dumps(dict(choices=[dict(delta=dict(content=part))]))
                    self.wfile.write(f"data: {chunk}\n\n".encode())
                self.wfile.write(b"data: [DONE]\n\n")

        model = ThreadingHTTPServer(("127.0.0.1", 0), Fixture)
        thread = threading.Thread(target=model.serve_forever, args=(0.02,), daemon=True)
        thread.start()
        self.addCleanup(model.server_close)
        self.addCleanup(thread.join, 2)
        self.addCleanup(model.shutdown)
        self.addCleanup(release.set)
        return advisor.Advisor("fixture", model.server_port), ready

    def test_stream_timing(self):
        model, _ = self.model()
        answer = model.suggest(self.payload, Problem, "session")
        self.assertEqual(answer["ranked"], ["local", "task.1"])
        self.assertLessEqual(answer["timing"]["first_ms"], answer["timing"]["elapsed_ms"])
        self.assertEqual(model.status("session"), {"stage": "idle"})

    def test_distinct_failures(self):
        with socket.socket() as unused:
            unused.bind(("127.0.0.1", 0))
            with self.assertRaisesRegex(Problem, "Cannot connect"):
                advisor.Advisor("fixture", unused.getsockname()[1]).suggest(self.payload, Problem, "session")
        for opts, pattern in [({"status": 503}, "loading"), ({"status": 301}, "declined"),
                              ({"reply": '{"ranked":["local"],"skill":"","skill":"test"}'}, "invalid")]:
            with self.assertRaisesRegex(Problem, pattern):
                self.model(**opts)[0].suggest(self.payload, Problem, "session")
        with patch.object(advisor, "DEADLINE", 0.2):
            model, _ = self.model(wait=True)
            with self.assertRaisesRegex(Problem, "timed out"):
                model.suggest(self.payload, Problem, "session")

    def test_cancel_only_matching_job(self):
        model, ready = self.model(wait=True)
        with ThreadPoolExecutor(1) as pool:
            future = pool.submit(model.suggest, self.payload, Problem, "session")
            self.assertTrue(ready.wait(3))
            self.assertEqual(model.status("other", True)["stage"], "idle")
            self.assertEqual(model.status("session")["stage"], "waiting")
            with self.assertRaisesRegex(Problem, "already running"):
                model.suggest(self.payload, Problem, "other")
            self.assertEqual(model.status("session", True)["stage"], "cancelled")
            with self.assertRaisesRegex(Problem, "cancelled"):
                future.result(timeout=2)
