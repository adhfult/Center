"""Dashboard-only coordination. The caller holds the workspace lock throughout."""
import datetime
import graphlib
import json
import os
from pathlib import Path
import re
import stat
import tempfile

GUIDE_VERSION = "1"
MAX_FILE = 2 * 1024 * 1024
KINDS = ("plan", "template", "view")
FOCUS = {"", "open", "ready", "blocked", "pressure", "holds", "waiting", "due", "steps"}


def check(test, message="Check the planning fields and try again."):
    if not test:
        raise ValueError(message)


def shape(item, fields):
    check(isinstance(item, dict) and item.keys() == set(fields.split()))


def identifier(value):
    check(isinstance(value, str) and re.fullmatch(r"[a-zA-Z0-9_-]{1,64}", value),
          "Choose a valid task or skill.")


def text(value, size=80, required=False):
    check(isinstance(value, str) and len(value) <= size and value.isprintable()
          and (not required or value.strip()) and value.strip() == value,
          f"Use a single line of up to {size} characters.")


def validate(state):
    shape(state, "version revision plan template view")
    check(type(state["version"]) is int and state["version"] == 1)
    check(type(state["revision"]) is int and 0 <= state["revision"] < 2**53)
    for kind in KINDS:
        records = state[kind]
        check(isinstance(records, dict) and len(records) <= (10_000 if kind == "plan" else 100),
              "There are too many plans, templates or saved views.")
        for name, item in records.items():
            if kind == "plan":
                identifier(name)
            else:
                text(name, required=True)
            if kind == "view":
                shape(item, "filter focus q project")
                text(item["focus"])
                check(item["focus"] in FOCUS)
                if item["filter"] != "":
                    identifier(item["filter"])
                text(item["q"], 256)
                text(item["project"])
                continue
            if kind == "plan":
                shape(item, "project milestone due estimate depends steps")
                text(item["due"], 10)
                if item["due"]:
                    check(datetime.date.fromisoformat(item["due"]).isoformat() == item["due"],
                          "Use a valid date.")
                check(isinstance(item["depends"], list) and len(item["depends"]) <= 128)
                for other in item["depends"]:
                    identifier(other)
                check(len(set(item["depends"])) == len(item["depends"]),
                      "Choose each dependency once.")
            else:
                shape(item, "project milestone estimate source steps")
                identifier(item["source"])
            text(item["project"])
            text(item["milestone"])
            estimate = item["estimate"]
            check(isinstance(estimate, str) and (not estimate or (
                re.fullmatch(r"0|[1-9][0-9]{0,19}", estimate) and int(estimate) < 2**64)),
                "Use a valid estimate in cents.")
            check(isinstance(item["steps"], list) and len(item["steps"]) <= 100,
                  "Use up to 100 subtasks.")
            for step in item["steps"]:
                if kind == "plan" and isinstance(step, dict) and "origin" in step:
                    shape(step, "title done origin")
                    origin = step["origin"]
                    shape(origin, "source model revision version")
                    text(origin["model"], 128, required=True)
                    check(origin["source"] in ("guide", "local") and origin["version"] == GUIDE_VERSION)
                    check(origin["source"] != "guide" or origin["model"] == "offline")
                    check(type(origin["revision"]) is int and 0 <= origin["revision"] < 2**53)
                else:
                    shape(step, "title done")
                text(step["title"], 240, required=True)
                check(type(step["done"]) is bool and (kind == "plan" or not step["done"]))
    graph = {key: item["depends"] for key, item in state["plan"].items()}
    try:
        graphlib.TopologicalSorter(graph).prepare()
    except graphlib.CycleError:
        raise ValueError("This would make tasks wait on each other. Remove a dependency.") from None


def unique(pairs):
    obj = dict(pairs)
    check(len(obj) == len(pairs))
    return obj


def load(folder):
    path = folder / "planning.json"
    try:
        info = path.lstat()
    except FileNotFoundError:
        return dict(version=1, revision=0, plan={}, template={}, view={})
    check(stat.S_ISREG(info.st_mode) and info.st_size <= MAX_FILE)
    state = json.loads(path.read_text(encoding="utf-8"), object_pairs_hook=unique)
    validate(state)
    return state


