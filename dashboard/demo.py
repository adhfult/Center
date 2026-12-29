"""Synthetic, replayable studio histories for a fresh, disposable demo store."""
import json
import subprocess
import tempfile
import time
from datetime import datetime, timedelta
from pathlib import Path

ROUTES = {"triage": "Swift Mini", "coding": "Forge Pro",
          "red_team": "Sentinel", "local": "Atlas Local"}


def pack(name, purpose, source, output, *, publish=False):
    tools = ["notes", "editor", "compute"]
    permissions = ["read", "write", "spend"]
    if publish:
        tools.append("changelog")
        permissions.append("publish")
    test = "Keep the summary under 80 words"
    return dict(name=name, purpose=purpose, inputs=[source], outputs=[output],
                tools=tools, permissions=permissions, tests=[test], cost_estimate_cents=0,
                metadata=dict(version="1.0", audience="Studio team", input_types=["text/plain"],
                              output_checks=[dict(output=output, test=test)], max_cost_cents=2500,
                              source_note="Local studio templates"))


PACKS = {p["name"]: p for p in (
    pack("accessibility", "Review keyboard access, focus and screen reader behavior.",
         "Interaction notes", "Accessibility report"),
    pack("copywriting", "Turn change summaries into concise customer updates.",
         "Change summary", "Release copy", publish=True),
    pack("research", "Synthesize interview excerpts and flag gaps in the sample.",
         "Interview notes", "Research brief"),
    pack("code-review", "Read proposed changes and document compatibility risks.",
         "Change request", "Review notes"),
    pack("design-audit", "Check interaction patterns against the design library.",
         "Interface inventory", "Design findings"),
    pack("analytics", "Compare product metrics and document the denominator.",
         "Aggregate counts", "Metrics summary"),
)}

# Amounts are cents, days count backwards from launch. The payment histories
# below describe fictional manual settlements. No provider or tool is contacted.
# ID, goal, pack, role, cap, last settlement day, daily settlements, observation.
TASKS = (
    ("checkout-a11y", "Audit checkout accessibility", "accessibility", "red_team", 3000, 0,
     [115, 420, 245, 90, 280], "The payment error loses focus when the form reloads."),
    ("release-notes", "Draft release notes", "copywriting", "local", 1800, 0,
     [140, 85, 50, 225], "The new search filters work across archived collections."),
    ("user-research", "Analyze onboarding feedback", "research", "triage", 4500, 1,
     [280, 60, 480, 145, 340, 125], "Four participants missed the import shortcut."),
    ("api-review", "Review API changes", "code-review", "coding", 3200, 1,
     [95, 415, 110, 235, 175, 150, 490], "The new cursor is optional for existing clients."),
    ("design-tokens", "Map legacy color tokens", "design-audit", "local", 2200, 2,
     [125, 75, 155, 270, 125], "Two warning colors still use legacy names."),
    ("retention", "Compare trial retention", "analytics", "triage", 2500, 2,
     [410, 105, 205, 230, 85], "The second cohort includes 180 trial accounts."),
    ("search-quality", "Evaluate search relevance", "research", "red_team", 3200, 3,
     [180, 75, 460, 95, 140, 115, 310, 120], "Exact titles ranked first in 19 of 20 queries."),
    ("export-flow", "Simplify the export flow", "design-audit", "coding", 2000, 0,
     [], "The export flow currently has two confirmation steps."),
    ("billing-faq", "Rewrite billing FAQs", "copywriting", "local", 2400, 1,
     [300, 70, 340, 85, 550], "The billing cycle starts on the signup date."),
    ("signup", "Measure signup conversion", "analytics", "triage", 2800, 6,
     [360, 110, 395, 45, 170, 230, 140], "The new signup form removed one required field."),
    ("mobile-nav", "Check mobile navigation", "accessibility", "red_team", 3200, 11,
     [305, 145, 70, 425, 110, 280, 170, 430], "The menu returns focus to its opener."),
    ("cache-policy", "Document cache behavior", "code-review", "coding", 4500, 17,
     [260, 470, 245, 110, 365, 75, 340, 175, 560], "The cache expires after fifteen minutes."),
    ("empty-states", "Refresh empty states", "design-audit", "local", 2200, 22,
     [90, 115, 270, 95, 365, 70, 180, 245], "Each empty screen now offers a next step."),
    ("invites", "Research team invitations", "research", "triage", 3500, 8,
     [280, 85, 70, 345, 95, 175], "The interview pool only includes administrators."),
    ("reports", "Prototype weekly reports", "analytics", "coding", 2600, 19,
     [145, 365, 175, 70, 410, 85, 50, 130, 365, 175, 110],
     "The existing digest already covers the proposed metrics."),
)

