"""Bounded policy replay. No event ever targets the live store."""
from copy import deepcopy
import heapq
from pathlib import Path
import tempfile
import time

ROLES = ("local", "coding", "triage", "red_team")
ACTIONS = ("read", "write", "delete", "send", "spend", "publish")


def paid(task):
    return int(task["spent"]) + int(task["loss"])


def disputed_excess(task):
    open_charges = {}
    for event in task["history"]:
        action = event["action"]
        if action["op"] == "record" and action["kind"] in ("incident", "loss", "resolve"):
            n = int(action["args"][0])
            if action["kind"] == "incident":
                held = int(task["history"][n-1]["action"]["ceiling_cents"])
                open_charges[n] = int(action["args"][1]) - held
            else:
                open_charges.pop(n, None)
    return sum(open_charges.values())


def results(state, work, plans, groups, rows, mode, skipped, notes, frozen=False):
    totals, forecast = [], {}
    for k,t in work.items():
        estimate = plans.get(k,{}).get("estimate")
        used = paid(t) + int(t["held"]) + disputed_excess(t)
        forecast[k] = max(int(estimate or 0), used)
        pending = [r["event"] for r in state["inbox"]["rows"]
                   if r["task"] == k and r["need"] == "approval"]
        totals.append(dict(id=k, spent=str(paid(t)), loss=t["loss"], held=t["held"],
                           available=t["available"], pending=pending, incidents=t["verify"]["incidents"],
                           estimate=estimate or "", short=str(max(0, forecast[k]-int(t["spec"]["budget_cents"])))))
    gaps = [str(max(0, sum(forecast[k] for k in ids) - cap)) for ids,cap in groups]
    return dict(version=1, mode=mode, frozen=frozen, notes=notes, rows=rows, totals=totals,
                skipped=len(skipped), omissions=skipped, sharedGaps=gaps)


