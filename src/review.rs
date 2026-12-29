use crate::{budget, model::*, proof, report, store::Store};
use anyhow::{Result, bail, ensure};
use center::{Gate, Permission, Verdict};
use serde::Serialize;
use serde_json::json;
use std::fmt::Write;

#[derive(Serialize)]
pub struct Assessment {
    pub verdict: Verdict,
    pub rule: &'static str,
    task_grant: bool,
    skill_grant: bool,
    spend_grant: bool,
    needs_review: bool,
    available_cents: String,
    requested_cents: String,
    shortfall_cents: String,
    after_cents: String,
    next_step: &'static str,
}

pub fn assess(t: &Task, s: &State, r: &Request, approved: bool) -> Result<Assessment> {
    identifier(&r.tool)?;
    field(&r.target)?;
    t.spec.routes.model(&r.role)?;
    let pack = t.skill(&r.skill)?;
    let ceiling = r.ceiling_cents;
    ensure!(
        ceiling >= pack.cost_estimate_cents,
        "ceiling below skill estimate"
    );
    let grants = t.spec.allowed_tools.get(&r.tool);
    let task_grant = grants.is_some_and(|ps| ps.contains(&r.permission));
    let skill_tool = pack.tools.contains(&r.tool);
    let skill_grant = skill_tool && pack.permissions.contains(&r.permission);
    let spend_grant = skill_tool
        && pack.permissions.contains(&Permission::Spend)
        && grants.is_some_and(|ps| ps.contains(&Permission::Spend));
    let free = s.available(t);
    let gated = t.spec.approval_gates.contains(&r.permission);
    let needs_review =
        ceiling > 0 || gated || !matches!(r.permission, Permission::Read | Permission::Write);
    let cap = pack
        .metadata
        .as_ref()
        .map_or(u64::MAX, |m| m.max_cost_cents);
    let restriction = if s.outcome.is_some() {
        Some("closed")
    } else if grants.is_none() || !skill_tool {
        Some("tool_missing")
    } else if !task_grant {
        Some("task_missing_permission")
    } else if !skill_grant {
        Some("skill_missing_permission")
    } else if ceiling > 0 && !spend_grant {
        Some("spend_missing")
    } else if ceiling > cap {
        Some("skill_cost_limit")
    } else if ceiling > 0 && !s.incidents.is_empty() {
        Some("incident_open")
    } else {
        None
    };
    let verdict = Gate {
        permission: r.permission,
        permitted: restriction.is_none(),
        spend_permitted: spend_grant,
        gated,
        approved,
        ceiling,
        available: free,
    }
    .decide();
    let (rule, next_step) = match verdict {
        Verdict::Forbidden => (
            restriction.unwrap_or("spend_missing"),
            "Stop and review the recorded restriction",
        ),
        Verdict::Pending => ("review_required", "Review the exact request and ceiling"),
        Verdict::OverBudget => ("budget_exceeded", "Reconcile holds or reduce scope"),
        Verdict::Allowed => (
            if approved { "approved" } else { "granted" },
            "Record evidence and settle any hold",
        ),
    };
    let after = if matches!(verdict, Verdict::Allowed | Verdict::Pending) {
        free - ceiling
    } else {
        free
    };
    Ok(Assessment {
        verdict,
        rule,
        task_grant,
        skill_grant,
        spend_grant,
        needs_review,
        available_cents: free.to_string(),
        requested_cents: ceiling.to_string(),
        shortfall_cents: ceiling.saturating_sub(free).to_string(),
        after_cents: after.to_string(),
        next_step,
    })
}

pub fn explain(t: &Task, s: &State, a: &[String], json: bool) -> Result<String> {
    let id = if a[0] == "preview" {
        0
    } else {
        ensure!(a.len() == 3, "explain ID EVENT");
        let id: usize = a[2].parse()?;
        ensure!(id > 0 && id <= t.history.len(), "invalid event number");
        id
    };
    let r = if id == 0 {
        let Op::Request(r) = crate::action(t, "request", &a[2..])? else {
            unreachable!()
        };
        r
    } else {
        let Op::Request(r) = &t.history[id - 1].action else {
            bail!("expected a request")
        };
        r.clone()
    };
    let current = assess(t, s, &r, false)?;
    let mut original = None;
    let mut intervening = vec![];
    if id > 0 {
        let mut before = State::default();
        for (i, e) in t.history.iter().take(id).enumerate() {
            before.limit = e.receipt.as_ref().and_then(|r| r.limit_cents);
            if i + 1 == id {
                original = Some(assess(t, &before, &r, false)?);
            } else {
                before.apply(t, i + 1, &e.action)?;
            }
        }
        intervening.extend(id + 1..=t.history.len());
    }
    let pending = s.pending.contains_key(&id);
    if json {
        return Ok(format!(
            "{}\n",
            json!({"version":1,"task":t.spec.id,"event":id,"revision":t.history.len(),"pending":pending,
         "original":original,"current":current,"intervening":intervening})
        ));
    }
    let mut text = format!(
        "{} revision {}  {}\n",
        t.spec.id,
        t.history.len(),
        report::request_text(t, &r)
    );
    let risk =
        if r.ceiling_cents > 0 || !matches!(r.permission, Permission::Read | Permission::Write) {
            "[!] HIGH IMPACT"
        } else {
            "[i] REVIEW"
        };
    writeln!(
        text,
        "{risk}  {}  maximum {}c\nTarget  {}",
        json!(r.permission).as_str().unwrap(),
        r.ceiling_cents,
        json!(r.target)
    )?;
    if let Some(p) = original {
        writeln!(
            text,
            "Original #{id}  {}  {}c free   pending now {pending}   later events {}",
            p.rule,
            p.available_cents,
            json!(intervening)
        )?;
    }
    let v = serde_json::to_value(current.verdict)?;
    writeln!(
        text,
        "Now  {}  {}  task {}  skill {}  spend {}",
        v.as_str().unwrap(),
        current.rule,
        current.task_grant,
        current.skill_grant,
        current.spend_grant
    )?;
    writeln!(
        text,
        "Available {}c   shortfall {}c   after {}c   {}",
        current.available_cents, current.shortfall_cents, current.after_cents, current.next_step
    )?;
    Ok(text)
}

