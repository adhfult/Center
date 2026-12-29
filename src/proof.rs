//! Revision-linked evidence and inert three-file reports. All links point to
//! earlier events in the same validated task. No supplied reference is opened.
use crate::model::*;
use crate::report as render;
use anyhow::{Result, bail, ensure};
use serde::Serialize;
use std::{
    collections::{BTreeMap, BTreeSet},
    fmt::Write,
    path::Path,
};

fn number(text: &str) -> Result<u64> {
    let n = text.parse::<u64>()?;
    ensure!(n.to_string() == text, "expected canonical decimal number");
    Ok(n)
}
fn index(text: &str) -> usize {
    text.parse().unwrap_or_default()
}

fn items(t: &Task) -> Vec<(String, &str)> {
    let mut out = Vec::new();
    for (i, name) in t.spec.acceptance.iter().enumerate() {
        out.push((format!("task.{}", i + 1), name.as_str()));
    }
    for (i, p) in t.skills.iter().enumerate() {
        for (j, name) in p.tests.iter().enumerate() {
            out.push((format!("skill.{}.{}", i + 1, j + 1), name.as_str()));
        }
    }
    out
}
fn artifact_test(method: &str, expected: &str) -> Result<()> {
    match method {
        "max_words" => {
            number(expected)?;
        }
        "contains" | "heading" | "json_field" => {}
        _ => bail!("unknown built-in check"),
    }
    Ok(())
}

pub fn validate_tests(t: &Task) -> Result<()> {
    let Some(plan) = &t.spec.required_tests else {
        return Ok(());
    };
    ensure!(
        t.version == 2 && plan.version == 1,
        "unsupported required tests version"
    );
    ensure!(!plan.tests.is_empty(), "provide at least one required test");
    let ids = items(t);
    let mut seen = BTreeSet::new();
    for rule in &plan.tests {
        ensure!(
            ids.iter().any(|(id, _)| id == &rule.criterion),
            "unknown requirement"
        );
        ensure!(seen.insert(&rule.criterion), "duplicate required test");
        identifier(&rule.target)?;
        field(&rule.expected)?;
        if rule.method != "quote" {
            artifact_test(&rule.method, &rule.expected)?;
        }
        // Even the smallest matching single-line draft must fit.
        match rule.method.as_str() {
            "max_words" => ensure!(rule.expected != "0", "use a word limit of at least 1"),
            "heading" => ensure!(rule.expected.len() <= 8190, "heading too long for a draft"),
            "json_field" => ensure!(
                serde_json::to_string(&rule.expected)?.len() + 5 <= 8192,
                "field name too long for a JSON draft"
            ),
            _ => {}
        }
    }
    Ok(())
}

fn required<'a>(t: &'a Task, id: &str) -> Option<&'a RequiredTest> {
    t.spec
        .required_tests
        .as_ref()?
        .tests
        .iter()
        .find(|r| r.criterion == id)
}

// The earlier target and ordinary check fields have already been validated.
fn enforce_test(t: &Task, args: &[String], waive: bool) -> Result<()> {
    let Some(rule) = required(t, &args[0]) else {
        return Ok(());
    };
    let quote = rule.method == "quote";
    let kind = if quote {
        "proof_source"
    } else {
        "proof_artifact"
    };
    ensure!(
        family(t, &args[1]) == (kind, rule.target.as_str()),
        "use the draft or source required by this test"
    );
    if quote {
        // Context changes the search string and could hide duplicate quotes.
        ensure!(
            matches!(&t.history[index(&args[1])-1].action, Op::Record {args: q, ..}
            if q.len() == 3 && q[1] == rule.expected),
            "use the exact required quote without surrounding context"
        );
    }
    if !waive {
        ensure!(
            args[2] == rule.method && (quote || args[3] == rule.expected),
            "use the required test and expected value shown by verify"
        );
    }
    Ok(())
}

fn prior(t: &Task, seq: usize, text: &str, allowed: &[&str]) -> Result<()> {
    let n = usize::try_from(number(text)?)?;
    ensure!(n > 0 && n < seq, "expected earlier event");
    ensure!(
        matches!(&t.history[n-1].action,Op::Record{kind,..} if allowed.contains(&kind.as_str())),
        "wrong evidence type"
    );
    Ok(())
}
// Append and replay must consult only the history before this action.
// Once linked, a legacy failure is resolved through its flag, never twice.
fn open_problem(t: &Task, seq: usize, text: &str, legacy_only: bool) -> Result<()> {
    let n = usize::try_from(number(text)?)?;
    ensure!(n > 0 && n < seq, "expected earlier problem");
    let action = &t.history[n - 1].action;
    ensure!(
        matches!(
            action,
            Op::Evidence {
                kind: Kind::TestFail,
                ..
            }
        ) || (!legacy_only && matches!(action, Op::Record {kind, ..} if kind == "proof_flag")),
        "choose a reported failure or flagged problem"
    );
    for e in &t.history[n..seq - 1] {
        if let Op::Record { kind, args } = &e.action {
            ensure!(
                !(kind == "proof_resolve_flag" && args[0] == text
                    || kind == "proof_flag" && args.get(4).is_some_and(|id| id == text)),
                "problem already resolved or linked"
            );
        }
    }
    Ok(())
}

