#!/usr/bin/env python3
"""Local-only dashboard. The chosen native Center CLI owns every task decision."""
import argparse
import planning
import advisor
import reviews
import contextlib
import fcntl
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import hashlib
import os
from pathlib import Path
import re
import secrets
import stat
import checkpoints
import subprocess
import tempfile
import threading
from urllib.parse import urlsplit

HERE = Path(__file__).resolve().parent
BINARIES = {"blood": "center-blood", "rust": "center"}
ROUTES = dict(triage="economy-classifier", coding="strong-coder",
              red_team="independent-critic", local="local-instruct")
EVENTS = frozenset("request approve reject settle evidence proof outcome resume stop observe "
                   "incident resolve loss refund".split())
FILES = ("SPEC.md", "EVIDENCE.md", "ACCEPTANCE.md")
MAX_BODY = 256 * 1024
MAX_STORE = 32 * 1024 * 1024
U64 = 2**64 - 1


class Problem(Exception):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.status = status


def require(condition, message, status=400):
    if not condition:
        raise Problem(message, status)


def identifier(value):
    require(isinstance(value, str) and re.fullmatch(r"[a-zA-Z0-9_-]{1,64}", value),
            "Use 1–64 letters, digits, underscores or hyphens for IDs and names.")
    return value


def unsigned(value):
    if isinstance(value, str) and re.fullmatch("[0-9]{1,20}", value):
        value = int(value)
    require(type(value) is int and 0 <= value <= U64, "Expected a nonnegative whole number.")
    return value


def arguments(data):
    args = data.get("args")
    require(isinstance(args, list) and len(args) <= 40 and all(
        isinstance(s, str) and "\0" not in s and len(s.encode()) <= 8192 for s in args
    ), "Supply at most 40 text fields, each up to 8,192 bytes.")
    return args


def unique(fields):
    result = dict(fields)
    require(len(result) == len(fields), "Duplicate JSON key.")
    return result


def safe_cents(value):
    # JS numbers cannot represent the full unsigned integer range.
    if isinstance(value, list):
        return [safe_cents(v) if isinstance(v, (dict, list)) else v for v in value]
    if isinstance(value, dict):
        return {k: str(v) if type(v) is int and k.endswith("_cents")
                else safe_cents(v) if isinstance(v, (dict, list)) else v
                for k, v in value.items()}
    return value


def encode_response(value):
    return json.dumps(safe_cents(value), allow_nan=False, separators=(",", ":")).encode()


def pack_input(pack):
    require(isinstance(pack, dict), "Supply a skill pack.")
    identifier(pack.get("name"))
    pack["cost_estimate_cents"] = unsigned(pack.get("cost_estimate_cents"))
    if isinstance(pack.get("metadata"), dict):
        meta = pack["metadata"]
        meta["max_cost_cents"] = unsigned(meta.get("max_cost_cents"))
    return pack


def trusted_directory(path):
    path.mkdir(mode=0o700, parents=True, exist_ok=True)
    require(stat.S_ISDIR(path.lstat().st_mode), "Use a real, private directory.", 409)


@contextlib.contextmanager
def config_lock(store, *, create=False):
    # Only operator defaults live outside the CLI's store format. Never hold the
    # lock while calling a native command, which acquires the same lock itself.
    with os.fdopen(os.open(store / ".lock", os.O_CREAT | os.O_NOFOLLOW | os.O_RDWR,
                           0o600), "rb+") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        folder = store / ".dashboard"
        if create:
            trusted_directory(folder)
        else:
            require(not folder.is_symlink() and (not folder.exists() or folder.is_dir()),
                    "Invalid dashboard directory.", 409)
        yield folder