#[derive(Serialize)]
struct Row {
    task: String,
    need: String,
    event: usize,
    revision: usize,
    since: u64,
    age_seconds: u64,
    permission: String,
    ceiling_cents: String,
    available_cents: String,
    rule: String,
    missing: usize,
    failed: usize,
    last_decision: usize,
}

// Preserve event numbers and dates for charts. Evidence and proof payloads
// are loaded only when the operator opens a specific task.
fn dashboard_task(t: &Task, s: &State) -> serde_json::Value {
    let history: Vec<_> = t
        .history
        .iter()
        .map(|event| {
            let action = match &event.action {
                Op::Evidence { .. } => json!({"op":"omitted"}),
                Op::Record { kind, args }
                    if matches!(kind.as_str(), "expire" | "supersede" | "loss") =>
                {
                    let fields = if kind == "loss" { 2 } else { 1 };
                    json!({"op":"record","kind":kind,"args":&args[..fields]})
                }
                Op::Record { kind, .. }
                    if !matches!(kind.as_str(), "observe" | "resolve" | "refund" | "incident") =>
                {
                    json!({"op":"omitted"})
                }
                action => json!(action),
            };
            json!({"unix_seconds":event.unix_seconds,"action":action,"verdict":event.verdict})
        })
        .collect();
    json!({"version":t.version,"spec":t.spec,"skills":t.skills,"history":history,
           "funding":s.funding,"loss":s.loss.to_string(),
           "spent":s.spent.to_string(),"held":s.held.to_string(),"available":s.available(t).to_string(),
           "verify":proof::projection(t,s)})
}

fn rows(t: &Task, s: &State, now: u64, query: &str, kind: &str, label: &str) -> Result<Vec<Row>> {
    let id = t.spec.id.as_str();
    let (missing, failed) = proof::counts(t);
    let mut rows = vec![];
    let last = t
        .history
        .iter()
        .rposition(|e| {
            e.verdict.is_some()
                || matches!(
                    e.action,
                    Op::Reject { .. }
                        | Op::Evidence {
                            kind: Kind::Decision,
                            ..
                        }
                )
        })
        .map_or(0, |i| i + 1);
    let row = |need: &str, event: usize, since: u64, permission: &str, cost: u64, rule: &str| Row {
        task: id.into(),
        need: need.into(),
        event,
        revision: t.history.len(),
        since,
        age_seconds: if since > 0 {
            now.saturating_sub(since)
        } else {
            0
        },
        permission: permission.into(),
        ceiling_cents: cost.to_string(),
        available_cents: s.available(t).to_string(),
        rule: rule.into(),
        missing,
        failed,
        last_decision: last,
    };
    let approvals: std::collections::BTreeMap<_, _> = t
        .history
        .iter()
        .filter_map(|e| {
            if let Op::Approve { id, .. } = e.action {
                Some((id, e.unix_seconds))
            } else {
                None
            }
        })
        .collect();
    for (i, e) in t.history.iter().enumerate() {
        let n = i + 1;
        if !query.is_empty() {
            if let Op::Record { kind, args } = &e.action
                && kind.starts_with("proof_")
                && (kind != "proof_source" || args[3] != "public")
            {
                continue;
            }
            if !label.is_empty()
                && !match &e.action {
                    Op::Evidence { reference, .. } => reference == label,
                    Op::Record { kind, args } if kind == "proof_source" => args[0] == label,
                    _ => false,
                }
            {
                continue;
            }
            let v = serde_json::to_value(&e.action)?;
            let tag = v.get("kind").unwrap_or(&v["op"]).as_str().unwrap();
            if (kind.is_empty() || tag == kind)
                && (id.contains(query) || report::describe(t, &e.action).contains(query))
            {
                rows.push(row("match", n, e.unix_seconds, "-", 0, tag));
            }
        } else if let Some(r) = s.pending.get(&n) {
            let p = serde_json::to_value(r.permission)?;
            rows.push(row(
                "approval",
                n,
                e.unix_seconds,
                p.as_str().unwrap(),
                r.ceiling_cents,
                assess(t, s, r, false)?.rule,
            ));
        } else if let Some(hold) = s.holds.get(&n) {
            rows.push(row(
                if s.incidents.contains_key(&n) {
                    "incident"
                } else {
                    "settlement"
                },
                n,
                *approvals.get(&n).unwrap_or(&e.unix_seconds),
                "-",
                *hold,
                "",
            ));
        }
    }
    let advisory = proof::advisory(t);
    if query.is_empty() && (failed > 0 || advisory || (rows.is_empty() && s.outcome.is_none())) {
        let need = if failed > 0 {
            "failed"
        } else if advisory {
            "review_support"
        } else if missing > 0 {
            "evidence"
        } else {
            "ready"
        };
        rows.push(row(
            need,
            t.history.len(),
            t.history.last().map_or(0, |e| e.unix_seconds),
            "-",
            0,
            "",
        ));
    }
    Ok(rows)
}