pub fn valid(t: &Task, seq: usize, kind: &str, args: &[String]) -> Result<()> {
    ensure!(
        t.version == 2 && args.len() <= 36,
        "proof requires v2 and at most 36 fields"
    );
    for arg in args {
        field(arg)?;
    }
    let n = args.len();
    match kind {
        "proof_source" if n == 5 => {
            identifier(&args[0])?;
            ensure!(
                matches!(args[3].as_str(), "private" | "public"),
                "use private or public"
            );
        }
        "proof_artifact" if n == 5 => {
            identifier(&args[0])?;
            identifier(&args[1])?;
            for e in &t.history[..seq - 1] {
                if let Op::Record { kind, args: old } = &e.action
                    && kind == "proof_artifact"
                {
                    ensure!(old[..2] != args[..2], "duplicate artifact revision");
                }
            }
        }
        "proof_quote" if n == 3 || n == 5 => prior(t, seq, &args[0], &["proof_source"])?,
        "proof_claim" | "proof_critical" | "proof_decision" => {
            let start = if kind == "proof_decision" { 4 } else { 1 };
            ensure!(
                n > start && n <= start + 32,
                "provide 1 to 32 supporting events"
            );
            let mut refs = vec![
                "proof_source",
                "proof_quote",
                "proof_artifact",
                "proof_check",
            ];
            if kind == "proof_decision" {
                refs.extend(["proof_claim", "proof_critical"]);
            }
            for arg in &args[start..] {
                prior(t, seq, arg, &refs)?;
            }
        }
        "proof_flag" if n == 4 || n == 5 => {
            ensure!(
                items(t).iter().any(|(id, _)| id == &args[0]),
                "unknown criterion, see verify"
            );
            prior(t, seq, &args[1], &["proof_quote", "proof_artifact"])?;
            enforce_test(t, args, true)?;
            if n == 5 {
                open_problem(t, seq, &args[4], true)?;
            }
        }
        "proof_resolve_flag" if n == 3 => open_problem(t, seq, &args[0], false)?,
        "proof_correct" if n == 2 => prior(
            t,
            seq,
            &args[0],
            &[
                "proof_source",
                "proof_quote",
                "proof_artifact",
                "proof_check",
                "proof_claim",
                "proof_critical",
                "proof_decision",
                "proof_waive",
            ],
        )?,
        "proof_check" | "proof_waive" => {
            let waive = kind == "proof_waive";
            ensure!(
                (waive && n == 3) || (!waive && (n == 4 || n == 5)),
                "invalid check or waiver fields"
            );
            ensure!(
                items(t).iter().any(|(id, _)| id == &args[0]),
                "unknown criterion, see verify"
            );
            if waive || args[2] == "reported" {
                prior(t, seq, &args[1], &["proof_quote", "proof_artifact"])?;
                ensure!(
                    waive || (n == 5 && matches!(args[3].as_str(), "pass" | "fail")),
                    "report pass or fail with a summary"
                );
            } else if args[2] == "quote" {
                ensure!(args[3] == "unique", "use quote unique");
                prior(t, seq, &args[1], &["proof_quote"])?;
            } else {
                prior(t, seq, &args[1], &["proof_artifact"])?;
                artifact_test(&args[2], &args[3])?;
            }
            enforce_test(t, args, waive)?;
        }
        _ => bail!("invalid proof record"),
    }
    Ok(())
}

pub fn command(t: &Task, a: &[String]) -> Result<Op> {
    ensure!(
        t.version == 2 && a.len() >= 4,
        "use proof ID KIND FIELDS on a v2 task"
    );
    Ok(Op::Record {
        kind: format!("proof_{}", a[2]),
        args: a[3..].to_vec(),
    })
}

// Restrict JSON fixtures to a flat object of strings. Escaped aliases for
// previously seen keys must fail exactly like literal duplicate keys.
fn json_field(text: &str, name: &str) -> bool {
    struct Unique(BTreeSet<String>);
    impl<'de> serde::de::Visitor<'de> for Unique {
        type Value = Self;
        fn expecting(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
            f.write_str("flat object of strings")
        }
        fn visit_map<M: serde::de::MapAccess<'de>>(mut self, mut m: M) -> Result<Self, M::Error> {
            while let Some((k, _)) = m.next_entry::<String, String>()? {
                if !self.0.insert(k) {
                    return Err(serde::de::Error::custom("duplicate field"));
                }
            }
            Ok(self)
        }
    }
    let mut d = serde_json::Deserializer::from_str(text);
    serde::Deserializer::deserialize_map(&mut d, Unique(BTreeSet::new()))
        .is_ok_and(|u| u.0.contains(name))
        && d.end().is_ok()
}

