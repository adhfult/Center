"""Transient review sessions. Call prepare/finish under Center.serial, never hold it during inference."""
from collections import OrderedDict
from copy import deepcopy
from hashlib import sha256
import json
import secrets
import time

import advisor
import countercheck

LIMIT = 32
TTL = 1800


def encode(data):
    return json.dumps(data, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode()


class Reviews:
    def __init__(self, center, problem):
        self.center = center
        self.problem = problem
        self.sessions = OrderedDict()

    def require(self, condition, message="The review changed. Open a new preview."):
        if not condition:
            raise self.problem(message, 409)

    def inputs(self, data):
        c = self.center
        state = c.state()
        self.require(not state["inbox"]["incomplete"] and not state["planning"].get("error"),
                     "Check the workspace before reviewing a proposal.")
        self.require("funding" in data)
        task = c.snapshot(data.get("id"), data, state)
        try:
            payload = advisor.review_input(task, data.get("proposal"), c.reviewer.model if c.reviewer else None)
        except ValueError:
            raise self.problem("Use a proposal up to 4 KiB with 1 to 24 requirements.") from None
        pin = dict(task=task["spec"]["id"], revision=len(task["history"]), balance=task["available"],
                   funding=task["funding"], version=countercheck.VERSION, reviewer=payload["reviewer"],
                   proposal=sha256(data["proposal"].encode()).hexdigest(), criteria=payload["criteria"])
        return pin, payload

    def lookup(self, data):
        token = data.get("session")
        self.require(isinstance(token, str) and token in self.sessions,
                     "This review expired. Start a new review.")
        s = self.sessions[token]
        self.require(time.monotonic() - s["time"] <= TTL, "This review expired. Start a new review.")
        s["time"] = time.monotonic()
        self.sessions.move_to_end(token)
        return s

    def view(self, s):
        return deepcopy({k: s[k] for k in ("session", "pin", "ratings", "excerpts", "support", "attempts", "findings", "decisions")})

    def dispatch(self, data):
        action = data.get("action")
        if action == "start":
            pin, _ = self.inputs(data)
            token = secrets.token_hex(16)
            now = time.monotonic()
            for key, item in list(self.sessions.items()):
                if now - item["time"] > TTL:
                    del self.sessions[key]
            if len(self.sessions) >= LIMIT:
                idle = next((k for k, v in self.sessions.items() if not v.get("running")), None)
                self.require(idle is not None, "Close an existing review and retry.")
                del self.sessions[idle]
            s = dict(session=token, time=now, pin=pin, ratings={}, excerpts={}, support={}, attempts=[],
                     findings=[], decisions=[], pending=None, running=None)
            self.sessions[token] = s
            return self.view(s)
        s = self.lookup(data)
        if action in ("close", "cancel"):
            if s["running"]:
                self.require(action == "close" or data.get("attempt") == s["running"]["id"])
                s.pop("handle").stop("cancelled")
                s["running"]["status"] = "cancelled"
                s["running"] = None
            s["pending"] = None
            if action == "close":
                del self.sessions[s["session"]]
                return {}
            return self.view(s)

        pin, source = self.inputs(data)
        self.require(pin == s["pin"], "Proposal or task changed. Start a new review.")
        self.require(not s["running"], "A check is running. Wait for it or cancel.")
        if action in ("status", "export"):
            return self.view(s)
        s["pending"] = None
        needed = 2 if action == "preview" and data.get("mode") == "challenge" else 1
        self.require(len(s["attempts"]) + len(s["findings"]) + len(s["decisions"]) + needed <= 128,
                     "Review history is full. Save a private copy and start again.")
        key = data.get("criterion")
        criteria = pin["criteria"]
        text = data["proposal"]
        if action == "preview":
            mode = data.get("mode")
            ids = data.get("ids")
            self.require(self.center.reviewer is not None, "No local model configured.")
            self.require(isinstance(ids, list) and 1 <= len(ids) <= 3
                         and all(isinstance(k, str) and k in criteria for k in ids)
                         and len(set(ids)) == len(ids), "Select up to three different requirements.")
            self.require((mode == "critique" and not s["ratings"].keys() & set(ids))
                         or (mode == "challenge" and len(ids) == 1))
            # No preceding rating, manual decision, notes or history enter a challenge prompt.
            context = dict(source, mode=mode, proposal=text if mode == "challenge" else source["proposal"],
                           criteria={k: criteria[k] for k in ids})
            size = len(encode(context))
            self.require(size <= 16384, "Choose fewer requirements.")
            preview = dict(attempt=secrets.token_hex(16), context=context, size=size)
            s["pending"] = deepcopy(preview)
            return preview
        self.require(isinstance(key, str) and key in criteria)
        if action == "scan":
            finding = countercheck.inspect(text, criteria[key])
            origin = "local"
        elif action == "manual":
            bounds = data.get("ranges")
            self.require(isinstance(bounds, list) and len(bounds) == 2 and
                         all(type(r) is list and len(r) == 2 for r in bounds))
            try:
                finding = countercheck.pair(text, *bounds)
            except ValueError as exc:
                raise self.problem(str(exc)) from None
            origin = "operator"
        elif action == "decide":
            i, reason = data.get("finding"), data.get("reason")
            self.require(type(i) is int and 0 <= i < len(s["findings"])
                         and s["findings"][i]["criterion"] == key
                         and s["findings"][i]["status"] == "conflict")
            self.require(data.get("verdict") in ("confirmed", "refuted", "undecided")
                         and isinstance(reason, str) and 0 < len(reason.strip()) <= 1000,
                         "Choose a decision and give a reason up to 1,000 characters.")
            s["decisions"].append(dict(finding=i, criterion=key, verdict=data["verdict"], reason=reason))
            return self.view(s)
        else:
            raise self.problem("Unknown review action.")
        s["findings"].append(dict(finding, criterion=key, origin=origin))
        return self.view(s)

    def run(self, data):
        with self.center.serial:
            s = self.lookup(data)
            ticket = s["pending"]
            self.require(ticket and not s["running"] and data.get("confirm") is True
                         and data.get("attempt") == ticket["attempt"] and data.get("context") == ticket["context"])
            self.require(self.inputs(data)[0] == s["pin"])
            context = ticket["context"]
            job = dict(id=ticket["attempt"], mode=context["mode"], ids=list(context["criteria"]),
                       status="running", size=ticket["size"])
            s["pending"] = None
            s["running"] = job
            s["handle"] = handle = advisor.Job(job["id"])
            s["attempts"].append(job)
        try:
            reply = self.center.reviewer.suggest(context, self.problem, handle)
        except self.problem as exc:
            with self.center.serial:
                if s["running"] is job:
                    s.pop("handle")
                    job.update(status="failed", error=exc.status)
                    s["running"] = None
            raise
        with self.center.serial:
            self.require(self.lookup(data) is s and s["running"] is job)
            s["running"] = None
            s.pop("handle")
            job["status"] = "stale"
            self.require(self.inputs(data)[0] == s["pin"])
            if job["mode"] == "challenge":
                key = job["ids"][0]
                s["findings"].append(dict(reply["findings"][key], origin="model", criterion=key))
            else:
                self.require(reply["ratings"].keys() == context["criteria"].keys())
                s["ratings"].update(reply["ratings"])
                s["excerpts"].update(reply.get("excerpts", {}))
                s["support"].update(reply.get("support", {}))
            job["status"] = "complete"
            return self.view(s)
