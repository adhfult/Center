"""Bounded policy replay. No event ever targets the live store."""
from copy import deepcopy
import heapq
from pathlib import Path
import tempfile
import time

ROLES = ("local", "coding", "triage", "red_team")
ACTIONS = ("read", "write", "delete", "send", "spend", "publish")


def replay(center, data, identifier, unsigned, problem):
    deadline = time.monotonic() + 23
    state = center.state()
    task_id = identifier(data.get("id"))
    task = center.snapshot(task_id, data)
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
    with tempfile.TemporaryDirectory() as tmp:
        trial = type(center)(Path(tmp) / "trial", center.backend)
        for spec, skills in proposals.values():
            trial.intake("new", dict(spec=spec, skills=skills))
        groups = []
        for group in state["groups"]:
            ids = [k for k in group["members"] if k in work]
            if ids:
                room = int(group["cap"]) - sum(int(all_tasks[k]["held"])+int(all_tasks[k]["spent"])
                                               for k in group["members"] if k not in work)
                trial.run("envelope", group["name"], str(room), *ids)
                groups.append((ids, room))
        # Keep each original event order even after a clock adjustment.
        def stream(k):
            stamp = 0
            for n, event in enumerate(work[k]["history"], 1):
                stamp = max(stamp, event["unix_seconds"])
                yield stamp, k, n, event
        pending, allowed, seq, rows = {}, {}, dict.fromkeys(work, 0), []
        skipped = 0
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
                    skipped += 1
                    continue
                num = pending.pop(ref)
                code, _ = trial.run(verb, k, str(num), "Historical decision", accept=(0,3))
                seq[k] += 1
                if code == 0 and verb == "approve":
                    allowed[ref] = num
                rows.append(dict(id=k, event=n, simulated=seq[k], original=event["verdict"] or verb, route=verb))
            elif verb == "settle" or (verb == "record" and action["kind"] in ("incident","resolve","refund")):
                op = "settle" if verb == "settle" else action["kind"]
                ref = (k, action["id"] if verb == "settle" else int(action["args"][0]))
                if ref not in allowed:
                    skipped += 1
                    continue
                args = [str(action["actual_cents"])] if verb == "settle" else [action["args"][1], "Historical cost"]
                trial.run(op, k, str(allowed[ref]), *args)
                seq[k] += 1
        report = trial.state()
        after = {t["spec"]["id"]: t for t in report["tasks"]}
        histories = {key: trial.query("inspect", key)["history"] for key in work}
        for row in rows:
            record = histories[row["id"]][row.pop("simulated") - 1]
            row.update(verdict=record["verdict"] or record["action"]["op"],
                       rule=(record.get("receipt") or {}).get("rule", ""))
        totals, forecast = [], {}
        for k,t in after.items():
            estimate = plans.get(k,{}).get("estimate")
            used = int(t["spent"]) + int(t["held"])
            forecast[k] = max(int(estimate or 0), used)
            totals.append(dict(id=k, spent=t["spent"], held=t["held"], available=t["available"],
                               estimate=estimate or "", short=str(max(0, forecast[k]-int(t["spec"]["budget_cents"])))))
        gaps = [str(max(0, sum(forecast[k] for k in ids) - cap)) for ids,cap in groups]
    center.check_snapshot()
    if center.state()["planning"] != state["planning"]:
        raise problem("The project changed. Review it again.", 409)
    return dict(rows=rows, totals=totals, skipped=skipped, sharedGaps=gaps)