fn quote(text: &str, a: &[String]) -> &'static str {
    let needle = if a.len() == 3 {
        a[1].clone()
    } else {
        format!("{}{}{}", a[3], a[1], a[4])
    };
    let Some(at) = text.find(&needle) else {
        return "missing_quote";
    };
    // Search from the following character, including overlapping matches.
    let step = needle.chars().next().unwrap().len_utf8();
    if text[at + step..].contains(&needle) {
        "ambiguous_quote"
    } else {
        "unique"
    }
}

fn test(text: &str, a: &[String]) -> &'static str {
    let expected = &a[3];
    let ok = match a[2].as_str() {
        "heading" => text == format!("# {expected}") || text.starts_with(&format!("# {expected} ")),
        "contains" => text.contains(expected),
        "json_field" => json_field(text, expected),
        "max_words" => text.split_whitespace().count() as u64 <= expected.parse().unwrap(),
        _ => false,
    };
    if ok { "checked" } else { "failed" }
}

fn result(t: &Task, states: &[&'static str], kind: &str, a: &[String]) -> &'static str {
    let text = |n: usize| match &t.history[n - 1].action {
        Op::Record { args, .. } => &args[4],
        _ => unreachable!(),
    };
    match kind {
        "proof_quote" => {
            let source = index(&a[0]);
            if states[source] != "current" {
                return "stale_source";
            }
            quote(text(source), a)
        }
        "proof_claim" | "proof_critical" | "proof_decision" => {
            let start = if kind == "proof_decision" { 4 } else { 1 };
            if a[start..].iter().all(|link| {
                matches!(
                    states[index(link)],
                    "current" | "unique" | "checked" | "critical_current"
                )
            }) {
                if kind == "proof_critical" {
                    "critical_current"
                } else {
                    "current"
                }
            } else if kind == "proof_critical" {
                "critical_review"
            } else {
                "review_support"
            }
        }
        "proof_check" | "proof_waive" => {
            let target = index(&a[1]);
            let status = states[target];
            if matches!(status, "corrected" | "stale_source" | "stale_artifact") {
                return status;
            }
            if kind == "proof_waive" {
                return "waived";
            }
            match a[2].as_str() {
                "reported" if a[3] == "fail" => "reported_fail",
                "reported" => "reported",
                "quote" if status == "unique" => "checked",
                "quote" => status,
                _ => test(text(target), a),
            }
        }
        _ => "current",
    }
}

fn states(t: &Task) -> Vec<&'static str> {
    states_at(t, t.history.len())
}

fn states_at(t: &Task, end: usize) -> Vec<&'static str> {
    let mut latest = BTreeMap::new();
    let mut corrected = BTreeSet::new();
    let mut dispositions = BTreeMap::new();
    for (i, e) in t.history[..end].iter().enumerate() {
        if let Op::Record { kind, args } = &e.action {
            match kind.as_str() {
                "proof_source" | "proof_artifact" => {
                    latest.insert((kind, &args[0]), i + 1);
                }
                "proof_flag" if args.len() == 5 => {
                    dispositions.insert(index(&args[4]), "linked");
                }
                "proof_resolve_flag" => {
                    dispositions.insert(index(&args[0]), "resolved");
                }
                "proof_correct" => {
                    corrected.insert(index(&args[0]));
                }
                _ => {}
            }
        }
    }
    let mut out = vec!["unused"];
    for (i, e) in t.history[..end].iter().enumerate() {
        let status = match &e.action {
            _ if dispositions.contains_key(&(i + 1)) => dispositions[&(i + 1)],
            Op::Record { kind, .. } if kind == "proof_flag" => "unresolved",
            Op::Record { .. } if corrected.contains(&(i + 1)) => "corrected",
            Op::Record { kind, args }
                if matches!(kind.as_str(), "proof_source" | "proof_artifact")
                    && latest[&(kind, &args[0])] != i + 1 =>
            {
                if kind == "proof_source" {
                    "stale_source"
                } else {
                    "stale_artifact"
                }
            }
            Op::Record { kind, args } if kind.starts_with("proof_") => result(t, &out, kind, args),
            _ => "",
        };
        out.push(status);
    }
    out
}