def replay(center, data, identifier, unsigned, problem):
    deadline = time.monotonic() + 23
    state = center.state()
    task_id = identifier(data.get("id"))
    task = center.snapshot(task_id, data, state)
    if task not in state["tasks"]:
        raise problem("Refresh the task before replaying.", 409)
    if state["inbox"]["incomplete"] or state["planning"].get("error"):
        raise problem("Repair the workspace before comparing policies.", 409)
    scope = data.get("scope")
    plans = state["planning"]["plan"]
    plan = plans.get(task_id, {})
    if scope not in ("task", "project", "milestone") or (scope != "task" and
            (not plan.get("project") or (scope == "milestone" and not plan.get("milestone")))):
        raise problem("Choose a saved project or milestone first.")
    def selected(name):
        p = plans.get(name, {})
        return name == task_id or (scope != "task" and p.get("project") == plan["project"] and
                                   (scope == "project" or p.get("milestone") == plan["milestone"]))
    all_tasks = {t["spec"]["id"]:t for t in state["tasks"]}
    work = {k:v for k,v in all_tasks.items() if selected(k)}
    if len(work) > 32 or sum(len(v["history"]) for v in work.values()) > 600:
        raise problem("Choose a smaller scope for replay. Use up to 32 tasks and 600 events.")
    gates, role, route = data.get("gates", []), data.get("role", "local"), data.get("route", "")
    if (not isinstance(gates, list) or any(g not in ACTIONS for g in gates)
            or role not in ROLES or not isinstance(route, str) or len(route) > 128):
        raise problem("Choose a route and valid review gates.")
    proposals = {}
    for k, t in work.items():
        spec, skills = deepcopy(t["spec"]), deepcopy(t["skills"])
        spec["approval_gates"] = sorted(set(spec["approval_gates"] + gates))
        if route:
            spec["routes"][role] = route
        if k == task_id:
            spec["budget_cents"] = unsigned(data.get("cap", spec["budget_cents"]))
            if data.get("skill") is not None:
                replacement = data["skill"]
                if not isinstance(replacement, dict) or replacement not in [
                        *state["skillsHistory"], *state["packs"],
                        *(p for row in all_tasks.values() for p in row["skills"])]:
                    raise problem("Choose a saved skill version.", 409)
                index = next((i for i,p in enumerate(skills) if p["name"] == replacement["name"]), None)
                if index is None:
                    raise problem("Choose another version of an assigned skill.")
                skills[index] = deepcopy(replacement)
        proposals[k] = spec, skills
    changed = bool(gates or route or data.get("skill") is not None or
                   int(proposals[task_id][0]["budget_cents"]) != int(task["spec"]["budget_cents"]))
    mode = data.get("mode", "proposed" if changed else "history")
    if mode not in ("history", "proposed") or (mode == "history" and changed):
        raise problem("Use the comparison from the beginning for changed settings.")
    groups, notes, memberships = [], [], []
    frozen = False
    if len(work) > 1:
        notes.append("Different tasks have no common event sequence. Ties use task ID order only in a comparison.")
    for group in state["groups"]:
        ids = [k for k in group["members"] if k in work]
        if not ids:
            continue
        outside = [all_tasks[k] for k in group["members"] if k not in work]
        room = int(group["cap"]) - sum(int(t["held"]) + paid(t) + disputed_excess(t) for t in outside)
        if mode == "history" and any(int(t["verify"]["incidents"]) for t in outside):
            frozen = True
            notes.append(f'{group["name"]} is paused by a cost dispute outside this selection.')
        groups.append((ids, room))
        memberships.append((group["name"], ids, room))
        if mode == "proposed" and (room < 0 or any(int(t["verify"]["incidents"]) for t in outside)):
            raise problem("An outside task has a disputed cost or deficit. Include all members or use history.", 409)
        if mode == "history":
            revisions = group.get("enrolled_at", [])
            for name, revision in zip(group["members"], revisions):
                if name in ids:
                    notes.append(f'{name} entered {group["name"]} after {revision} events.')
            if not revisions:
                notes.append("This older group has no enrollment revisions. Exact enrollment time is unknown.")
    if mode == "history":
        # Native summary is validated under the ledger lock. Preserve its terminal
        # state and actual receipt rules instead of inferring global order.
        rows = []
        for k in work:
            if time.monotonic() >= deadline:
                raise problem("History took too long. Try one task.", 409)
            for n,event in enumerate(center.query("inspect", k)["history"], 1):
                a = event["action"]
                op = a.get("kind", a["op"])
                if op not in ("request","approve","reject","expire","supersede","settle","incident","resolve","refund","loss"):
                    continue
                verdict = event.get("verdict") or op
                route = work[k]["spec"]["routes"][a["role"]] if op == "request" else op
                rows.append(dict(id=k, event=n, original=verdict, verdict=verdict,
                                 rule=(event.get("receipt") or {}).get("rule",""), route=route))
        center.check_snapshot()
        return results(state, work, plans, groups, rows, mode, [], notes, frozen)
    notes.append("Current shared limits apply from the first request. Outside members keep their current commitments.")
    with tempfile.TemporaryDirectory() as tmp:
        trial = type(center)(Path(tmp) / "trial", center.backend)
        for spec, skills in proposals.values():
            trial.intake("new", dict(spec=spec, skills=skills))
        for name, ids, room in memberships:
            trial.run("envelope", name, str(room), *ids)
        # Keep each original event order even after a clock adjustment.
        def stream(k):
            stamp = 0
            for n, event in enumerate(work[k]["history"], 1):
                stamp = max(stamp, event["unix_seconds"])
                yield stamp, k, n, event
        pending, allowed, seq, rows = {}, {}, dict.fromkeys(work, 0), []
        skipped = []
        for _, k, n, event in heapq.merge(*(stream(k) for k in work)):
            if time.monotonic() >= deadline:
                raise problem("Replay took too long. Try one task.", 409)
            action = event["action"]
            verb = action["op"]
            if verb == "request":
                params = [str(action[x]) for x in ("skill","role","tool","permission","target","ceiling_cents")]
                code, _ = trial.run("request", k, *params, accept=(0,2,3))
                seq[k] += 1
                if code == 2:
                    pending[k,n] = seq[k]
                elif code == 0:
                    allowed[k,n] = seq[k]
                rows.append(dict(id=k, event=n, simulated=seq[k], original=event["verdict"],
                                 route=proposals[k][0]["routes"][action["role"]]))
            elif verb in ("approve", "reject"):
                ref = (k, action["id"])
                if ref not in pending:
                    skipped.append(f"{k} #{n} · {action.get('kind', verb)} has no matching request in this comparison.")
                    continue
                num = pending.pop(ref)
                code, _ = trial.run(verb, k, str(num), "Historical decision", accept=(0,3))
                seq[k] += 1
                if code == 0 and verb == "approve":
                    allowed[ref] = num
                rows.append(dict(id=k, event=n, simulated=seq[k], original=event["verdict"] or verb, route=verb))
            elif verb == "record" and action["kind"] in ("expire", "supersede"):
                op = action["kind"]
                ref = (k, int(action["args"][0]))
                if ref not in pending:
                    skipped.append(f"{k} #{n} · {op} needs a pending request.")
                    continue
                trial.run(op, k, str(pending.pop(ref)), "Historical decision")
                seq[k] += 1
                rows.append(dict(id=k, event=n, simulated=seq[k], original=op, route=op))
            elif verb == "settle" or (verb == "record" and action["kind"] in ("incident","resolve","refund","loss")):
                op = "settle" if verb == "settle" else action["kind"]
                ref = (k, action["id"] if verb == "settle" else int(action["args"][0]))
                if ref not in allowed:
                    skipped.append(f"{k} #{n} · {action.get('kind', verb)} has no matching request in this comparison.")
                    continue
                args = [str(action["actual_cents"])] if verb == "settle" else [action["args"][1], "Historical cost"]
                if op == "loss":
                    args.append("Historical reconciliation")
                trial.run(op, k, str(allowed[ref]), *args)
                seq[k] += 1
        report = trial.state()
        after = {t["spec"]["id"]: t for t in report["tasks"]}
        histories = {key: trial.query("inspect", key)["history"] for key in work}
        for row in rows:
            record = histories[row["id"]][row.pop("simulated") - 1]
            row.update(verdict=record["verdict"] or record["action"].get("kind", record["action"]["op"]),
                       rule=(record.get("receipt") or {}).get("rule", ""))
        output = results(report, after, plans, groups, rows, mode, skipped, notes)
    center.check_snapshot()
    if center.state()["planning"] != state["planning"]:
        raise problem("The project changed. Review it again.", 409)
    return output