pub fn inbox(store: &Store, args: &[String], json: bool, now: u64) -> Result<(u8, String)> {
    let mut filters = &args[1..];
    let query = if args[0] == "search" {
        let Some((q, rest)) = filters.split_first() else {
            bail!("search TEXT [--kind KIND]")
        };
        field(q)?;
        filters = rest;
        q.as_str()
    } else {
        ""
    };
    let (mut task, mut perm, mut kind, mut needs, mut newest) = ("", "", "", "", false);
    let mut label = "";
    let (mut minimum, mut maximum, mut age) = (0u64, u64::MAX, 0u64);
    for pair in filters.chunks(2) {
        ensure!(pair.len() == 2, "missing filter value");
        let v = pair[1].as_str();
        match pair[0].as_str() {
            "--task" => task = v,
            "--permission" => {
                crate::word::<Permission>(v)?;
                perm = v;
            }
            "--min-age" => age = v.parse()?,
            "--min-cents" => minimum = v.parse()?,
            "--max-cents" => maximum = v.parse()?,
            "--kind" if !query.is_empty() => kind = v,
            "--label" if !query.is_empty() => label = v,
            "--needs" => needs = v,
            "--sort" if matches!(v, "oldest" | "newest") => newest = v == "newest",
            _ => bail!("invalid filter"),
        }
    }
    ensure!(minimum <= maximum, "invalid amount range");
    let mut tasks = vec![];
    let mut result = vec![];
    let mut errors = vec![];
    let mut projection = budget::Projection::new(store)?;
    for id in projection.ids(store)? {
        if !task.is_empty() && task != id {
            continue;
        }
        let found = (|| -> Result<_> {
            let (t, s) = projection.take(store, &id)?;
            let items = rows(&t, &s, now, query, kind, label)?;
            if args[0] == "summary" {
                tasks.push(dashboard_task(&t, &s));
            }
            Ok(items)
        })();
        match found {
            Ok(found) => result.extend(found.into_iter().filter(|r| {
                let cost = r.ceiling_cents.parse::<u64>().expect("generated amount");
                (minimum..=maximum).contains(&cost)
                    && r.age_seconds >= age
                    && (perm.is_empty() || perm == r.permission)
                    && (needs.is_empty() || needs.split(',').any(|n| n == r.need))
            })),
            Err(_) => errors.push(id),
        }
    }
    result.sort_by(|x, y| {
        let order = x.since.cmp(&y.since);
        (if newest { order.reverse() } else { order })
            .then_with(|| (&x.task, x.event, &x.need).cmp(&(&y.task, y.event, &y.need)))
    });
    let incomplete = !errors.is_empty();
    if args[0] == "summary" {
        let reply = json!({"version":1,"groups":projection.groups,"tasks":tasks,"inbox":{"version":1,"incomplete":incomplete,"errors":errors,"rows":result}});
        return Ok((u8::from(incomplete), format!("{reply}\n")));
    }
    if json {
        return Ok((
            u8::from(incomplete),
            format!(
                "{}\n",
                json!({"version":1,"incomplete":incomplete,"errors":errors,"rows":result})
            ),
        ));
    }
    let mut out = "TASK   EVENT   NEED   PERMISSION   MAX / FREE   AGE   CHECKS   LAST DECISION\n"
        .to_string();
    for r in result {
        writeln!(
            out,
            "{} #{} {} {} {}c / {}c {}s open {} failed {} last #{} {}",
            r.task,
            r.event,
            r.need,
            r.permission,
            r.ceiling_cents,
            r.available_cents,
            r.age_seconds,
            r.missing,
            r.failed,
            r.last_decision,
            r.rule
        )?;
    }
    if incomplete {
        writeln!(
            out,
            "INCOMPLETE  invalid tasks {}",
            errors
                .iter()
                .map(|x| json!(x).to_string())
                .collect::<Vec<_>>()
                .join(", ")
        )?;
    }
    Ok((u8::from(incomplete), out))
}
