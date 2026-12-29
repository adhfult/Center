"""Manually reviewed project facts. Reads never feed the advisor or task summary."""
from datetime import datetime, timezone
import json
import stat
from planning import shape, check, text, identifier, save, unique

LIMIT = 4 * 1024 * 1024


def validate(book):
    shape(book, "revision version facts")
    check(type(book["version"]) is int and book["version"] == 1)
    check(type(book["revision"]) is int and 0 <= book["revision"] < 2**53)
    check(isinstance(book["facts"], list) and len(book["facts"]) <= 2000)
    ids, replaced = set(), set()
    for item in book["facts"]:
        shape(item, "id project fact source quote task event created verified replaces superseded")
        number = item["id"]
        check(type(number) is int and 0 < number <= book["revision"] and number not in ids)
        ids.add(number)
        check(type(item["superseded"]) is bool)
        prior = item["replaces"]
        check(type(prior) is int and 0 <= prior < number and prior not in replaced)
        if prior:
            replaced.add(prior)
        for key, limit in (("project",80),("fact",600),("source",300),("quote",1200)):
            text(item[key], limit, required=True)
        if item["task"] != "":
            identifier(item["task"])
        check(type(item["event"]) is int and 0 <= item["event"] < 2**53
              and (item["task"] or not item["event"]))
        for key in ("created", "verified"):
            stamp = item[key]
            check(isinstance(stamp, str))
            if key == "verified" and not stamp:
                continue
            check(datetime.fromisoformat(stamp).tzinfo is not None)


def load(folder):
    path = folder / "knowledge.json"
    try:
        info = path.lstat()
    except FileNotFoundError:
        return dict(revision=0, version=1, facts=[])
    check(stat.S_ISREG(info.st_mode) and info.st_size <= LIMIT)
    book = json.loads(path.read_text(encoding="utf-8"), object_pairs_hook=unique)
    validate(book)
    return book


def link_index(center):
    # The summary contains native observations, never the private proof text.
    return {t["spec"]["id"]: (len(t["history"]), dict(
        line.split(" ", 1) for line in t["verify"]["observations"]))
            for t in center.state()["tasks"]}


def support(item, tasks):
    if not item["task"]:
        return "unlinked"
    size, states = tasks.get(item["task"], (-1, {}))
    if item["event"] > size:
        return "missing"
    status = states.get(f'#{item["event"]}')
    if not status:
        return "reference"  # Task or history event without machine-checkable support.
    if status in ("current", "unique", "checked", "critical_current"):
        return "current"
    return "review"


def annotate(book, tasks):
    # Do not cache freshness or overwrite a human review date in the notebook.
    return dict(book, facts=[dict(f, support=support(f, tasks)) for f in book["facts"]])


def dispatch(center, data, lock, problem):
    action = data.get("action")
    try:
        if action == "list":
            shape(data, "op action")
            tasks = link_index(center)
            with lock(center.store) as folder:
                center.check_snapshot()
                return annotate(load(folder), tasks)
        shape(data, "op action revision id confirm" + (" value" if action == "save" else ""))
        check(action in ("save", "remove", "verify") and data["confirm"] is True)
        tasks = link_index(center)
        with lock(center.store, create=True) as folder:
            center.check_snapshot()
            book = load(folder)
            if type(data["revision"]) is not int or data["revision"] != book["revision"]:
                raise problem("Facts changed. Reload before editing.", 409)
            items = book["facts"]
            target = data["id"]
            check(type(target) is int and (target or action == "save"))
            prior = next((f for f in items if f["id"] == target), None)
            check(not target or prior is not None)
            now = datetime.now(timezone.utc).isoformat(timespec="seconds")
            book["revision"] += 1
            if action == "remove":
                items.remove(prior)
                for fact in items:
                    if fact["replaces"] == target:
                        fact["replaces"] = 0
            else:
                check(not target or not prior["superseded"],
                      "This fact has been superseded.")
                if action == "verify":
                    if support(prior, tasks) in ("review", "missing"):
                        raise problem("Linked evidence needs review. Replace the fact with a current link.", 409)
                    prior["verified"] = now
                    item = prior
                else:
                    value = data["value"]
                    shape(value, "project fact source quote task event")
                    check(not prior or value["project"] == prior["project"])
                    if prior:
                        prior["superseded"] = True
                    item = dict(value, id=book["revision"], created=now, verified="",
                                replaces=target, superseded=False)
                    items.append(item)
                validate(book)
                if item["task"]:
                    check(support(item, tasks) != "missing",
                          "Choose an existing task and event number.")
            raw = json.dumps(book, ensure_ascii=False, indent=2).encode("utf-8")
            check(len(raw) <= LIMIT, "The project notebook is full.")
            save(folder, "knowledge.json", raw)
            return annotate(book, tasks)
    except (ValueError, RecursionError, TypeError) as exc:
        raise problem("Check the fact, reference and notebook format.") from exc
