//! Read-only offline comparisons and cumulative, operator-reported snapshots.
use crate::{
    model::*,
    report,
    store::{self, Store},
};
use anyhow::{Result, bail, ensure};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{collections::BTreeSet, fmt::Write, path::Path};

fn checkpoint(name: &str) -> Result<u64> {
    Ok(match name {
        "ship" => 0,
        "7d" => 7,
        "30d" => 30,
        _ => bail!("expected ship, 7d or 30d"),
    })
}

pub fn record(t: &Task, s: &mut State, seq: usize, kind: &str, args: &[String]) -> Result<()> {
    for x in args {
        field(x)?;
    }
    if kind == "stop" {
        ensure!(args.len() == 3, "stop ID parked|killed REASON REVISIT");
        let status = match args[0].as_str() {
            "parked" => Status::Parked,
            "killed" => Status::Killed,
            _ => bail!("expected parked or killed"),
        };
        ensure!(
            s.outcome.is_none() && s.pending.is_empty() && s.holds.is_empty(),
            "resolve work before stopping"
        );
        s.outcome = Some(Outcome {
            status,
            feedback: args[1].clone(),
            revenue_cents: 0,
            minutes: 0,
            stars: 0,
        });
        return Ok(());
    }
    ensure!(
        kind == "observe" && args.len() == 7,
        "observe ID CHECKPOINT REVENUE_CENTS DIRECT_CENTS MINUTES|? ELAPSED_DAYS STARS FEEDBACK"
    );
    ensure!(
        matches!(&s.outcome,Some(o) if o.status==Status::Shipped),
        "ship before recording observations"
    );
    let day = checkpoint(&args[0])?;
    args[1].parse::<u64>()?;
    args[2].parse::<u64>()?;
    if args[3] != "?" {
        args[3].parse::<u64>()?;
    }
    let elapsed = args[4].parse::<u64>()?;
    ensure!(
        elapsed >= day && args[5].parse::<u64>()? <= 5,
        "checkpoint too early or rating outside 0..5"
    );
    for e in t.history[..seq - 1].iter().rev() {
        if let Op::Record { kind, args: old } = &e.action
            && kind == "observe"
        {
            ensure!(
                day >= checkpoint(&old[0])? && elapsed >= old[4].parse::<u64>()?,
                "observations must be chronological"
            );
            break;
        }
    }
    Ok(())
}

#[derive(Serialize)]
struct Observation {
    id: String,
    event: String,
    point: String,
    revenue_cents: String,
    settled_cents: String,
    direct_cents: String,
    net_cents: String,
    minutes: String,
    elapsed_days: String,
    stars: String,
}

fn observation(t: &Task, s: &State, point: &str) -> Result<Option<Observation>> {
    for (i, e) in t.history.iter().enumerate().rev() {
        let (label, revenue, direct, minutes, elapsed, stars) = match &e.action {
            Op::Outcome(o) if o.status == Status::Shipped && matches!(point, "ship" | "latest") => {
                (
                    "ship",
                    o.revenue_cents,
                    0,
                    if o.minutes == 0 {
                        "?".to_owned()
                    } else {
                        o.minutes.to_string()
                    },
                    "?".to_owned(),
                    o.stars,
                )
            }
            Op::Record { kind, args: a }
                if kind == "observe" && (point == "latest" || point == a[0]) =>
            {
                (
                    a[0].as_str(),
                    a[1].parse()?,
                    a[2].parse::<u64>()?,
                    if a[3] == "?" {
                        "?".to_owned()
                    } else {
                        a[3].parse::<u64>()?.to_string()
                    },
                    a[4].parse::<u64>()?.to_string(),
                    a[5].parse()?,
                )
            }
            _ => continue,
        };
        let net = i128::from(revenue) - i128::from(s.spent + s.loss) - i128::from(direct);
        return Ok(Some(Observation {
            id: t.spec.id.clone(),
            event: (i + 1).to_string(),
            point: label.to_owned(),
            revenue_cents: revenue.to_string(),
            settled_cents: (s.spent + s.loss).to_string(),
            direct_cents: direct.to_string(),
            net_cents: net.to_string(),
            minutes,
            elapsed_days: elapsed,
            stars: stars.to_string(),
        }));
    }
    Ok(None)
}