def save_default(store, name, item, expected):
    with config_lock(store, create=True) as folder:
        dest = folder / name
        current = ROUTES if name == "routes.json" else None
        require(not dest.is_symlink(), "Invalid settings file.", 409)
        if dest.exists():
            info = dest.lstat()
            require(stat.S_ISREG(info.st_mode) and info.st_size <= 2 * MAX_BODY,
                    "Invalid settings file.", 409)
            current = json.loads(dest.read_bytes(), object_pairs_hook=unique)
        if safe_cents(current) != safe_cents(expected):
            if name == "routes.json":
                raise Problem("Model choices changed in another window. Refresh and review the latest choices.", 409)
            raise Problem("This skill changed in another window. Save a copy or refresh and review the latest version.", 409)
        if current is not None and name.startswith("pack-") and current != item:
            contents = json.dumps(current, sort_keys=True, ensure_ascii=False).encode()
            require(len(contents) <= 2 * MAX_BODY, "This skill is too large to archive.", 409)
            key = hashlib.sha256(contents).hexdigest()
            archived = folder / f"revision-{key}.json"
            require(not archived.is_symlink(), "Invalid archived skill.", 409)
            if archived.exists():
                info = archived.lstat()
                require(stat.S_ISREG(info.st_mode) and info.st_size == len(contents)
                        and archived.read_bytes() == contents, "Archived skill changed. Review your backup.", 409)
            else:
                with tempfile.NamedTemporaryFile(dir=folder, delete=False) as revision:
                    revision.write(contents)
                    revision.flush()
                    os.fsync(revision.fileno())
                os.replace(revision.name, archived)
        with tempfile.NamedTemporaryFile("w", dir=folder, delete=False) as f:
            try:
                json.dump(item, f, ensure_ascii=False)
                f.flush()
                os.fsync(f.fileno())
                os.replace(f.name, folder / name)
                fd = os.open(folder, os.O_DIRECTORY | os.O_RDONLY)
                try:
                    os.fsync(fd)
                finally:
                    os.close(fd)
            finally:
                Path(f.name).unlink(missing_ok=True)


def defaults(store):
    packs, routes, history = [], ROUTES, []
    with config_lock(store) as folder:
        for path in sorted(folder.glob("*.json")):
            if path.name != "routes.json" and not path.name.startswith(("pack-", "revision-")):
                continue
            info = path.lstat()
            require(stat.S_ISREG(info.st_mode) and info.st_size <= 2 * MAX_BODY,
                    "Invalid dashboard configuration.", 409)
            raw = path.read_bytes()
            data = json.loads(raw, object_pairs_hook=unique)
            if path.name.startswith("revision-"):
                require(path.stem[9:] == hashlib.sha256(raw).hexdigest(), "An archived skill changed.", 409)
            elif path.name.startswith("pack-"):
                require(isinstance(data,dict) and data.get("name") == path.stem[5:],
                        "The saved skill does not match its filename.", 409)
            if path.name == "routes.json":
                require(isinstance(data, dict) and data.keys() == ROUTES.keys(),
                        "Invalid saved routes.", 409)
                routes = data
            else:
                (history if path.name.startswith("revision-") else packs).append(pack_input(data))
    return packs, routes, history


class SummaryRows:
    """Reuse exact task JSON from the preceding native summary in this process only.

    Parse the entire surrounding object on every call. Task order is a hint,
    never an identity check. Unsupported layouts use the strict generic decoder.
    """
    def __init__(self):
        self.previous = []

    def decode(self, text):
        decoder = json.JSONDecoder(object_pairs_hook=unique)
        start = text.find(',"tasks":[')
        if start < 0 or len(text) < 262144:
            self.previous = []
            return decoder.decode(text)
        # The compact CLI format has an array of objects at the top level.
        # Neither escaped text nor a nested key may stand in for this member.
        pos = start + len(',"tasks":[')
        rows, cache = [], []
        try:
            decoder.decode(text[:pos] + ']}')
            while text[pos] == '{':
                i = len(rows)
                if i < len(self.previous) and text.startswith(self.previous[i][0], pos):
                    raw, row = self.previous[i]
                    pos += len(raw)
                else:
                    row, end = decoder.raw_decode(text, pos)
                    raw = text[pos:end]
                    pos = end
                rows.append(row)
                cache.append((raw, row))
                if text[pos] == ']':
                    break
                if text[pos:pos+2] != ',{':
                    raise ValueError
                pos += 1
            if text[pos] != ']':
                raise ValueError
            envelope = decoder.decode(text[:start+len(',"tasks":[')] + text[pos:])
        except (ValueError, IndexError):
            self.previous = []
            return decoder.decode(text)
        envelope["tasks"] = rows
        self.previous = cache
        return envelope