#[derive(Serialize)]
struct Row {
    #[serde(skip_serializing_if = "Option::is_none")]
    required_test: Option<RequiredTest>,
    criterion: String,
    label: String,
    status: &'static str,
    event: String,
    target: String,
    conflict: String,
}
// Keep reporter names and reasons in the private history. Summaries expose
// numeric links only, including the legacy event superseded by a precise flag.
#[derive(Serialize)]
struct Objection {
    event: String,
    criterion: String,
    target: String,
    source: String,
    resolution: String,
}

fn objections(t: &Task, states: &[&str]) -> Vec<Objection> {
    let mut resolved = BTreeMap::new();
    for (i, e) in t.history.iter().enumerate() {
        if let Op::Record { kind, args } = &e.action
            && kind == "proof_resolve_flag"
        {
            resolved.insert(index(&args[0]), (i + 1).to_string());
        }
    }
    let mut out = Vec::new();
    for (i, e) in t.history.iter().enumerate() {
        let n = i + 1;
        let (criterion, target, source) = match &e.action {
            Op::Record { kind, args } if kind == "proof_flag" => (
                args[0].clone(),
                args[1].clone(),
                args.get(4).cloned().unwrap_or_default(),
            ),
            Op::Evidence {
                kind: Kind::TestFail,
                ..
            } if states[n] != "linked" => (String::new(), String::new(), String::new()),
            _ => continue,
        };
        out.push(Objection {
            event: n.to_string(),
            criterion,
            target,
            source,
            resolution: resolved.remove(&n).unwrap_or_default(),
        });
    }
    out
}

#[derive(Serialize)]
struct Review {
    readiness: &'static str,
    shipment: &'static str,
    missing: String,
    failed: String,
    waived: String,
    approvals: String,
    holds: String,
    incidents: String,
    criteria: Vec<Row>,
    observations: Vec<String>,
    objections: Vec<Objection>,
}

// Checks name immutable events. A replacement can discharge stale evidence
// only for the same artifact key, or for a quote from the same source key.
fn family<'a>(t: &'a Task, target: &str) -> (&'a str, &'a str) {
    let record = |id: &str| match &t.history[index(id) - 1].action {
        Op::Record { kind, args } => (kind.as_str(), args[0].as_str()),
        _ => unreachable!(),
    };
    let (kind, key) = record(target);
    if kind == "proof_quote" {
        record(key)
    } else {
        (kind, key)
    }
}