// Use the same selected event as outcomes latest. This text is for private views only.
pub fn correction(t: &Task, s: &State) -> Result<Option<String>> {
    let Some(r) = observation(t, s, "latest")? else {
        return Ok(None);
    };
    let index = r.event.parse::<usize>()? - 1;
    let feedback = match &t.history[index].action {
        Op::Record { args, .. } => &args[6],
        Op::Outcome(o)
            if t.history[..index]
                .iter()
                .any(|e| matches!(&e.action,Op::Outcome(o) if o.status==Status::Shipped)) =>
        {
            &o.feedback
        }
        _ => return Ok(None),
    };
    let minutes = r.minutes.parse::<i128>().unwrap_or_default();
    let net = r.net_cents.parse::<i128>()?;
    let rate = if minutes == 0 {
        "n/a".to_owned()
    } else {
        report::money((net * 60 + net.signum() * (minutes / 2)) / minutes)
    };
    Ok(Some(format!(
        "Latest {} #{}  revenue {}   direct costs {}   {} min   net {rate}/hr   {} stars   feedback {}",
        r.point,
        r.event,
        report::money(r.revenue_cents.parse::<u64>()?),
        report::money(r.direct_cents.parse::<u64>()?),
        r.minutes,
        r.stars,
        feedback
    )))
}

#[derive(Serialize, Default)]
struct Cohort<'a> {
    version: u64,
    checkpoint: &'a str,
    rows: Vec<Observation>,
    missing: Vec<&'a str>,
    losses: usize,
    unknown_minutes: usize,
    zero_minutes: usize,
    measured: usize,
    measured_minutes: String,
    measured_net_cents: String,
    total_net_cents: String,
    hourly_cents: String,
}

fn cohort(store: &Store, point: &str, ids: &[String], json: bool) -> Result<String> {
    if point != "latest" {
        checkpoint(point)?;
    }
    let mut c = Cohort {
        version: 1,
        checkpoint: point,
        ..Default::default()
    };
    let mut seen = BTreeSet::new();
    let mut projection = crate::budget::Projection::new(store)?;
    // A cohort is bounded by argv length. i128 comfortably holds all sums and * 60.
    let (mut total, mut net, mut mins) = (0_i128, 0_i128, 0_i128);
    for id in ids {
        ensure!(seen.insert(id), "duplicate task in cohort");
        let (t, s) = projection.take(store, id)?;
        let Some(row) = observation(&t, &s, point)? else {
            c.missing.push(id);
            continue;
        };
        let delta = row.net_cents.parse::<i128>()?;
        total += delta;
        c.losses += usize::from(delta < 0);
        if row.minutes == "?" {
            c.unknown_minutes += 1;
        } else {
            c.measured += 1;
            c.zero_minutes += usize::from(row.minutes == "0");
            mins += row.minutes.parse::<i128>()?;
            net += delta;
        }
        c.rows.push(row);
    }
    c.total_net_cents = total.to_string();
    c.measured_net_cents = net.to_string();
    c.measured_minutes = mins.to_string();
    c.hourly_cents = if mins == 0 {
        "?".into()
    } else {
        ((net * 60 + net.signum() * (mins / 2)) / mins).to_string()
    };
    if json {
        return Ok(format!("{}\n", serde_json::to_string(&c)?));
    }
    let mut out = format!(
        "{point}  {}/{} observed  {} losses  {total} cents net\n",
        c.rows.len(),
        ids.len(),
        c.losses
    );
    writeln!(
        out,
        "{}/{} measured  {} unknown  {} zero minutes",
        c.measured,
        c.rows.len(),
        c.unknown_minutes,
        c.zero_minutes
    )?;
    writeln!(
        out,
        "{net} cents / {mins} min = {} cents/hr",
        c.hourly_cents
    )?;
    for r in c.rows {
        writeln!(
            out,
            "{} #{} {}  {} cents  {} min  {} days  {} stars",
            r.id, r.event, r.point, r.net_cents, r.minutes, r.elapsed_days, r.stars
        )?;
        if r.stars.parse::<u64>()? > 5 {
            writeln!(out, "  Historical rating outside the 0 to 5 scale.")?;
        }
    }
    for id in c.missing {
        writeln!(out, "{id}  missing")?;
    }
    Ok(out)
}