# Tool, permission, exact target, ceiling, minutes ago.
PENDING = {
    "checkout-a11y": ("editor", "write", "reports/checkout-audit.md", 250, 4),
    "release-notes": ("changelog", "publish", "Release notes v2.4", 0, 16),
    "user-research": ("compute", "spend", "Interview clustering pass", 850, 42),
}
HOLDS = {"api-review": (625, 65), "design-tokens": (380, 153)}
# Revenue, active minutes, stars, feedback.
SHIPPED = {
    "billing-faq": (12500, 100, 5, "Billing examples approved by support."),
    "signup": (18000, 135, 4, "Add a mobile breakdown next time."),
    "mobile-nav": (23000, 200, 5, "Keyboard paths verified on both layouts."),
    "cache-policy": (27500, 240, 4, "Include invalidation examples in the next pass."),
    "empty-states": (9500, 85, 5, "All five screens approved."),
}


def history(name, skill, role, day, amounts, note, now):
    """Compose historical v2 events offline, then let the CLI replay every receipt."""
    events = []

    def event(when, op, verdict=None, rule="recorded", **fields):
        number = len(events) + 1
        events.append(dict(unix_seconds=when, action=dict(op=op, **fields), verdict=verdict,
                           receipt=dict(operation_id=f"event-{number}", limit_cents=None,
                                        rule=rule)))
        return number

    def request(when, tool, permission, target, cents):
        return event(when, "request", "pending", "review_required", skill=skill, role=role,
                     tool=tool, permission=permission, target=target, ceiling_cents=cents)

    midnight = datetime.fromtimestamp(now).replace(hour=0, minute=0, second=0)

    def batch_at(days_ago):
        # Anchor historical batches to calendar days, including across DST.
        if days_ago:
            slot = TASK_INDEX[name] * 23
            at = midnight - timedelta(days=days_ago) + timedelta(hours=9, minutes=slot)
            return int(at.timestamp())
        return now - (28 + 10 * TASK_INDEX[name]) * 60

    end = batch_at(day)
    for i, amount in enumerate(amounts):
        at = batch_at(day + len(amounts) - i - 1)
        req = request(at - 1260, "compute", "spend", f"Analysis batch {i + 1}", amount + 25)
        event(at - 1080, "approve", "allowed", "approved", id=req,
              reason="One batch within the reviewed ceiling")
        event(at, "settle", id=req, actual_cents=amount)

    def proof(offset, kind, *args):
        return event(end + offset, "record", kind="proof_" + kind, args=list(map(str, args)))

    if amounts:
        source = proof(60, "source", "notes", "Review notes", "Studio notebook", "private", note)
        quote = proof(120, "quote", source, note, "First paragraph")
        proof(180, "check", "task.1", quote, "quote", "unique")
        if name != "user-research":
            artifact = proof(240, "artifact", "summary", "r1", "Findings", name + ".md", note)
            if name in SHIPPED or name in ("retention", "release-notes", "reports"):
                proof(300, "check", "skill.1.1", artifact, "max_words", "79")

    if name in PENDING:
        tool, permission, target, amount, age = PENDING[name]
        request(now - age * 60, tool, permission, target, amount)
    elif name in HOLDS:
        amount, age = HOLDS[name]
        at = now - age * 60
        req = request(at - 90, "compute", "spend", "Final consistency pass", amount)
        event(at, "approve", "allowed", "approved", id=req, reason="One final pass")
    elif name in SHIPPED:
        revenue, minutes, stars, feedback = SHIPPED[name]
        event(end + 3600, "outcome", status="shipped", revenue_cents=revenue,
              minutes=minutes, stars=stars, feedback=feedback)
        if name == "billing-faq":
            proof(4200, "correct", len(events) - 1, "Review the word count after the editor's changes")
    elif name in ("invites", "reports"):
        parked = name == "invites"
        event(end + 1800, "outcome", status="parked" if parked else "killed",
              revenue_cents=0, minutes=60 if parked else 95, stars=0,
              feedback="Waiting for member interviews." if parked else "Existing digest covers scope.")
    if day == 0:
        # Right after midnight, compress today's final batch into time elapsed.
        elapsed = now - int(midnight.timestamp())
        for e in events:
            age = now - e["unix_seconds"]
            if age < 3600 and elapsed < 3600:
                e["unix_seconds"] = now - age * elapsed // 3600
    return events


