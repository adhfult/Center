"""Exercise the actual loopback protocol and both CLIs in disposable stores."""
import http.client
import json
from pathlib import Path
import tempfile
import threading
import unittest
from unittest.mock import patch

from server import Center, Dashboard, FILES, HERE, MAX_BODY, ROUTES, U64


EXAMPLES = HERE.parent / "examples"


class API(unittest.TestCase):
    def setUp(self):
        work = tempfile.TemporaryDirectory()
        self.addCleanup(work.cleanup)
        self.root = Path(work.name)
        self.store = self.root / "tasks"
        self.server = Dashboard(Center(self.store), 0)
        self.addCleanup(self.server.server_close)
        self.thread = threading.Thread(target=self.server.serve_forever, args=(0.02,), daemon=True)
        self.thread.start()
        self.addCleanup(self.thread.join, 2)
        self.addCleanup(self.server.shutdown)
        self.spec = json.loads((EXAMPLES / "task.json").read_bytes())
        self.pack = json.loads((EXAMPLES / "skill.json").read_bytes())

    def send(self, data, status=200, headers=None, path="/api", method="POST"):
        h = {"Origin": self.server.origin, "Content-Type": "application/json", "X-Center": "1",
             "X-Center-Instance": self.server.instance}
        h.update(headers or {})
        body = data if isinstance(data, str) else json.dumps(data)
        conn = http.client.HTTPConnection(*self.server.server_address, timeout=10)
        try:
            conn.request(method, path, body, h)
            response = conn.getresponse()
            result = response.read()
            self.assertEqual(response.status, status, result[:300])
            self.assertIsNone(response.getheader("Access-Control-Allow-Origin"))
            self.assertIn("frame-ancestors 'none'", response.getheader("Content-Security-Policy"))
            self.assertEqual(response.getheader("Cache-Control"), "no-store")
            if method == "GET" and status == 200:
                return result, response.getheader("Content-Type")
            value = json.loads(result)
            if status != 200:
                self.assertTrue(value["error"])
            return value
        finally:
            conn.close()

    def state(self):
        return self.send(dict(op="state"))

    def create(self):
        self.send(dict(op="new", spec=self.spec, skills=[self.pack]))

    def event(self, verb, *args, status=200, **overrides):
        t = self.state()["tasks"][0]
        rev = len(t["history"])
        event = dict(op="event", id=t["spec"]["id"], verb=verb, revision=rev,
                     balance=t["available"], key=f"test-{rev}", args=list(args))
        event.update(overrides)
        return self.send(event, status)

    def test_loopback_only(self):
        self.assertEqual(self.server.server_address[0], "127.0.0.1")
        for headers in [{"Host": "other.test"}, {"Origin": "null"},
                        {"Origin": "https://example.com"}, {"X-Center": "0"}]:
            self.send(dict(op="new", spec=self.spec, skills=[self.pack]), 403, headers)
        self.assertEqual(self.state()["tasks"], [])
        self.send({}, 415, {"Content-Type": "text/plain"})
        self.send('{"op":"state","op":"state"}', 400)
        self.send("{", 400)
        self.send("", 413, {"Content-Length": str(MAX_BODY + 1)})
        self.send({"op": "restore", "id": "brief"}, 400)
        self.send({"op": "state"}, 404, path="/other")

    def test_previous_launch_cannot_write(self):
        with Dashboard(Center(self.root / "other"), 0) as previous:
            old = previous.instance
        body, _ = self.send("", method="GET", path="/")
        self.assertIn(self.server.instance.encode(), body)
        self.assertNotIn(old.encode(), body)
        self.send(dict(op="new", spec=self.spec, skills=[self.pack]), 409,
                  {"X-Center-Instance": old})
        self.assertEqual(self.state()["tasks"], [])

    def test_static_allowlist(self):
        folder = self.root / "public"
        folder.mkdir()
        (folder / "a.woff2").write_bytes(b"font")
        (folder / "b.js").symlink_to(EXAMPLES / "task.json")
        with patch("server.HERE", self.root):
            self.assertEqual(self.send("", method="GET", path="/a.woff2"), (b"font", "font/woff2"))
            for path in ["/../server.py", "/b.js", "/data.json", "/%2e%2e/file.js", "/api"]:
                self.send("", 404, method="GET", path=path)

    def test_configuration_and_exact_amounts(self):
        self.pack["cost_estimate_cents"] = "0"
        self.spec["budget_cents"] = str(U64)
        self.create()
        routes = {**ROUTES, "local": "updated-local"}
        for backend in ("rust", "blood"):
            self.server.center = Center(self.store, backend)
            self.send(dict(op="routes", routes=routes, expected=self.state()["routes"]))
            self.send(dict(op="savePack", pack=self.pack, expected=next(iter(self.state()["packs"]), None)))
            self.send(dict(op="savePack", pack={**self.pack, "name": "../escape"}), 400)
            self.send(dict(op="savePack", pack={**self.pack, "tools": []}), 409)
            self.send(dict(op="routes", routes=dict(routes, local="")), 409)
            state = self.state()
            self.assertEqual(state["backend"], backend)
            self.assertEqual(state["routes"], routes)
            self.assertEqual(state["packs"], [self.pack])
            self.assertEqual(state["tasks"][0]["spec"], self.spec)
            self.assertEqual(state["tasks"][0]["available"], str(U64))
        self.assertEqual((self.store / ".dashboard").stat().st_mode & 0o777, 0o700)
        self.assertEqual((self.store / ".dashboard/routes.json").stat().st_mode & 0o777, 0o600)
        self.send(dict(op="new", spec=dict(self.spec, id="n", budget_cents=str(U64 + 1)),
                       skills=[self.pack]), 400)

    def test_stale_edit_and_restore(self):
        import shutil
        original = self.state()
        self.send(dict(op="savePack", pack=self.pack, expected=None))
        old = self.state()["packs"][0]
        update = dict(old, purpose="First edit")
        self.send(dict(op="savePack", pack=update, expected=old))
        for expected in [None, old]:
            self.send(dict(op="savePack", pack=dict(old, purpose="Lost update"), expected=expected), 409)
        self.send(dict(op="savePack", pack=dict(old, name="copy"), expected=None))
        routes = dict(ROUTES, coding="Chosen model")
        self.send(dict(op="routes", routes=routes, expected=original["routes"]))
        self.send(dict(op="routes", routes=ROUTES, expected=original["routes"]), 409)
        self.create()
        self.server.center.run("envelope", "group", "90", "brief")
        saved = self.state()
        self.assertEqual(saved["routes"], routes)
        self.assertIn(update, saved["packs"])
        # A full workspace copy includes templates, routes and the shared budget.
        with self.server.center.serial:
            shutil.copytree(self.store, self.root / "copy")
            self.server.center = Center(self.root / "copy", "rust")
        restored = self.state()
        for field in ("packs", "routes", "tasks"):
            self.assertEqual(restored[field], saved[field])

    def test_summary_privacy_and_detail(self):
        self.create()
        self.event("proof", "source", "notes", "Interview", "studio", "private", "PRIVATE_SENTINEL")
        self.event("evidence", "quote", "private", "LEGACY_SENTINEL")
        for backend in ("blood", "rust"):
            cli = self.server.center = Center(self.store, backend)
            with patch.object(cli, "run", wraps=cli.run) as launch:
                view = self.state()
                self.assertEqual(view, self.state())
                self.assertEqual(launch.call_count, 1)
            self.assertEqual(view["version"], 1)
            self.assertNotIn("SENTINEL", json.dumps(view))
            detail = self.send(dict(op="detail", id="brief", revision=2, balance="100"))
            self.assertEqual(detail["history"][0]["action"]["args"][-1], "PRIVATE_SENTINEL")
            self.send(dict(op="detail", id="brief", revision=1, balance="100"), 409)

    def test_sibling_changes_packet_balance(self):
        self.create()
        self.send(dict(op="new", spec=dict(self.spec, id="other"), skills=[self.pack]))
        cli = Center(self.store,"rust")
        cli.run("envelope", "group", "100", "brief", "other")
        preview = dict(op="packet", id="brief", profile="shareable", revision=0, balance="100")
        self.send(preview)
        cli.run("request", "other", "briefing", "coding", "draft", "write", "notes", "70", accept=(2,))
        cli.run("approve", "other", "1", "Only this request")
        self.send(preview,409)
        updated = self.send(dict(preview, balance="30"))
        self.assertIn("free 30", updated["files"]["SPEC.md"])

    def test_decisions(self):
        self.create()
        target = f"$(touch {self.root}/unexpected)"
        args = ["briefing", "coding", "draft", "write", target, "70"]
        preview = self.send(dict(op="preview", id="brief", args=args))
        self.assertEqual(preview["current"]["rule"], "review_required")
        self.assertEqual(self.state()["tasks"][0]["history"], [])
        self.assertEqual(self.event("request", *args)["code"], 2)
        self.assertEqual(self.state()["inbox"]["rows"][0]["ceiling_cents"], "70")
        self.assertTrue(self.send(dict(op="explain", id="brief", event=1))["pending"])
        self.event("approve", "1", "yes", revision=0, status=409)
        self.event("approve", "1", "yes", balance="90", status=409)
        receipt = self.event("approve", "1", "yes")
        self.server.center = Center(self.store, "rust")
        retry = dict(key="test-1", revision=1, balance="100")
        self.assertEqual(receipt, self.event("approve", "1", "yes", **retry))
        self.event("approve", "1", "different", **retry, status=409)
        self.assertEqual(self.state()["tasks"][0]["held"], "70")
        self.assertEqual(self.event("request", *args)["code"], 3)
        self.event("settle", "1", "71", status=409)
        self.event("settle", "1", "42")
        self.assertEqual(self.state()["tasks"][0]["available"], "58")
        self.assertFalse((self.root / "unexpected").exists())
        for verb in ["shell", "backup", "handoff", "--op"]:
            self.event(verb, "h", status=400)

    def test_legacy_and_corrupt(self):
        path = self.store / "brief.json"
        path.write_bytes((EXAMPLES / "sample/state/brief.json").read_bytes())
        (self.store / "broken.json").write_text("{}")
        before = path.read_bytes()
        state = self.state()
        self.assertEqual(state["inbox"]["errors"], ["broken"])
        self.assertEqual(state["tasks"][0]["version"], 1)
        self.event("evidence", "file", "some", "text", status=409)
        self.assertEqual(path.read_bytes(), before)

    def test_required_test_cannot_be_changed_by_a_browser_request(self):
        self.spec = json.loads((EXAMPLES / "required-tests.json").read_text())
        self.create()
        self.event("proof", "artifact", "draft", "r1", "First", "brief.md", "PRIVATE_DRAFT")
        for backend in ("rust", "blood"):
            self.server.center = Center(self.store, backend)
            view = self.state()["tasks"][0]
            self.assertEqual(view["spec"]["required_tests"], self.spec["required_tests"])
            self.assertNotIn("PRIVATE_DRAFT", json.dumps(view))
            self.event("proof", "check", "skill.1.1", "1", "max_words", "50", status=409)
            self.assertEqual(self.state()["tasks"][0], view)
        self.event("proof", "check", "skill.1.1", "1", "max_words", "49")
        for backend in ("rust", "blood"):
            self.server.center = Center(self.store, backend)
            rule = self.state()["tasks"][0]["verify"]["criteria"][1]
            self.assertEqual(rule["status"], "checked")
            self.assertEqual(rule["required_test"], self.spec["required_tests"]["tests"][1])
            for profile in ["private", "shareable"]:
                files = self.send(dict(op="packet", id="brief", profile=profile,
                                       revision=2, balance="0"))["files"]
                self.assertIn("Required test quote", files["ACCEPTANCE.md"])
                self.assertEqual("quiet launch" in "".join(files.values()), profile == "private")

    def test_refresh_and_packet(self):
        self.create()
        self.state()
        # A CLI writer in another process can alter an envelope's free balance.
        cli = Center(self.store, "rust")
        cli.run("envelope", "projects", "25", "brief")
        self.assertEqual(self.state()["tasks"][0]["available"], "25")
        self.event("proof", "source", "interview", "Notes", "offline", "private", "TEST_PRIVATE")
        self.event("proof", "quote", "1", "TEST_PRIVATE", "line 1")
        self.event("proof", "check", "task.1", "2", "quote", "unique")
        self.assertEqual(self.state()["tasks"][0]["verify"]["criteria"][0]["status"], "checked")
        self.send(dict(op="packet", id="brief", profile="private", revision=2, balance="25"), 409)
        for profile in ["private", "shareable"]:
            packet = self.send(dict(op="packet", id="brief", profile=profile, since=1, revision=3, balance="25"))["files"]
            self.assertEqual(set(packet), set(FILES))
            self.assertEqual("TEST_PRIVATE" in "".join(packet.values()), profile == "private")
        self.send(dict(op="packet", id="brief", profile="../../etc"), 400)


if __name__ == "__main__":
    unittest.main()