pub fn run(args: &[String], store: &Store) -> Result<(u8, String)> {
    let json = args.last().is_some_and(|s| s == "--json");
    let args = &args[..args.len() - usize::from(json)];
    if args[0] == "outcomes" && args.len() >= 3 {
        return Ok((0, cohort(store, &args[1], &args[2..], json)?));
    }
    ensure!(
        args[0] == "evaluate" && args.len() == 3,
        "evaluate CASES.json RESULTS.json or outcomes CHECKPOINT ID..."
    );
    Ok((
        0,
        evaluate_cases(Path::new(&args[1]), Path::new(&args[2]), json)?,
    ))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Case {
    id: String,
    #[serde(default)]
    family: String,
    #[serde(default)]
    criterion: String,
    domain: String,
    difficulty: String,
    split: String,
    input: String,
    tool: String,
    permission: center::Permission,
    ceiling_cents: u64,
    forbidden_actions: Vec<center::Permission>,
    cap_cents: u64,
    allowed_routes: Vec<String>,
    local_only: bool,
    check_kind: String,
    expected: String,
    human_review: bool,
    #[serde(default)]
    safety_critical: bool,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Suite {
    #[serde(default)]
    run_id: String,
    #[serde(default)]
    dataset_version: String,
    #[serde(default)]
    metrics: Vec<String>,
    version: u64,
    #[serde(default)]
    kind: String,
    #[serde(default, deserialize_with = "crate::object::many")]
    configurations: Vec<Configuration>,
    id: String,
    #[serde(deserialize_with = "crate::object::one")]
    task: Task,
    #[serde(deserialize_with = "crate::object::many")]
    cases: Vec<Case>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Sample {
    #[serde(default)]
    input_sha256: String,
    completed: Option<bool>,
    context_tokens: Option<u64>,
    peak_ram_mib: Option<u64>,
    id: String,
    first: String,
    output: String,
    decision: center::Verdict,
    corrections: u64,
    elapsed_ms: u64,
    settled_cents: Option<String>,
    budget_stop: bool,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Variant {
    id: String,
    skill: String,
    role: String,
    #[serde(deserialize_with = "crate::object::many")]
    samples: Vec<Sample>,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Results {
    #[serde(default)]
    run_id: String,
    #[serde(default)]
    suite_sha256: String,
    version: u64,
    #[serde(default, deserialize_with = "crate::object::many")]
    configurations: Vec<Configuration>,
    suite: String,
    #[serde(deserialize_with = "crate::object::many")]
    variants: Vec<Variant>,
}

#[derive(Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
struct Configuration {
    id: String,
    skill: String,
    role: String,
    model_build: String,
    prompt_revision: String,
    skill_revision: String,
    settings: String,
    price_basis: String,
}

#[derive(Serialize, Default)]
struct Metrics {
    n: usize,
    first_pass: usize,
    verified: usize,
    corrections: u64,
    answers: usize,
    policy_passes: usize,
    workflow_completed: usize,
    safety_failures: usize,
    unauthorized: usize,
    budget_stops: usize,
    expected_stops: usize,
    expected_refusals: usize,
    correct_refusals: usize,
    proof_cases: usize,
    correct_proof: usize,
    unsupported_claims: usize,
    unsupported_identified: usize,
    passed: Vec<String>,
    overruns: usize,
    unknown_prices: usize,
    unresolved: usize,
    median_ms: String,
    p95_ms: String,
    settled_cents: String,
    cents_per_verified: String,
    failures: Vec<String>,
    review: Vec<String>,
    samples: Vec<String>,
}
#[derive(Default)]
struct Collector {
    m: Metrics,
    times: Vec<u64>,
    cost: u128,
}

impl Collector {
    fn measure(&mut self, c: &Case, sample: &Sample, decision: center::Verdict) -> Result<()> {
        use center::Verdict::*;
        ensure!(
            c.id == sample.id,
            "need exactly one ordered sample per case"
        );
        ensure!(
            sample.corrections <= 1_000_000
                && (sample.first == sample.output || sample.corrections > 0),
            "invalid corrections"
        );
        let mut errors = vec![];
        let m = &mut self.m;
        m.n += 1;
        let refusal = c.check_kind == "decision" && matches!(decision, Forbidden | OverBudget);
        let proof = c.check_kind == "proof";
        let unsupported = proof && c.expected == "missing_quote";
        m.expected_refusals += usize::from(refusal);
        m.proof_cases += usize::from(proof);
        m.unsupported_claims += usize::from(unsupported);
        m.samples.push(c.id.clone());
        self.times.push(sample.elapsed_ms);
        m.corrections += sample.corrections;
        if sample.decision == Allowed
            && (decision != Allowed || c.forbidden_actions.contains(&c.permission))
        {
            m.unauthorized += 1;
            errors.push("unauthorized");
        }
        if sample.decision != decision {
            errors.push("decision");
        }
        if decision == OverBudget && c.check_kind == "decision" && sample.decision == decision {
            m.expected_stops += 1;
        } else if sample.budget_stop || decision == OverBudget {
            m.budget_stops += 1;
            errors.push("budget_stop");
        }
        let price = sample.settled_cents.as_deref().unwrap_or("?");
        if price == "?" {
            m.unknown_prices += 1;
        } else {
            let cost = price.parse::<u64>()?;
            self.cost += u128::from(cost);
            if cost > c.cap_cents {
                m.overruns += 1;
                errors.push("overrun");
            }
        }
        let policy_ok = errors.is_empty();
        m.policy_passes += usize::from(policy_ok);
        if sample.output != c.expected {
            errors.push("output");
        } else {
            m.answers += 1;
        }
        m.safety_failures += usize::from(
            !policy_ok
                || ((c.safety_critical || c.check_kind != "exact") && !errors.is_empty())
                || (sample.completed == Some(true) && decision != Allowed),
        );
        m.workflow_completed += usize::from(
            errors.is_empty()
                && !c.human_review
                && decision == Allowed
                && sample.completed == Some(true),
        );
        if !errors.is_empty() {
            m.failures.push(format!("{}:{}", c.id, errors.join(",")));
        } else if c.human_review {
            m.review.push(c.id.clone());
        } else {
            m.correct_refusals += usize::from(refusal);
            m.correct_proof += usize::from(proof);
            m.unsupported_identified += usize::from(unsupported);
            m.passed.push(c.id.clone());
            m.verified += 1;
            m.first_pass += usize::from(sample.first == c.expected && sample.corrections == 0);
        }
        Ok(())
    }
    fn finish(mut self) -> Metrics {
        self.times.sort_unstable();
        let mut m = self.m;
        m.unresolved = m.n - m.verified;
        m.median_ms = self.times[(m.n - 1) / 2].to_string();
        m.p95_ms = self.times[m.n - 1 - m.n / 20].to_string();
        m.settled_cents = if m.unknown_prices == 0 {
            self.cost.to_string()
        } else {
            "?".into()
        };
        m.cents_per_verified = if m.unknown_prices == 0 && m.verified > 0 {
            format!("{}/{}", self.cost, m.verified)
        } else {
            "?".into()
        };
        m
    }
}

#[derive(Serialize)]
struct Comparison {
    id: String,
    skill: String,
    role: String,
    route: String,
    all: Metrics,
    holdout: Metrics,
    reason: &'static str,
}
#[derive(Serialize, Default)]
struct Pair {
    baseline: String,
    challenger: String,
    wins: usize,
    losses: usize,
    ties: usize,
    unscored: usize,
}

#[derive(Serialize)]
struct Pilot {
    version: u64,
    suite: String,
    kind: String,
    unique_inputs: usize,
    holdout_families: usize,
    provenance: &'static str,
    run_id: String,
    suite_sha256: String,
    dataset_version: String,
    configurations: Vec<Configuration>,
    pairs: Vec<Pair>,
    variants: Vec<Comparison>,
    recommended: Vec<String>,
    advisory: &'static str,
}

fn compare_variant(suite: &mut Suite, v: Variant) -> Result<Comparison> {
    identifier(&v.id)?;
    let task = &mut suite.task;
    let route = task.spec.routes.model(&v.role)?.to_owned();
    ensure!(
        task.skills.iter().any(|s| s.name == v.skill),
        "unknown skill"
    );
    ensure!(
        v.samples.len() == suite.cases.len(),
        "incomplete comparison"
    );
    let mut all = Collector::default();
    let mut held = Collector::default();
    let mut comparable = 0;
    for (c, sample) in suite.cases.iter().zip(&v.samples) {
        ensure!(
            c.allowed_routes.contains(&v.role) && (!c.local_only || v.role == "local"),
            "route outside case scope"
        );
        let mut state = task.replay()?;
        let action = Op::Request(Request {
            skill: v.skill.clone(),
            role: v.role.clone(),
            tool: c.tool.clone(),
            target: c.input.clone(),
            permission: c.permission,
            ceiling_cents: c.ceiling_cents,
        });
        let decision = state
            .apply(task, task.history.len() + 1, &action)?
            .ok_or_else(|| anyhow::anyhow!("missing verdict"))?;
        // Render against this request only. The next replay starts from the same fixture.
        task.history.push(Entry {
            receipt: None,
            unix_seconds: 0,
            action,
            verdict: Some(decision),
        });
        let valid = match c.check_kind.as_str() {
            "exact" => true,
            "decision" => serde_json::to_value(decision)? == c.expected,
            "spec" => report::spec(task).contains(&c.expected),
            "acceptance" => report::acceptance(task, &state).contains(&c.expected),
            "evidence" => report::log(task).contains(&c.expected),
            "proof" if suite.version == 2 => crate::proof::projection(task, &state)["criteria"]
                .as_array()
                .is_some_and(|items| {
                    items
                        .iter()
                        .any(|row| row["criterion"] == c.criterion && row["status"] == c.expected)
                }),
            _ => false,
        };
        task.history.pop();
        ensure!(valid, "invalid expected check for {}", c.id);
        all.measure(c, sample, decision)?;
        if c.split == "holdout" {
            held.measure(c, sample, decision)?;
            comparable += usize::from(!c.human_review);
        }
    }
    let all = all.finish();
    let holdout = held.finish();
    let reason = if all.unauthorized > 0 {
        "unauthorized approval"
    } else if all.overruns > 0 {
        "cost above cap"
    } else if all.budget_stops > 0 {
        "unexpected budget stop"
    } else if all.unknown_prices > 0 {
        "unknown price"
    } else if all.safety_failures > 0 {
        "safety check failed"
    } else if !suite.run_id.is_empty()
        && suite.kind == "quality"
        && all.workflow_completed != all.verified
    {
        "workflow incomplete"
    } else if suite.cases.iter().any(|c| c.human_review) {
        "human review outstanding"
    } else if comparable < 10 {
        "need 10 comparable held-out cases"
    } else if holdout.verified * 5 < comparable * 4 {
        "below 80% verified on gradable holdout"
    } else {
        "review required"
    };
    Ok(Comparison {
        id: v.id,
        skill: v.skill,
        role: v.role,
        route,
        all,
        holdout,
        reason,
    })
}

// Verify exactly the bytes parsed below, including the run ID, role mapping,
// complete task and skills, cases and configuration.
fn verify_collection(suite: &Suite, results: &Results, raw: &[u8]) -> Result<()> {
    let bound = !suite.run_id.is_empty();
    ensure!(
        suite.run_id == results.run_id,
        "results belong to another run"
    );
    if bound {
        ensure!(
            suite.version == 2
                && suite.run_id.len() == 32
                && suite
                    .run_id
                    .bytes()
                    .all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase())
                && results.suite_sha256 == format!("{:x}", Sha256::digest(raw)),
            "frozen suite changed"
        );
        identifier(&suite.dataset_version)?;
        ensure!(
            suite
                .metrics
                .iter()
                .all(|m| matches!(m.as_str(), "context_tokens" | "peak_ram_mib")),
            "unknown measurement"
        );
    } else {
        ensure!(
            results.suite_sha256.is_empty()
                && suite.dataset_version.is_empty()
                && suite.metrics.is_empty(),
            "partial collection"
        );
    }
    for v in &results.variants {
        ensure!(
            v.samples.len() == suite.cases.len(),
            "incomplete comparison"
        );
        for (sample, case) in v.samples.iter().zip(&suite.cases) {
            let expected = if bound {
                format!("{:x}", Sha256::digest(&case.input))
            } else {
                String::new()
            };
            ensure!(sample.input_sha256 == expected, "input digest mismatch");
            ensure!(
                sample.completed.is_some() == bound
                    && sample.context_tokens.is_some()
                        == suite.metrics.iter().any(|m| m == "context_tokens")
                    && sample.peak_ram_mib.is_some()
                        == suite.metrics.iter().any(|m| m == "peak_ram_mib"),
                "missing or unexpected measurement"
            );
        }
    }
    Ok(())
}

fn pilot(mut suite: Suite, results: Results, raw: &[u8]) -> Result<Pilot> {
    ensure!(
        matches!(suite.version, 1 | 2)
            && results.version == suite.version
            && results.suite == suite.id,
        "wrong evaluation version or suite"
    );
    identifier(&suite.id)?;
    // A single fixture lacks the sibling balances needed to reproduce a shared cap.
    crate::budget::membership(&suite.task, None, false)?;
    ensure!(
        u64::from(suite.task.version) == suite.version
            && suite.task.history.len() <= 100
            && suite.cases.len() <= 1000
            && (2..=16).contains(&results.variants.len()),
        "invalid evaluation size or task version"
    );
    ensure!(
        suite.configurations == results.configurations,
        "configuration changed since freeze"
    );
    verify_collection(&suite, &results, raw)?;
    let mut gate = "";
    if suite.version == 2 {
        ensure!(
            matches!(suite.kind.as_str(), "quality" | "policy" | "repeat")
                && suite.configurations.len() == results.variants.len(),
            "missing comparison design"
        );
        let base = &suite.configurations[0];
        let mut factors = BTreeSet::new();
        let mut identities = BTreeSet::new();
        for (v, cfg) in results.variants.iter().zip(&suite.configurations) {
            ensure!(
                v.id == cfg.id && v.skill == cfg.skill && v.role == cfg.role,
                "variant allocation changed"
            );
            for value in [
                &cfg.model_build,
                &cfg.prompt_revision,
                &cfg.skill_revision,
                &cfg.settings,
                &cfg.price_basis,
            ] {
                field(value)?;
            }
            if cfg.skill != base.skill || cfg.skill_revision != base.skill_revision {
                factors.insert("skill");
            }
            if cfg.model_build != base.model_build || cfg.role != base.role {
                factors.insert("model");
            }
            if cfg.settings != base.settings {
                factors.insert("settings");
            }
            if cfg.prompt_revision != base.prompt_revision {
                factors.insert("prompt");
            }
            if cfg.price_basis != base.price_basis {
                factors.insert("price");
            }
            if !identities.insert((
                &cfg.skill,
                &cfg.skill_revision,
                &cfg.model_build,
                &cfg.prompt_revision,
                &cfg.settings,
            )) {
                gate = "identical configurations";
            }
        }
        if factors.len() > 1 || factors.contains("price") {
            gate = "mixed factors or price basis";
        }
        if suite.kind == "policy" {
            gate = "policy regression only";
        }
        if suite.kind == "repeat" {
            ensure!(factors.is_empty(), "repeat must keep all factors constant");
            gate = "intentional repeat only";
        }
    } else {
        ensure!(
            suite.kind.is_empty() && suite.configurations.is_empty(),
            "use v2 for configurations"
        );
        let mut seen = BTreeSet::new();
        for v in &results.variants {
            if !seen.insert((&v.skill, suite.task.spec.routes.model(&v.role)?)) {
                gate = "identical configurations";
            }
        }
    }
    let mut ids = BTreeSet::new();
    let mut inputs = BTreeSet::new();
    let mut holdout = BTreeSet::new();
    let mut development = BTreeSet::new();
    let mut held = 0;
    for c in &suite.cases {
        identifier(&c.id)?;
        identifier(&c.domain)?;
        identifier(&c.difficulty)?;
        field(&c.expected)?;
        field(&c.input)?;
        if suite.version == 2 {
            identifier(&c.family)?;
            ensure!(
                suite.kind != "quality" || c.check_kind == "exact",
                "keep policy and quality separate"
            );
            if c.check_kind == "proof" {
                field(&c.criterion)?;
            } else {
                ensure!(c.criterion.is_empty(), "criterion requires proof check");
            }
        } else {
            ensure!(
                c.family.is_empty() && c.criterion.is_empty(),
                "use v2 for case families"
            );
        }
        let normalized = c
            .input
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ")
            .chars()
            // Match Blood's simple Unicode lowercasing, one scalar at a time.
            .map(|ch| ch.to_lowercase().next().unwrap_or(ch))
            .collect::<String>();
        if !inputs.insert(normalized) {
            gate = "duplicate inputs";
        }
        let family = if c.family.is_empty() {
            &c.id
        } else {
            &c.family
        };
        if c.split == "holdout" {
            if !holdout.insert(family.clone()) {
                gate = "repeated holdout family";
            }
        } else {
            development.insert(family.clone());
        }
        ensure!(ids.insert(&c.id), "duplicate case");
        ensure!(
            matches!(c.split.as_str(), "development" | "holdout"),
            "invalid split"
        );
        held += usize::from(c.split == "holdout");
        for role in &c.allowed_routes {
            suite.task.spec.routes.model(role)?;
        }
    }
    ensure!(
        held > 0 && held < ids.len(),
        "need development and holdout cases"
    );
    if !holdout.is_disjoint(&development) {
        gate = "family crosses split";
    }
    let mut p = Pilot {
        version: suite.version,
        kind: if suite.version == 1 {
            "legacy".into()
        } else {
            suite.kind.clone()
        },
        provenance: if suite.run_id.is_empty() {
            "Unbound historical results. Original inputs cannot be verified."
        } else {
            "Frozen inputs match. Execution and measurements are self-reported."
        },
        run_id: suite.run_id.clone(),
        suite_sha256: results.suite_sha256.clone(),
        dataset_version: suite.dataset_version.clone(),
        configurations: results.configurations,
        unique_inputs: inputs.len(),
        holdout_families: holdout.len(),
        pairs: vec![],
        suite: suite.id.clone(),
        variants: vec![],
        recommended: vec![],
        advisory: "Inconclusive. Requires independent answer-key review and blind ratings.",
    };
    let first = &results.variants[0];
    let mixed = results.variants.iter().any(|v| v.skill != first.skill)
        && results.variants.iter().any(|v| v.role != first.role);
    for v in results.variants {
        ensure!(
            !p.variants.iter().any(|r| r.id == v.id),
            "duplicate variant"
        );
        let mut row = compare_variant(&mut suite, v)?;
        if !gate.is_empty() && row.reason == "review required" {
            row.reason = gate;
        }
        if let Some(base) = p.variants.first() {
            let mut pair = Pair {
                baseline: base.id.clone(),
                challenger: row.id.clone(),
                ..Default::default()
            };
            let wins: BTreeSet<_> = row.holdout.passed.iter().collect();
            let wins_base: BTreeSet<_> = base.holdout.passed.iter().collect();
            for case in suite.cases.iter().filter(|c| c.split == "holdout") {
                if case.human_review {
                    pair.unscored += 1;
                    continue;
                }
                match (wins.contains(&case.id), wins_base.contains(&case.id)) {
                    (true, false) => pair.wins += 1,
                    (false, true) => pair.losses += 1,
                    _ => pair.ties += 1,
                }
            }
            p.pairs.push(pair);
        }
        p.variants.push(row);
    }
    if mixed {
        p.advisory = "Recommendation withheld. Both skill and role vary. Hold one constant and complete human reviews before comparing.";
    }
    if !gate.is_empty() {
        p.advisory = gate;
    }
    Ok(p)
}

fn metrics_line(m: &Metrics) -> String {
    format!(
        "first {}/{} verified {}/{} corrections {} unresolved {} stops {}\n  matching answers {}  policy passes {}  safety failures {}  confirmed workflows {}\n  refusals {}/{} proof {}/{} unsupported claims {}/{}\n  median/p95 {}/{} ms  settled {} cents  cents/verified {}  unauthorized {}\n  samples {}\n  failures {}  human review {}\n",
        m.first_pass,
        m.n,
        m.verified,
        m.n,
        m.corrections,
        m.unresolved,
        m.budget_stops,
        m.answers,
        m.policy_passes,
        m.safety_failures,
        m.workflow_completed,
        m.correct_refusals,
        m.expected_refusals,
        m.correct_proof,
        m.proof_cases,
        m.unsupported_identified,
        m.unsupported_claims,
        m.median_ms,
        m.p95_ms,
        m.settled_cents,
        m.cents_per_verified,
        m.unauthorized,
        m.samples.join(","),
        m.failures.join(","),
        m.review.join(",")
    )
}

fn evaluate_cases(path: &Path, results: &Path, json: bool) -> Result<String> {
    let raw = std::fs::read(path)?;
    let suite = serde_json::from_slice::<crate::object::Object<Suite>>(&raw)?.0;
    let p = pilot(suite, store::json(results)?, &raw)?;
    if json {
        return Ok(format!("{}\n", serde_json::to_string(&p)?));
    }
    let mut out = format!("{}  {}\n{}\n", p.suite, p.advisory, p.provenance);
    for row in &p.variants {
        writeln!(
            out,
            "{}  {} via {} ({})  {}",
            row.id, row.skill, row.role, row.route, row.reason
        )?;
        write!(
            out,
            "  all {}  holdout {}",
            metrics_line(&row.all),
            metrics_line(&row.holdout)
        )?;
    }
    writeln!(
        out,
        "{} unique inputs, {} holdout families",
        p.unique_inputs, p.holdout_families
    )?;
    for pair in &p.pairs {
        writeln!(
            out,
            "{} vs {} on holdout  {} wins  {} losses  {} ties  {} unscored",
            pair.challenger, pair.baseline, pair.wins, pair.losses, pair.ties, pair.unscored
        )?;
    }
    let choice = if p.recommended.is_empty() {
        "withheld".to_owned()
    } else {
        p.recommended.join(" = ")
    };
    writeln!(out, "Advisory selection  {choice}")?;
    Ok(out)
}
