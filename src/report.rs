use crate::model::*;
use anyhow::{Result, ensure};
use std::{fmt::Write, fs, path::Path};

// Integer math keeps even maximum u64 cent balances exact.
pub fn money(n: impl Into<i128>) -> String {
    let n = n.into();
    let a = n.abs();
    format!(
        "{}${}.{:02}",
        if n < 0 { "-" } else { "" },
        a / 100,
        a % 100
    )
}

pub fn summary(task: &Task, state: &State) -> String {
    let status = state
        .outcome
        .as_ref()
        .map_or("Active".to_owned(), |o| format!("{:?}", o.status));
    let mut s = format!(
        "{}  {}  {}\n  budget {}   spent {}   reserved {}   available {}   pending {}",
        task.spec.id,
        status,
        task.spec.goal,
        money(task.spec.budget_cents),
        money(state.spent + state.loss),
        money(state.held),
        money(state.available(task)),
        state.pending.len()
    );
    if state.loss > 0 {
        write!(s, "   includes external loss {}", money(state.loss)).unwrap();
    }
    if !state.incidents.is_empty() {
        s.push_str("   charge disputed");
    }
    if let Some(o) = &state.outcome {
        let o = if o.status == Status::Shipped {
            task.history
                .iter()
                .find_map(|e| match &e.action {
                    Op::Outcome(first) if first.status == Status::Shipped => Some(first),
                    _ => None,
                })
                .unwrap_or(o)
        } else {
            o
        };
        let rate = if o.minutes == 0 {
            "n/a".into()
        } else {
            let n = (i128::from(o.revenue_cents) - i128::from(state.spent + state.loss)) * 60;
            let d = i128::from(o.minutes);
            money((n + n.signum() * (d / 2)) / d)
        };
        let correction = crate::insights::correction(task, state).expect("validated history");
        if correction.is_some()
            && let Some(i) = task
                .history
                .iter()
                .position(|e| matches!(&e.action, Op::Outcome(o) if o.status == Status::Shipped))
        {
            write!(s, "\n  Original shipment #{}", i + 1).unwrap();
        } else {
            s.push('\n');
        }
        write!(
            s,
            "  revenue {}   {} min   net {rate}/hr   {} stars   feedback {}",
            money(o.revenue_cents),
            o.minutes,
            o.stars,
            o.feedback
        )
        .unwrap();
        if let Some(latest) = correction {
            write!(s, "\n  {latest}").unwrap();
        }
    }
    s
}

pub fn request_text(task: &Task, r: &Request) -> String {
    format!(
        "{} via {} ({}) | {} {:?} | {} | max {}",
        r.skill,
        r.role,
        task.spec.routes.model(&r.role).unwrap(),
        r.tool,
        r.permission,
        r.target,
        money(r.ceiling_cents)
    )
}

pub fn details(task: &Task, state: &State) -> String {
    let mut s = summary(task, state);
    for (id, r) in &state.pending {
        write!(s, "\n  pending #{id}  {}", request_text(task, r)).unwrap();
    }
    for (id, n) in &state.holds {
        write!(s, "\n  settle #{id}  up to {}", money(*n)).unwrap();
    }
    s
}

pub fn describe(task: &Task, action: &Op) -> String {
    use Op::*;
    match action {
        Request(r) => request_text(task, r),
        Approve { id, reason } => format!("approve #{id} | {reason}"),
        Reject { id, reason } => format!("reject #{id} | {reason}"),
        Settle { id, actual_cents } => format!("settle #{id} | {}", money(*actual_cents)),
        Evidence {
            kind,
            reference,
            detail,
        } => format!("{kind:?} | {reference} | {detail}"),
        Outcome(o) => format!(
            "{:?} | revenue {} | {} min | {} stars | {}",
            o.status,
            money(o.revenue_cents),
            o.minutes,
            o.stars,
            o.feedback
        ),
        Record { kind, args } => format!("{kind} | {}", args.join(" | ")),
        Resume {} => "resume".into(),
    }
}
pub fn log(task: &Task) -> String {
    let mut s = String::new();
    for (i, e) in task.history.iter().enumerate() {
        let line = describe(task, &e.action);
        let verdict = e.verdict.map_or(String::new(), |v| format!(" -> {v:?}"));
        writeln!(s, "    #{} @ {}  {line}{verdict}", i + 1, e.unix_seconds).unwrap();
    }
    s
}