class Center:
    def __init__(self, store, backend="blood", demo=False, assistant=None, reviewer=None):
        self.assistant = assistant
        self.reviewer = reviewer
        self.store = Path(store).absolute()
        self.backend = backend
        self.demo = demo
        self.binary = HERE.parent / "target/release" / BINARIES[backend]
        require(self.binary.is_file() and os.access(self.binary, os.X_OK),
                f"Build {self.binary.name} before starting the dashboard.")
        trusted_directory(self.store)
        self.validated = set()
        self.cached = {}
        self.generation = None
        self.summary_rows = SummaryRows()
        # Only the most recent display generation. Native operations never use this mapping.
        self.display = (None, {})
        self.serial = threading.Lock()
        self.reviews = reviews.Reviews(self, Problem)

    def run(self, *args, accept=(0,)):
        try:
            result = subprocess.run(
                [self.binary, *args], stdin=subprocess.DEVNULL, capture_output=True,
                timeout=250 if args[0] in ("backup", "restore") else (40 if args[0] == "summary" else 8), text=True, encoding="utf-8",
                env={"CENTER_DIR": str(self.store), "LC_ALL": "C.UTF-8"})
        except subprocess.TimeoutExpired as exc:
            raise Problem("Center timed out. Refresh and check the task before retrying.", 503) from exc
        if result.returncode not in accept:
            detail = result.stderr.removeprefix("center: ").strip()[:512]
            if "v2 and a non-reserved" in detail:
                detail = "This task uses an older format. Upgrade a copy before editing it."
            raise Problem(detail or "Center could not process this operation. Refresh and retry.", 409)
        return result.returncode, result.stdout

    def query(self, *args, accept=(0,)):
        _, text = self.run(*args, accept=accept)
        try:
            if args == ("summary", "--json"):
                return self.summary_rows.decode(text)
            return json.loads(text, object_pairs_hook=unique)
        except ValueError as exc:
            raise Problem("Center returned an unreadable report. Check the installed version.", 502) from exc

    def fingerprint(self):
        # Atomic file replacement changes the inode. Include every sibling and
        # the group ledger because they affect the displayed available amount.
        files = {}
        size = 0
        # DirEntry avoids materializing thousands of Path instances on every poll.
        with os.scandir(self.store) as entries:
            for path in entries:
                if path.name == ".envelopes" or path.name.endswith(".json"):
                    st = path.stat(follow_symlinks=False)
                    files[path.name] = (st.st_dev, st.st_ino, st.st_mtime_ns, st.st_ctime_ns, st.st_size)
                    size += st.st_size
        require(size <= MAX_STORE and len(files) - int(".envelopes" in files) <= checkpoints.MAX_TASKS,
                "This workspace exceeds the dashboard limit. Use the CLI for larger stores.", 413)
        return files

    def validated_defaults(self, store):
        # Read under the workspace lock, then validate the actual values outside
        # it. Only cache the identities of files already accepted by this CLI.
        packs, routes, history = defaults(store)
        checked = set()
        for kind, item in [("routes", routes), *(("pack", p) for p in packs + history)]:
            if kind == "routes" and item == ROUTES:
                continue
            key = (kind, hashlib.sha256(json.dumps(item, sort_keys=True).encode()).digest())
            if key not in self.validated and key not in checked:
                if kind == "routes":
                    self.intake("checkRoutes", {"routes":routes})
                else:
                    with tempfile.TemporaryDirectory() as folder:
                        path = Path(folder) / "skill.json"
                        path.write_text(json.dumps(item))
                        self.run("pack","diff",path,path)
            checked.add(key)
        self.validated = checked
        return packs, routes, history

    def state(self, if_current=None):
        # The CLI builds the entire projection under its native lock. Fingerprints
        # only decide whether a cached projection can be reused between requests.
        for _ in range(3):
            try:
                before = self.fingerprint()
                if before == self.generation:
                    report = self.cached
                else:
                    report = self.query("summary", "--json", accept=(0, 1))
                    require(isinstance(report, dict) and report.get("version") == 1
                            and isinstance(report.get("tasks"), list)
                            and isinstance(report.get("inbox"), dict)
                            and report["inbox"].get("version") == 1,
                            "This workspace needs a matching version of Center.", 502)
                packs, routes, history = self.validated_defaults(self.store)
                with config_lock(self.store) as folder:
                    plans = planning.read(folder)
                for group in report.get("groups", []):
                    group["cap"] = str(group["cap"])
                if before != self.fingerprint():
                    continue
                self.cached, self.generation = report, before
                # Conditional reads are only for display. Always check settings and
                # plans too, even on a native cache hit.
                markers = {}
                if if_current is not None:
                    inputs = [before, plans, packs, routes, history, self.backend, self.demo,
                              self.assistant.model if self.assistant else None,
                              self.reviewer.model if self.reviewer else None]
                    key = hashlib.sha256(json.dumps(inputs, sort_keys=True).encode()).hexdigest()
                    if if_current == key:
                        return {"unchanged": True}
                    markers["snapshotId"] = key
                projected = planning.project(plans, report["tasks"], report["inbox"]["incomplete"])
                return dict(report, **markers, tasks=projected, usage=dict(size=sum(x[-1] for x in before.values()),
                            limit=MAX_STORE, tasks=len(projected)), backend=self.backend, demo=self.demo, packs=packs, routes=routes, planning=plans, skillsHistory=history,
                            reviewModel=self.reviewer.model if self.reviewer else None,
                            localModel=self.assistant.model if self.assistant else None)
            except (FileNotFoundError, BlockingIOError):
                continue
        raise Problem("Workspace changed during refresh. Try again.", 409)

    def refresh(self, marker):
        """Compute a transport delta only after full replay and dependency projection."""
        require(isinstance(marker, str) and len(marker) <= 64, "Invalid refresh marker.")
        current = self.state(marker)
        if current.get("unchanged"):
            return current
        previous, old = self.display
        rows = current["tasks"]
        index = {t["spec"]["id"]: t for t in rows}
        if (current["inbox"]["incomplete"] or current["planning"].get("error")
                or len(index) != len(rows)):
            self.display = (None, {})
            return current
        self.display = (current["snapshotId"], index)
        if not marker or marker != previous:
            return current
        # Funding and proof on untouched files can change through siblings or plans.
        # Compare the projected rows, never infer a change set from filenames alone.
        changed = [t for name, t in index.items() if old.get(name) != t]
        if len(changed) >= len(rows):
            return current
        return dict(current, tasks=changed, deltaFrom=marker, taskOrder=list(index))

    def snapshot(self, task, data, state=None):
        if state is None:
            state = self.state()
        view = next((t for t in state["tasks"] if t["spec"]["id"] == task), None)
        require(view and len(view["history"]) == unsigned(data.get("revision"))
                and view["available"] == str(unsigned(data.get("balance")))
                and data.get("funding", view["funding"]) == view["funding"],
                "The task or its available budget changed. Refresh and review it again.", 409)
        return view

    def check_snapshot(self):
        require(self.generation == self.fingerprint(),
                "The workspace changed. Refresh to see a new preview.", 409)

    def intake(self, op, data):
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            if op == "savePack":
                pack = pack_input(data.get("pack"))
                path = base / "skill.json"
                path.write_text(json.dumps(pack))
                self.run("pack", "diff", path, path)
                save_default(self.store, f"pack-{pack['name']}.json", pack, data.get("expected"))
                return {}
            if op in ("routes","checkRoutes"):
                routes = data.get("routes")
                require(isinstance(routes, dict) and routes.keys() == ROUTES.keys(),
                        "Supply all four route labels.")
                # Validate labels with the CLI without creating a task.
                spec = dict(id="draft", goal="Validate default routes", constraints=[],
                            budget_cents=0, allowed_tools={}, approval_gates=[],
                            acceptance=["Check route labels"], routes=routes)
                skills = [dict(name="draft", purpose="Validate", tools=["notes"],
                               permissions=["read"], tests=["Review"], inputs=[], outputs=[],
                               cost_estimate_cents=0)]
            else:
                spec, skills = data.get("spec"), data.get("skills")
                require(isinstance(spec, dict) and isinstance(skills, list) and 1 <= len(skills) <= 64,
                        "Provide a task and one to 64 skill packs.")
                spec["budget_cents"] = unsigned(spec.get("budget_cents"))
            task = base / "task.json"
            task.write_text(json.dumps(spec))
            paths = []
            for i, skill in enumerate(skills):
                path = base / f"skill-{i}.json"
                path.write_text(json.dumps(pack_input(skill)))
                paths.append(path)
            if op == "new":
                files = self.fingerprint()
                require(len(files) - int(".envelopes" in files) < checkpoints.MAX_TASKS,
                        "Task limit reached. Keep this workspace and start another for new work.", 413)
                self.run("new", task, *paths)
            else:
                self.run("validate", task, *paths)
                if op == "routes":
                    save_default(self.store, "routes.json", routes, data.get("expected"))
            return {}

    def critique_input(self, data):
        require(self.reviewer, "Start Center with a local review model to request a critique.", 409)
        state = self.state()
        require(not state["inbox"]["incomplete"] and not state["planning"].get("error"),
                "Check the workspace before requesting a critique.", 409)
        require("funding" in data, "Reopen this task before sharing it.", 409)
        view = self.snapshot(identifier(data.get("id")), data, state)
        try:
            return advisor.review_input(view, data.get("proposal"), self.reviewer.model)
        except ValueError:
            raise Problem("Use a proposal of up to 4 KiB and a task with 1 to 24 requirements.") from None

    def advice_input(self, data):
        require(self.assistant, "Local suggestions are off for this session.", 409)
        view = self.snapshot(identifier(data.get("id")), data)
        try:
            return advisor.context(view, [s["name"] for s in view["skills"]], data.get("include", []))
        except ValueError:
            raise Problem("Choose fields from this task and review the input again.") from None

    def suggest(self, data):
        review = data.get("op") == "critique"
        prepare = self.critique_input if review else self.advice_input
        with self.serial:
            payload = prepare(data)
            require(data.get("context") == payload and data.get("confirm") is True,
                    "Review the current model input before asking.", 409)
        # Network inference holds neither the adapter mutex nor the native lock.
        engine = self.reviewer if review else self.assistant
        result = engine.suggest(payload, Problem, identifier(data.get("job")))
        if not review:
            # Saved steps describe the task guide, independently of the model protocol.
            result["version"] = planning.GUIDE_VERSION
        with self.serial:
            require(prepare(data) == payload, "Task changed. Review it and ask again.", 409)
        return result

    def dispatch(self, data):
        require(isinstance(data, dict), "Expected a JSON object.")
        op = data.get("op")
        if op == "state":
            if data.get("incremental") is True:
                return self.refresh(data.get("ifCurrent", ""))
            return self.state(data.get("ifCurrent"))
        if op == "review":
            return self.reviews.dispatch(data)
        if op == "critiquePreview":
            return self.critique_input(data)
        if op == "advicePreview":
            return self.advice_input(data)
        if op == "simulate":
            import simulation
            if data.get("skill") is not None:
                data["skill"] = pack_input(data["skill"])
            return simulation.replay(self, data, identifier, unsigned, Problem)
        if op == "knowledge":
            import knowledge
            return knowledge.dispatch(self, data, config_lock, Problem)
        if op == "experiment":
            import evaluation
            return evaluation.experiment(self, data, config_lock, Problem)
        if op == "evaluate":
            import evaluation
            return evaluation.run(self, data, Problem)
        if op == "envelope":
            members = data.get("members")
            require(isinstance(members, list) and 1 <= len(members) <= 2000 and
                    data.get("confirm") is True, "Review and confirm all members first.")
            checked = []
            for member in members:
                require(isinstance(member, dict) and member.keys() == {"id", "revision", "held", "spent", "cap"},
                        "Refresh the dashboard and review each member again.")
                checked.append(":".join([identifier(member["id"]), *(str(unsigned(member[key]))
                                    for key in ("revision", "held", "spent", "cap"))]))
            self.run("envelope-checked", identifier(data.get("name")), str(unsigned(data.get("cap"))),
                     *checked)
            return {}
        if op == "recovery":
            import recovery
            return recovery.dispatch(self, data, config_lock, self.validated_defaults, Problem)
        if op == "search":
            text = data.get("query")
            require(isinstance(text,str) and text.strip() and len(text.encode()) <= 512 and
                    text.isprintable(), "Enter a short phrase on one line.")
            kind = data.get("kind", "")
            require(kind in ("", "decision", "approve", "reject", "proof_source", "settle"),
                    "Select a search category.")
            filters = ["--kind",kind] if kind else []
            answer = self.query("search", text, *filters, "--json", accept=(0,1))
            return dict(answer, total=len(answer["rows"]), rows=answer["rows"][:80])
        if op == "planning":
            tasks = self.state()["tasks"]
            with config_lock(self.store, create=True) as folder:
                self.check_snapshot()
                return planning.change(folder, data, tasks, Problem)
        if op in ("new", "savePack", "routes"):
            return self.intake(op, data)
        task = identifier(data.get("id"))
        if op == "detail":
            summary = self.snapshot(task, data)
            detail = self.query("inspect", task)
            self.check_snapshot()
            return dict(summary, history=detail["history"])
        if op == "event":
            verb = data.get("verb")
            require(isinstance(verb, str) and verb in EVENTS, "Unsupported task event.")
            funding = data.get("funding")
            require(isinstance(funding, str) and re.fullmatch("[a-f0-9]{64}", funding),
                    "Refresh and review the current funding before recording this decision.", 409)
            state = self.state()
            require(not state["inbox"]["incomplete"] and not state["planning"].get("error"),
                    "Workspace incomplete. Check recovery before recording a decision.", 409)
            code, text = self.run("--funding", funding, "--at", str(unsigned(data.get("revision"))),
                                  "--balance", str(unsigned(data.get("balance"))),
                                  "--op", identifier(data.get("key")), verb, task,
                                  *arguments(data), accept=(0, 2, 3))
            return {"code": code, "text": text.strip()}
        if op == "preview":
            return self.query("preview", task, *arguments(data), "--json")
        if op == "explain":
            return self.query("explain", task, str(unsigned(data.get("event"))), "--json")
        if op == "packet":
            profile = data.get("profile")
            require(profile in ("shareable", "private"), "Select a handoff profile.")
            self.snapshot(task, data)
            with tempfile.TemporaryDirectory() as tmp:
                path = Path(tmp) / "packet"
                self.run("handoff", task, path, f"--{profile}", "--since",
                         str(unsigned(data.get("since", 0))))
                self.check_snapshot()
                files = {name: (path / name).read_bytes().decode("utf-8") for name in FILES}
                revision = unsigned(data.get("revision"))
                header = f"# Handoff\n\nPurpose: operator handoff | revision #{revision} | {profile}\n"
                require(files["SPEC.md"].startswith(header),
                        "Task revision changed. Refresh before exporting.", 409)
                return {"files": files}
        raise Problem("Unsupported operation.")