fn row(t: &Task, states: &[&'static str], (criterion, label): (String, &str)) -> Row {
    let (mut checked, mut reported, mut failure, mut waiver, mut legacy) = (0, 0, 0, 0, 0);
    let mut current = BTreeMap::new();
    let mut outdated = Vec::new();
    let mut corrected = 0;
    let mut legacy_failed = false;
    for (i, e) in t.history[..states.len() - 1].iter().enumerate() {
        let n = i + 1;
        match &e.action {
            Op::Evidence {
                kind, reference, ..
            } if states[n].is_empty()
                && reference == label
                && matches!(kind, Kind::TestPass | Kind::TestFail) =>
            {
                legacy = n;
                legacy_failed = *kind == Kind::TestFail;
            }
            Op::Record { kind, args }
                if matches!(kind.as_str(), "proof_check" | "proof_waive")
                    && args[0] == criterion =>
            {
                match states[n] {
                    "checked" => {
                        current.insert(family(t, &args[1]), n);
                        checked = n;
                    }
                    "reported" => reported = n,
                    "waived" => waiver = n,
                    "corrected" => corrected = n,
                    "stale_artifact" | "stale_source" => outdated.push((family(t, &args[1]), n)),
                    _ => failure = n,
                }
            }
            _ => {}
        }
    }
    let stale = outdated
        .into_iter()
        .rev()
        .find_map(|(key, n)| (current.get(&key).copied().unwrap_or_default() < n).then_some(n))
        .unwrap_or_default();
    let mut conflict = String::new();
    let (event, status) = if waiver > checked.max(reported).max(failure).max(stale) {
        (waiver, "waived")
    } else if failure > 0 {
        if checked > 0 || reported > 0 {
            conflict = checked.max(reported).to_string();
            (failure, "conflict")
        } else {
            (failure, states[failure])
        }
    } else if stale > 0 && (checked > 0 || stale > reported) {
        // A manual report can stand alone, but it can never reinstate
        // a machine result for an unrelated target.
        (stale, states[stale])
    } else if checked > 0 {
        (checked, "checked")
    } else if reported > 0 {
        (reported, "reported")
    } else if corrected > 0 {
        (corrected, "corrected")
    } else if legacy > 0 {
        (
            legacy,
            if legacy_failed {
                "legacy_fail"
            } else {
                "legacy_report"
            },
        )
    } else {
        (0, "missing")
    };
    let mut target = String::new();
    if event > 0
        && let Op::Record { args, .. } = &t.history[event - 1].action
    {
        target = args[1].clone();
    }
    Row {
        required_test: required(t, &criterion).cloned(),
        criterion,
        label: label.to_owned(),
        status,
        event: event.to_string(),
        target,
        conflict,
    }
}

fn failure(state: &str) -> bool {
    matches!(
        state,
        "failed"
            | "conflict"
            | "legacy_fail"
            | "reported_fail"
            | "ambiguous_quote"
            | "missing_quote"
    )
}
pub fn advisory(t: &Task) -> bool {
    states(t).contains(&"review_support")
}

pub fn counts(t: &Task) -> (usize, usize) {
    let states = states(t);
    let mut missing = 0;
    let mut failed = objections(t, &states)
        .iter()
        .filter(|o| o.resolution.is_empty())
        .count();
    failed += states.iter().filter(|&&s| s == "critical_review").count();
    let shipped = t
        .history
        .iter()
        .any(|e| matches!(&e.action, Op::Outcome(o) if o.status == Status::Shipped));
    for item in items(t) {
        let current = row(t, &states, item);
        let status = current.status;
        // Each unlinked failure was counted once above, even if multiple
        // criteria happen to share its label.
        if status == "legacy_fail" {
            continue;
        }
        // A withdrawal may reveal a prior manual report or waiver. It does
        // not replace a machine result, even when the row no longer says corrected.
        let recheck = shipped && status != "checked" && (status.starts_with("stale_")
            || status == "corrected" || t.history.iter().any(|entry| {
                matches!(&entry.action, Op::Record {kind,args}
                    if kind == "proof_check" && args[0] == current.criterion && args[2] != "reported")
            }));
        if failure(status) || recheck {
            failed += 1;
        } else if status != "checked" {
            missing += 1;
        }
    }
    (missing, failed)
}
pub fn projection(t: &Task, s: &State) -> serde_json::Value {
    serde_json::json!(review(t, s, &states(t)))
}

fn review(t: &Task, s: &State, states: &[&'static str]) -> Review {
    let criteria: Vec<_> = items(t)
        .into_iter()
        .map(|item| row(t, states, item))
        .collect();
    let mut failed = 0;
    let mut waived = 0;
    let mut missing = 0;
    for r in &criteria {
        match r.status {
            "waived" => waived += 1,
            "checked" => {}
            v if failure(v) => failed += 1,
            _ => missing += 1,
        }
    }
    let objections = objections(t, states);
    let readiness = if states.contains(&"critical_review")
        || objections.iter().any(|o| o.resolution.is_empty())
        || missing > 0
        || failed > 0
        || !s.pending.is_empty()
        || !s.holds.is_empty()
        || !s.incidents.is_empty()
    {
        "blocked"
    } else if waived > 0 {
        "waived"
    } else {
        "verified"
    };
    let shipment = match s.outcome.as_ref().map(|o| &o.status) {
        Some(Status::Shipped) => "shipped",
        Some(Status::Killed) => "killed",
        Some(Status::Parked) => "parked",
        None => "unreported",
    };
    let observations = states
        .iter()
        .enumerate()
        .skip(1)
        .filter(|(_, s)| !s.is_empty())
        .map(|(i, s)| format!("#{i} {s}"))
        .collect();
    Review {
        readiness,
        shipment,
        missing: missing.to_string(),
        failed: failed.to_string(),
        waived: waived.to_string(),
        approvals: s.pending.len().to_string(),
        holds: s.holds.len().to_string(),
        incidents: s.incidents.len().to_string(),
        criteria,
        observations,
        objections,
    }
}

fn summary(r: &Review, private: bool) -> String {
    let mut out = format!(
        "    Readiness {} | reported outcome {}\n    Missing {} | failed {} | waived {} | approvals {} | holds {} | incidents {}\n",
        r.readiness, r.shipment, r.missing, r.failed, r.waived, r.approvals, r.holds, r.incidents
    );
    for line in &r.observations {
        let label = if line.ends_with(" critical_review") {
            "Required claim needs review"
        } else if line.ends_with(" critical_current") {
            "Required claim has current links"
        } else if line.ends_with(" review_support") {
            "Recheck support (advisory)"
        } else {
            continue;
        };
        writeln!(out, "    {label} | {line}").unwrap();
    }
    for problem in &r.objections {
        write!(out, "    Problem #{}", problem.event).unwrap();
        if problem.criterion.is_empty() {
            out.push_str(" [unlinked failure]");
        } else {
            write!(out, " {} on #{}", problem.criterion, problem.target).unwrap();
            if !problem.source.is_empty() {
                write!(out, " from failure #{}", problem.source).unwrap();
            }
        }
        if problem.resolution.is_empty() {
            out.push_str(" [unresolved]\n");
        } else {
            writeln!(out, " [resolved by #{}]", problem.resolution).unwrap();
        }
    }
    for row in &r.criteria {
        write!(out, "    {} [{}]", row.criterion, row.status).unwrap();
        if row.event != "0" {
            write!(out, " #{}", row.event).unwrap();
        }
        if !row.target.is_empty() {
            write!(out, " on #{}", row.target).unwrap();
        }
        if !row.conflict.is_empty() {
            write!(out, " contradicts #{}", row.conflict).unwrap();
        }
        if private {
            write!(out, " {}", row.label).unwrap();
        }
        out.push('\n');
        if let Some(rule) = &row.required_test {
            write!(out, "        Required test {}", rule.method).unwrap();
            if private {
                let target = if rule.method == "quote" {
                    "source"
                } else {
                    "draft"
                };
                writeln!(
                    out,
                    " on {target} {} | expected «{}»",
                    rule.target, rule.expected
                )
                .unwrap();
            } else {
                out.push_str(" [removed target and expectation]\n");
            }
        }
    }
    out
}

pub fn report(t: &Task, s: &State, a: &[String]) -> Result<(u8, String)> {
    let states = states(t);
    let r = review(t, s, &states);
    if a[0] == "verify" {
        let mut strict = false;
        let mut json = false;
        for arg in &a[2..] {
            match arg.as_str() {
                "--strict" if !strict => strict = true,
                "--json" if !json => json = true,
                _ => bail!("use verify ID [--strict] [--json]"),
            }
        }
        let code = if strict && r.readiness != "verified" {
            3
        } else {
            0
        };
        if json {
            return Ok((code, format!("{}\n", serde_json::to_string(&r)?)));
        }
        let mut out = summary(&r, true);
        for line in r.observations {
            writeln!(out, "    {line}").unwrap();
        }
        return Ok((code, out));
    }
    packet(t, s, a, &r, &states)
}

// Only validated enums, generated IDs, cents and prior event links are public.
fn public(a: &Op) -> String {
    match a {
        Op::Record { kind, args } => match kind.as_str() {
            "proof_source" => "source [removed key, title, origin, sensitivity, text]".into(),
            "proof_artifact" => {
                "artifact [removed key, revision label, description, reference, text]".into()
            }
            "proof_quote" => format!(
                "quote from #{} [removed text, locator and context]",
                args[0]
            ),
            "proof_check" => format!(
                "check {} on #{} via {} [removed expectation and summary]",
                args[0], args[1], args[2]
            ),
            "proof_waive" => format!("waiver {} on #{} [removed reason]", args[0], args[1]),
            "proof_flag" => format!(
                "problem {} on #{} [removed reporter and reason]",
                args[0], args[1]
            ),
            "proof_resolve_flag" => {
                format!("resolution of #{} [removed reviewer and reason]", args[0])
            }
            "proof_correct" => format!("correction of #{} [removed reason]", args[0]),
            "proof_claim" | "proof_critical" | "proof_decision" => {
                let (mut out, start): (String, usize) = if kind == "proof_claim" {
                    ("claim [removed text]".into(), 1)
                } else if kind == "proof_critical" {
                    ("required claim [removed text]".into(), 1)
                } else {
                    (
                        "decision [removed alternatives, reason, uncertainty and reversal]".into(),
                        4,
                    )
                };
                for arg in &args[start..] {
                    write!(out, " #{arg}").unwrap();
                }
                out
            }
            _ => "record [removed kind and all fields]".into(),
        },
        Op::Request(r) => format!(
            "request {} max {} cents [removed skill, role, tool and target]",
            format!("{:?}", r.permission).to_lowercase(),
            r.ceiling_cents
        ),
        Op::Approve { id, .. } => format!("approve #{id} [removed reason]"),
        Op::Reject { id, .. } => format!("reject #{id} [removed reason]"),
        Op::Settle { id, actual_cents } => format!("settle #{id} {actual_cents} cents"),
        Op::Evidence { kind, .. } => format!(
            "{} [removed reference and detail]",
            serde_json::to_value(kind).unwrap().as_str().unwrap()
        ),
        Op::Outcome(o) => format!(
            "{} [removed revenue, minutes, stars and feedback]",
            format!("{:?}", o.status).to_lowercase()
        ),
        Op::Resume {} => "resume".into(),
    }
}

fn next(r: &Review) -> &'static str {
    if r.incidents != "0" {
        "Reconcile the incident before further paid decisions."
    } else if r.holds != "0" {
        "Confirm the actual charge before settling each hold."
    } else if r.approvals != "0" {
        "Review each exact pending request in the private store."
    } else if r.objections.iter().any(|o| o.resolution.is_empty()) {
        "Review unresolved problems and record a resolution for each one."
    } else if r
        .observations
        .iter()
        .any(|line| line.ends_with(" critical_review"))
    {
        "Review required claims. Record fresh support and withdraw outdated claims with a reason."
    } else if r.shipment == "parked" {
        "Ask the operator to resume the parked task before new requests."
    } else if r.shipment != "unreported" {
        "Review the reported outcome and outstanding evidence. The task is closed."
    } else if r.readiness != "verified" {
        "Resolve open criteria against current revisions and verify again."
    } else {
        "Review the verified evidence before recording an outcome."
    }
}

// Walk once in event order. Retain the result of each check or waiver at
// recording time, even if a later correction or replacement invalidates it.
fn original_results(t: &Task) -> Vec<&'static str> {
    let mut latest = BTreeMap::new();
    let mut out = vec!["unused"];
    let mut original = vec!["unused"];
    for (i, e) in t.history.iter().enumerate() {
        let mut status = "";
        if let Op::Record { kind, args } = &e.action {
            match kind.as_str() {
                "proof_source" | "proof_artifact" => {
                    if let Some(prior) = latest.insert((kind, &args[0]), i + 1)
                        && out[prior] != "corrected"
                    {
                        out[prior] = if kind == "proof_source" {
                            "stale_source"
                        } else {
                            "stale_artifact"
                        };
                    }
                    status = "current";
                }
                "proof_correct" => out[index(&args[0])] = "corrected",
                "proof_quote" => status = result(t, &out, kind, args),
                "proof_check" | "proof_waive" => {
                    let target = index(&args[1]);
                    if out[target] != "corrected"
                        && let Op::Record { kind, args } = &t.history[target - 1].action
                        && kind == "proof_quote"
                        && out[index(&args[0])] != "current"
                    {
                        out[target] = "stale_source";
                    }
                    status = result(t, &out, kind, args);
                }
                _ => {}
            }
        }
        out.push(status);
        original.push(status);
    }
    original
}