// Match the Blood packet's quoted list format, including combining characters.
fn quoted(items: &[String]) -> String {
    let fields = items
        .iter()
        .map(|s| serde_json::to_string(s).unwrap())
        .collect::<Vec<_>>();
    format!("[{}]", fields.join(", "))
}

pub fn spec(t: &Task) -> String {
    let a = &t.spec;
    let mut s = format!(
        "# Task {}\n\n## Goal\n\n    {}\n\n## Constraints\n\n",
        a.id, a.goal
    );
    for item in &a.constraints {
        writeln!(s, "    - {item}").unwrap();
    }
    writeln!(s,"\n## Policy\n\n    Budget {}\n    Task gates {:?}\n    Always review Delete, Send, Spend, Publish and positive costs.",money(a.budget_cents),a.approval_gates).unwrap();
    for (tool, perms) in &a.allowed_tools {
        writeln!(s, "    {tool} {perms:?}").unwrap();
    }
    s.push_str("\n## Model routes\n\n");
    for role in ["triage", "coding", "red_team", "local"] {
        writeln!(s, "    {role} -> {}", a.routes.model(role).unwrap()).unwrap();
    }
    for pack in &t.skills {
        writeln!(s,"\n## Skill {}\n\n    {}\n    Inputs {}\n    Outputs {}\n    Tools {:?}\n    Permissions {:?}\n    Estimate {} per request",
            pack.name,pack.purpose,quoted(&pack.inputs),quoted(&pack.outputs),pack.tools,pack.permissions,money(pack.cost_estimate_cents)).unwrap();
    }
    s
}

pub fn acceptance(t: &Task, state: &State) -> String {
    let mut s = String::from(
        "# Acceptance\n\nLatest reported test result by exact reference. Unverified items remain open.\n\n",
    );
    let mut items = t.spec.acceptance.clone();
    for pack in &t.skills {
        for test in &pack.tests {
            if !items.contains(test) {
                items.push(test.clone());
            }
        }
    }
    for item in items {
        let result = t
            .history
            .iter()
            .enumerate()
            .rev()
            .find_map(|(i, e)| match &e.action {
                Op::Evidence {
                    kind, reference, ..
                } if *reference == item => match kind {
                    Kind::TestPass => Some(format!("PASS #{}", i + 1)),
                    Kind::TestFail => Some(format!("FAIL #{}", i + 1)),
                    _ => None,
                },
                _ => None,
            })
            .unwrap_or_else(|| "OPEN".into());
        writeln!(s, "    [{result}] {item}").unwrap();
    }
    s.push_str("\n## Outcome and outstanding work\n\n");
    for line in details(t, state).lines() {
        writeln!(s, "    {line}").unwrap();
    }
    s
}

pub fn export(task: &Task, state: &State, dest: &Path) -> Result<()> {
    let evidence = format!(
        "# Evidence for {}\n\nEvent numbers and Unix seconds. Content is operator supplied.\n\n{}",
        task.spec.id,
        log(task)
    );
    write_packet(dest, &spec(task), &evidence, &acceptance(task, state))
}
pub fn write_packet(dest: &Path, spec: &str, evidence: &str, acceptance: &str) -> Result<()> {
    ensure!(!dest.try_exists()?, "handoff destination already exists");
    let parent = dest
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .unwrap_or(Path::new("."));
    let tmp = tempfile::Builder::new()
        .permissions(std::os::unix::fs::PermissionsExt::from_mode(0o700))
        .prefix(".packet-")
        .tempdir_in(parent)?;
    let path = tmp.path();
    fs::write(path.join("SPEC.md"), spec)?;
    fs::write(path.join("EVIDENCE.md"), evidence)?;
    fs::write(path.join("ACCEPTANCE.md"), acceptance)?;
    fs::rename(path, dest)?;
    Ok(())
}