def read(folder):
    # A damaged optional file must neither hide native tasks nor be overwritten.
    try:
        return load(folder)
    except (ValueError, RecursionError, OSError):
        return dict(version=1, revision=0, plan={}, template={}, view={},
                    error="Plans are unavailable. Check .dashboard/planning.json or restore a backup.")


def change(folder, data, tasks, problem):
    try:
        shape(data, "op kind name revision value")
        state = read(folder)
        if "error" in state:
            raise problem(state["error"], 409)
        if type(data["revision"]) is not int or data["revision"] != state["revision"]:
            raise problem("Plans changed in another window. Refresh and review the changes.", 409)
        kind, name, value = data["kind"], data["name"], data["value"]
        check(data["op"] == "planning" and kind in KINDS and isinstance(name, str))
        old = state[kind].get(name, {})
        if value is None:
            check(name in state[kind], "That item no longer exists. Refresh and retry.")
            del state[kind][name]
        else:
            state[kind][name] = value
        state["revision"] += 1
        validate(state)
        ids = {t["spec"]["id"] for t in tasks}
        if value is not None and kind in ("template", "plan"):
            refs = [value["source"]] if kind == "template" else [name, *value["depends"]]
            check(all(i in ids for i in refs), "One of these tasks is unavailable. Refresh and check it.")
            if kind == "plan":
                revision = next(len(t["history"]) for t in tasks if t["spec"]["id"] == name)
                existing = [s["origin"] for s in old.get("steps", []) if "origin" in s]
                for step in value["steps"]:
                    if "origin" in step:
                        if step["origin"] in existing:
                            existing.remove(step["origin"])
                        elif step["origin"]["revision"] != revision:
                            raise problem("This suggestion is out of date. Review the task again.", 409)
        raw = json.dumps(state, ensure_ascii=False, indent=2).encode("utf-8")
        check(len(raw) <= MAX_FILE, "The plan file is full. Remove unused templates or views.")
    except ValueError as exc:
        raise problem(str(exc)) from exc

    save(folder, "planning.json", raw)
    return {"revision": state["revision"]}


def save(folder, name, raw):
    with tempfile.NamedTemporaryFile(dir=folder, delete=False) as out:
        try:
            out.write(raw)
            out.flush()
            os.fsync(out.fileno())
            os.replace(out.name, folder / name)
            fd = os.open(folder, os.O_DIRECTORY | os.O_RDONLY)
            try:
                os.fsync(fd)
            finally:
                os.close(fd)
        finally:
            Path(out.name).unlink(missing_ok=True)


def project(state, tasks, incomplete):
    """Preserve native order. Without plans there are no dependency edges or steps."""
    if not state["plan"]:
        unavailable = incomplete or "error" in state
        return [with_work(task, [], 0, unavailable) for task in tasks]
    indexed = {t["spec"]["id"]: t for t in coordinate(state, tasks, incomplete)}
    return [indexed[t["spec"]["id"]] for t in tasks]


def with_work(task, waiting, steps, unavailable):
    ready = task["verify"]["readiness"] == "verified" and not (steps or waiting or unavailable)
    shipped = task["verify"]["shipment"] == "shipped"
    return dict(task, work=dict(waiting=waiting, incomplete=steps, ready=ready,
                                complete=ready and shipped, unavailable=unavailable))


def coordinate(state, tasks, incomplete):
    """Propagate invalidated proof through the whole dependency graph in one pass."""
    views = {t["spec"]["id"]: t for t in tasks}
    graph = {key: item["depends"] for key, item in state["plan"].items()}
    for key in views:
        graph.setdefault(key, [])
    completed = set()
    for key in graphlib.TopologicalSorter(graph).static_order():
        if key not in views:
            continue
        task = views[key]
        plan = state["plan"].get(key, {})
        waiting = [other for other in graph[key] if other not in completed]
        steps = sum(not step["done"] for step in plan.get("steps", []))
        view = with_work(task, waiting, steps, incomplete or "error" in state)
        if view["work"]["complete"]:
            completed.add(key)
        yield view