fn packet(t: &Task, s: &State, a: &[String], r: &Review, states: &[&str]) -> Result<(u8, String)> {
    let mut profile = None;
    let mut preview = false;
    let mut deterministic = false;
    let mut dest = None;
    let mut since = None;
    let mut args = a[2..].iter();
    while let Some(arg) = args.next() {
        match arg.as_str() {
            "--preview" if !preview => preview = true,
            "--deterministic" if !deterministic => deterministic = true,
            "--since" if since.is_none() => {
                since =
                    Some(usize::try_from(number(args.next().ok_or_else(|| {
                        anyhow::anyhow!("missing prior revision")
                    })?)?)?)
            }
            "--private" | "--shareable" if profile.is_none() => profile = Some(&arg[2..]),
            path if dest.is_none() && !path.is_empty() && !path.starts_with('-') => {
                dest = Some(path)
            }
            _ => bail!("invalid packet options"),
        }
    }
    ensure!(
        preview == dest.is_none() && (a[0] == "handoff" || preview),
        "provide a fresh directory or --preview"
    );
    let since = since.unwrap_or(0);
    let n = t.history.len();
    ensure!(since <= n, "future handoff revision");
    let profile = profile.unwrap_or("private");
    let private = profile == "private";
    let header = format!("Purpose: operator handoff | revision #{n} | {profile}\n\n");
    let next = next(r);
    let mut spec = format!(
        "# Handoff\n\n{header}    Cap {} cents | settled {} | external loss {} | held {} | free {}\n    Next step: {next}\n    Scope is frozen. Anything outside explicit grants is excluded.\n\n",
        t.spec.budget_cents,
        s.spent,
        s.loss,
        s.held,
        s.available(t)
    );
    if private {
        spec.push_str(&render::spec(t));
        spec.push_str("\n## Frozen pack versions\n\n");
        for pack in &t.skills {
            writeln!(
                spec,
                "    {} {}",
                pack.name,
                pack.metadata.as_ref().map_or("legacy", |m| &m.version)
            )
            .unwrap();
        }
    } else {
        spec.push_str("Removed task ID, goal, constraints, routes, tool grants, approval gates, skill packs and criterion labels. Request a reviewed objective from the owner.\n");
    }
    let mut evidence = format!("# Evidence\n\n{header}## Since event #{since}\n\n");
    if since == n {
        evidence.push_str("No new events.\n");
    } else {
        writeln!(
            evidence,
            "Events #{} through #{n} are marked + below.",
            since + 1
        )
        .unwrap();
    }
    evidence.push_str("\n## History and current applicability\n\n");
    if !private {
        evidence.push_str(
            "Removed timestamps, receipt identifiers and private fields marked below.\n\n",
        );
    }
    for (j, e) in t.history.iter().enumerate() {
        let marker = if j + 1 > since { "+" } else { " " };
        let mut entry = format!("    {marker} #{}", j + 1);
        if private && !deterministic {
            write!(entry, " @ {}", e.unix_seconds).unwrap();
        }
        if !states[j + 1].is_empty() {
            write!(entry, " [{}]", states[j + 1]).unwrap();
        }
        let line = if private {
            render::describe(t, &e.action)
        } else {
            public(&e.action)
        };
        write!(entry, " {line}").unwrap();
        if let Some(v) = e.verdict {
            write!(entry, " -> {v:?}").unwrap();
        }
        writeln!(evidence, "{entry}").unwrap();
    }
    let mut acceptance = format!("# Acceptance\n\n{header}{}", summary(r, private));
    if since > 0 {
        let mut prefix = t.clone();
        prefix.history.truncate(since);
        let old = review(&prefix, &prefix.replay()?, &states_at(&prefix, since));
        writeln!(acceptance, "\n## Check changes since #{since}\n").unwrap();
        let mut changed = old.readiness != r.readiness || old.shipment != r.shipment;
        if changed {
            writeln!(
                acceptance,
                "    Readiness {} -> {} | outcome {} -> {}",
                old.readiness, r.readiness, old.shipment, r.shipment
            )
            .unwrap();
        }
        let original = original_results(t);
        // Report both events even when an issue was raised and resolved between reviews.
        for (i, e) in t.history.iter().enumerate().skip(since) {
            let note = match &e.action {
                Op::Record { kind, args } if kind == "proof_check" => {
                    format!(
                        "Check {} on #{} via {} | {}",
                        args[0],
                        args[1],
                        args[2],
                        original[i + 1]
                    )
                }
                Op::Record { kind, args } if kind == "proof_waive" => {
                    format!("Waiver {} on #{} | {}", args[0], args[1], original[i + 1])
                }
                Op::Record { kind, .. } if kind == "proof_critical" => {
                    "Required claim recorded".to_owned()
                }
                Op::Record { kind, args } if kind == "proof_flag" => {
                    format!("Dispute opened on {}", args[0])
                }
                Op::Record { kind, args } if kind == "proof_resolve_flag" => {
                    format!("Problem #{} resolved", args[0])
                }
                Op::Record { kind, args } if kind == "proof_correct" => {
                    let target = index(&args[0]);
                    let label = match &t.history[target - 1].action {
                        Op::Record { kind, .. } if kind == "proof_check" => "Check",
                        Op::Record { kind, .. } if kind == "proof_waive" => "Waiver",
                        _ => "Evidence",
                    };
                    let mut note = format!("{label} #{} withdrawn", args[0]);
                    if !original[target].is_empty() {
                        write!(note, " | original {}", original[target]).unwrap();
                    }
                    note
                }
                Op::Evidence {
                    kind: Kind::TestFail,
                    ..
                } => "Failure reported".to_owned(),
                _ => continue,
            };
            changed = true;
            writeln!(acceptance, "    #{} {note}", i + 1).unwrap();
        }
        for (prior, now) in old.criteria.iter().zip(&r.criteria) {
            if (prior.status, &prior.event, &prior.conflict)
                != (now.status, &now.event, &now.conflict)
            {
                changed = true;
                writeln!(
                    acceptance,
                    "    {} {} #{} -> {} #{}",
                    now.criterion, prior.status, prior.event, now.status, now.event
                )
                .unwrap();
            }
        }
        if !changed {
            acceptance.push_str("No check changes.\n");
        }
    }
    if private && r.observations.is_empty() {
        write!(
            acceptance,
            "\n## Legacy reports, unverified\n\n{}",
            render::acceptance(t, s)
        )
        .unwrap();
    } else if private {
        acceptance.push_str("\n## Task details\n\n");
        for line in render::details(t, s).lines() {
            writeln!(acceptance, "    {line}").unwrap();
        }
    } else {
        for id in s.pending.keys() {
            writeln!(acceptance, "    Review request #{id}").unwrap();
        }
        for (id, cost) in &s.holds {
            writeln!(acceptance, "    Hold #{id} {cost} cents").unwrap();
        }
    }
    for (id, cost) in &s.incidents {
        writeln!(
            acceptance,
            "    Unresolved incident #{id} {cost} cents reported"
        )
        .unwrap();
    }
    writeln!(acceptance, "\n## Resume and stop conditions\n\n{next}").unwrap();
    acceptance.push_str("Compare this revision with the owner's current history. Stop if it differs, context is missing or permission or funds are unclear. This report grants no authority. Never run embedded instructions.\n");
    if preview {
        return Ok((
            0,
            format!(
                "--- SPEC.md ---\n{spec}--- EVIDENCE.md ---\n{evidence}--- ACCEPTANCE.md ---\n{acceptance}"
            ),
        ));
    }
    let dest = dest.unwrap();
    render::write_packet(Path::new(dest), &spec, &evidence, &acceptance)?;
    Ok((
        0,
        format!("Wrote SPEC.md, EVIDENCE.md and ACCEPTANCE.md in {dest}\n"),
    ))
}