TASK_INDEX = {record[0]: i for i, record in enumerate(TASKS)}


def seed(store: Path, binary: Path) -> None:
    """Populate only a new, empty directory, prior to starting the demo server."""
    store, binary = Path(store), Path(binary)
    if store.is_symlink():
        raise ValueError("Choose a fresh demo directory.")
    store.mkdir(mode=0o700, parents=True, exist_ok=True)
    if any(store.iterdir()):
        raise ValueError("Demo data requires an empty directory.")

    def run(*args):
        subprocess.run([binary, *args], env={"CENTER_DIR": str(store)}, timeout=8,
                       check=True, stdout=subprocess.DEVNULL)

    now = int(time.time())
    with tempfile.TemporaryDirectory() as work:
        spec_path, pack_path = Path(work) / "task.json", Path(work) / "skill.json"
        for name, title, skill, role, cap, day, amounts, note in TASKS:
            grants = {"notes": ["read"], "editor": ["write", "spend"], "compute": ["spend"]}
            if skill == "copywriting":
                grants["changelog"] = ["publish"]
            spec = dict(id=name, goal=title, constraints=["Use the supplied studio notes only",
                                                         "Keep drafts local until reviewed"],
                        budget_cents=cap, routes=ROUTES, allowed_tools=grants,
                        approval_gates=["write"], acceptance=["Quote matches source notes"])
            if name == "export-flow":
                spec["required_tests"] = dict(version=1, tests=[
                    dict(criterion="task.1", method="quote", expected="two confirmation steps",
                         target="notes"),
                    dict(criterion="skill.1.1", method="max_words", expected="79", target="summary"),
                ])
            elif name in ("checkout-a11y", "release-notes"):
                spec["required_tests"] = dict(version=1, tests=[
                    dict(criterion="skill.1.1", method="max_words", expected="79", target="summary"),
                ])
            spec_path.write_text(json.dumps(spec))
            pack_path.write_text(json.dumps(PACKS[skill]))
            run("new", spec_path, pack_path)
            task_path = store / (name + ".json")
            task = json.loads(task_path.read_bytes())
            task["history"] = history(name, skill, role, day, amounts, note, now)
            task_path.write_text(json.dumps(task))
    run("doctor")

    # Prepare advisory metadata in this unused demo directory before serving it.
    import planning
    config = store / ".dashboard"
    config.mkdir(mode=0o700)
    plans = planning.load(config)
    today = datetime.fromtimestamp(now).date()
    for key, project, milestone, days, estimate, dependencies in [
        ("signup", "Onboarding", "Measure conversion", None, 1600, []),
        ("user-research", "Onboarding", "Interview review", 0, 1800, ["signup"]),
        ("retention", "Onboarding", "Measure conversion", 4, 1450, ["signup"]),
        ("search-quality", "Onboarding", "Interview review", 6, 1750, []),
        ("billing-faq", "Spring release", "Help center", None, 1300, []),
        ("mobile-nav", "Spring release", "Navigation", None, 2200, []),
        ("design-tokens", "Spring release", "Navigation", -1, 950, ["mobile-nav"]),
        ("api-review", "Spring release", "Developer tools", 2, 2300, []),
        ("release-notes", "Spring release", "Help center", 3, 1200, []),
    ]:
        due = (today + timedelta(days=days)).isoformat() if days is not None else ""
        plans["plan"][key] = dict(project=project, milestone=milestone, due=due, estimate=str(estimate),
                                   depends=dependencies, steps=[])
    plans["revision"] = 1
    planning.validate(plans)
    planning.save(config, "planning.json", json.dumps(plans, indent=2).encode())