TYPES = {
    ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8", ".woff2": "font/woff2", ".woff": "font/woff",
    ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon",
    ".webp": "image/webp", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
}


class Dashboard(ThreadingHTTPServer):
    def __init__(self, center, port):
        self.center = center
        self.workers = threading.BoundedSemaphore(16)
        super().__init__(("127.0.0.1", port), Handler)
        self.host = "127.0.0.1:" + str(self.server_port)
        self.origin = "http://" + self.host
        # This public marker binds an open page to this particular server run.
        # It is not authentication for other local users.
        self.instance = secrets.token_hex(16)

    def process_request(self, request, address):
        if not self.workers.acquire(blocking=False):
            self.shutdown_request(request)
            return
        request.settimeout(10)
        super().process_request(request, address)

    def process_request_thread(self, request, address):
        try:
            super().process_request_thread(request, address)
        finally:
            self.workers.release()


class Handler(BaseHTTPRequestHandler):
    server_version = "Center"

    def log_message(self, *_):
        pass  # Never log task content or URL arguments.

    def response(self, status, body, content_type="application/json; charset=utf-8"):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.send_header("Content-Security-Policy",
                         "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
                         "img-src 'self' data:; font-src 'self' data:; connect-src 'self'; "
                         "frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def check_host(self):
        require(self.headers.get_all("Host") == [self.server.host], "Open the local dashboard URL.", 403)

    def send_error(self, code, message=None, explain=None):
        self.response(code, b'{"error":"Invalid request."}')

    def do_GET(self):
        try:
            self.check_host()
            path = urlsplit(self.path)
            require(not path.scheme and not path.netloc, "Invalid URL.", 400)
            name = path.path[1:] or "index.html"
            base = HERE / "public"
            file = base / name
            require(file.suffix in TYPES and re.fullmatch(r"(?:assets/)*[\w-][\w.-]*", name)
                    and file.resolve() == file and file.is_file(), "File not found.", 404)
            body = file.read_bytes()
            if name == "index.html":
                body = body.replace(b"__CENTER_INSTANCE__", self.server.instance.encode())
            self.response(200, body, TYPES[file.suffix])
        except Problem as problem:
            self.send_error(problem.status)
        except (ValueError, RuntimeError, OSError):
            self.send_error(404)

    do_HEAD = do_GET

    def do_POST(self):
        try:
            self.check_host()
            require(self.path in ("/api", "/checkpoint"), "Unknown endpoint.", 404)
            require(self.headers.get_all("Origin") == [self.server.origin]
                    and self.headers.get_all("X-Center") == ["1"], "Use this dashboard's origin.", 403)
            require(self.headers.get_all("X-Center-Instance") == [self.server.instance],
                    "Center restarted. Reload this page and verify the workspace before continuing.", 409)
            require(self.headers.get_content_type() == "application/json", "Expected JSON.", 415)
            lengths = self.headers.get_all("Content-Length", [])
            require(not self.headers.get_all("Transfer-Encoding") and len(lengths) == 1
                    and re.fullmatch("[0-9]{1,9}", lengths[0]), "Invalid body length.")
            size = int(lengths[0])
            # This endpoint accepts only a canonical raw file. Never interpret its
            # contents as commands or raise the cap for ordinary requests.
            comparison = self.path == "/checkpoint"
            limit = checkpoints.LIMIT if comparison else MAX_BODY
            require(0 < size <= limit, f"Request must fit within {limit // 1024} KiB.", 413)
            body = self.rfile.read(size)
            require(len(body) == size, "Incomplete request.")
            if comparison:
                data = dict(op="recovery", action="compare", checkpoint=body.decode("ascii"))
            else:
                data = json.loads(body.decode("utf-8"), object_pairs_hook=unique)
            center = self.server.center
            if isinstance(data, dict) and data.get("op") == "reviewRun":
                result = center.reviews.run(data)
            elif isinstance(data, dict) and data.get("op") in ("advise", "critique"):
                result = center.suggest(data)
            elif isinstance(data, dict) and data.get("op") == "critiqueCancel":
                require(center.reviewer, "Local review is off for this session.", 409)
                result = center.reviewer.status(identifier(data.get("job")), True)
            elif isinstance(data, dict) and data.get("op") in ("adviceStatus", "adviceCancel"):
                require(center.assistant, "Local suggestions are off for this session.", 409)
                result = center.assistant.status(identifier(data.get("job")), data["op"] == "adviceCancel")
            else:
                with center.serial:
                    result = center.dispatch(data)
            self.response(200, encode_response(result))
        except Problem as problem:
            self.response(problem.status, json.dumps({"error": str(problem)}).encode())
        except (ValueError, RecursionError):
            self.response(400, b'{"error":"Invalid JSON or unsupported text. Check the submitted fields."}')
        except BlockingIOError:
            self.response(409, b'{"error":"Another writer is busy. Refresh and retry."}')
        except OSError:
            self.response(503, b'{"error":"Local storage error. Check the store and refresh before retrying."}')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--backend", choices=BINARIES, default="blood")
    parser.add_argument("--port", type=int, default=4317)
    source = parser.add_mutually_exclusive_group()
    source.add_argument("--store", type=Path)
    source.add_argument("--demo", action="store_true", help="Use a disposable sample store")
    parser.add_argument("--local-model", help="Opt in to reviewed, read-only llama.cpp suggestions")
    parser.add_argument("--model-port", type=int, default=8080)
    parser.add_argument("--review-model", help="Separate local alias for proposal critique")
    parser.add_argument("--review-port", type=int, default=8081)
    args = parser.parse_args()
    if args.review_model is not None and (
            not 1 <= args.review_port <= 65535
            or not re.fullmatch("[a-zA-Z0-9._/-]{1,128}", args.review_model)
            or (args.local_model and (args.model_port == args.review_port or
                                      args.local_model == args.review_model))):
        parser.error("Use a separate alias and loopback port for the reviewer.")
    if not 1 <= args.model_port <= 65535 or (args.local_model is not None and
            not re.fullmatch("[a-zA-Z0-9._/-]{1,128}", args.local_model)):
        parser.error("Choose a local model alias and a port between 1 and 65535.")
    if not 0 <= args.port < 65536:
        parser.error("Choose a port from 0 to 65535.")
    os.umask(0o077)
    if not all((HERE / "public" / name).is_file() for name in
               ("index.html", "app.js", "app.css", "dm-sans.woff2")):
        parser.error("Build the UI with npm ci --prefix dashboard && npm run build --prefix dashboard")
    try:
        with contextlib.ExitStack() as stack:
            if args.demo:
                from demo import ROUTES as demo_routes, seed
                store = Path(stack.enter_context(tempfile.TemporaryDirectory(prefix="center-demo-")))
            else:
                store = args.store or Path(os.environ.get("CENTER_DIR", ".center"))
            assistant = advisor.Advisor(args.local_model,args.model_port) if args.local_model else None
            reviewer = advisor.Advisor(args.review_model, args.review_port) if args.review_model else None
            center = Center(store, args.backend, args.demo, assistant, reviewer)
            if args.demo:
                seed(store, center.binary)
                save_default(store, "routes.json", demo_routes, ROUTES)
            server = stack.enter_context(Dashboard(center, args.port))
            mode = "disposable demo" if args.demo else "local store"
            print(f"Center at {server.origin}  ({args.backend}, {mode})", flush=True)
            server.serve_forever()
    except KeyboardInterrupt:
        pass
    except (Problem, OSError) as error:
        parser.error(str(error))


if __name__ == "__main__":
    main()
