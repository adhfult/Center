//! Read-only offline comparisons and cumulative, operator-reported snapshots.
use crate::{
    model::*,
    report,
    store::{self, Store},
};
use anyhow::{Result, bail, ensure};
use serde::{Deserialize, Serialize};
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
        ensure!(
            !x.trim().is_empty() && x.len() <= 8192 && !x.contains(char::is_control),
            "invalid text"
        );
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
    let mut chosen = None;
    let mut observed = false;
    for (i, e) in t.history.iter().enumerate() {
        let (label, revenue, direct, minutes, elapsed, stars) = match &e.action {
            Op::Outcome(o)
                if o.status == Status::Shipped
                    && !observed
                    && matches!(point, "ship" | "latest") =>
            {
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
                observed = true;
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
        let net = i128::from(revenue) - i128::from(s.spent) - i128::from(direct);
        chosen = Some(Observation {
            id: t.spec.id.clone(),
            event: (i + 1).to_string(),
            point: label.to_owned(),
            revenue_cents: revenue.to_string(),
            settled_cents: s.spent.to_string(),
            direct_cents: direct.to_string(),
            net_cents: net.to_string(),
            minutes,
            elapsed_days: elapsed,
            stars: stars.to_string(),
        });
    }
    Ok(chosen)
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
    // A cohort is bounded by argv length. i128 comfortably holds all sums and * 60.
    let (mut total, mut net, mut mins) = (0_i128, 0_i128, 0_i128);
    for id in ids {
        ensure!(seen.insert(id), "duplicate task in cohort");
        let t = store.load(id)?;
        let Some(row) = observation(&t, &t.replay()?, point)? else {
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
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Suite {
    version: u64,
    id: String,
    #[serde(deserialize_with = "crate::object::one")]
    task: Task,
    #[serde(deserialize_with = "crate::object::many")]
    cases: Vec<Case>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Sample {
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
    version: u64,
    suite: String,
    #[serde(deserialize_with = "crate::object::many")]
    variants: Vec<Variant>,
}

#[derive(Serialize, Default)]
struct Metrics {
    n: usize,
    first_pass: usize,
    verified: usize,
    corrections: u64,
    unauthorized: usize,
    budget_stops: usize,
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
        if sample.budget_stop || decision == OverBudget {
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
        if sample.output != c.expected {
            errors.push("output");
        }
        if !errors.is_empty() {
            m.failures.push(format!("{}:{}", c.id, errors.join(",")));
        } else if c.human_review {
            m.review.push(c.id.clone());
        } else {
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
#[derive(Serialize)]
struct Pilot {
    version: u64,
    suite: String,
    variants: Vec<Comparison>,
    recommended: Vec<String>,
    advisory: &'static str,
}

fn compare_variant(suite: &mut Suite, v: Variant) -> Result<Comparison> {
    identifier(&v.id)?;
    let task = &mut suite.task;
    let route = task.spec.routes.model(&v.role)?.to_owned();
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
    } else if all.unknown_prices > 0 {
        "unknown price"
    } else if suite.cases.iter().any(|c| c.human_review) {
        "human review outstanding"
    } else if comparable < 10 {
        "need 10 comparable held-out cases"
    } else if holdout.verified * 5 < comparable * 4 {
        "below 80% verified on gradable holdout"
    } else {
        "eligible"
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

fn pilot(mut suite: Suite, results: Results) -> Result<Pilot> {
    ensure!(
        suite.version == 1 && results.version == 1 && results.suite == suite.id,
        "wrong evaluation version or suite"
    );
    identifier(&suite.id)?;
    ensure!(
        suite.task.version == 1
            && suite.task.history.len() <= 100
            && suite.cases.len() <= 1000
            && (2..=16).contains(&results.variants.len()),
        "invalid evaluation size or task version"
    );
    let mut ids = BTreeSet::new();
    let mut held = 0;
    for c in &suite.cases {
        identifier(&c.id)?;
        identifier(&c.domain)?;
        identifier(&c.difficulty)?;
        ensure!(
            !c.expected.trim().is_empty()
                && c.expected.len() <= 8192
                && !c.expected.contains(char::is_control),
            "invalid expected output"
        );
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
    let mut p = Pilot {
        version: 1,
        suite: suite.id.clone(),
        variants: vec![],
        recommended: vec![],
        advisory: "Pilot only. Need two eligible variants. Compare held-out verification, then first pass, then lower cost. Review failures before any promotion.",
    };
    let mut best = None;
    let mut eligible = 0;
    let first = &results.variants[0];
    let mixed = results.variants.iter().any(|v| v.skill != first.skill)
        && results.variants.iter().any(|v| v.role != first.role);
    for v in results.variants {
        ensure!(
            !p.variants.iter().any(|r| r.id == v.id),
            "duplicate variant"
        );
        let row = compare_variant(&mut suite, v)?;
        if row.reason == "eligible" {
            eligible += 1;
            let h = &row.holdout;
            let score = (
                h.verified,
                h.first_pass,
                std::cmp::Reverse(h.settled_cents.parse::<u128>()?),
            );
            if best.is_none_or(|b| score > b) {
                best = Some(score);
                p.recommended.clear();
            }
            if best == Some(score) {
                p.recommended.push(row.id.clone());
            }
        }
        p.variants.push(row);
    }
    if mixed {
        p.advisory = "Recommendation withheld. Both skill and role vary. Hold one constant and complete human reviews before comparing.";
    }
    if eligible < 2 || mixed {
        p.recommended.clear();
    }
    Ok(p)
}

fn metrics_line(m: &Metrics) -> String {
    format!(
        "first {}/{} verified {}/{} corrections {} unresolved {} stops {}\n  median/p95 {}/{} ms  settled {} cents  cents/verified {}  unauthorized {}\n  samples {}\n  failures {}  human review {}\n",
        m.first_pass,
        m.n,
        m.verified,
        m.n,
        m.corrections,
        m.unresolved,
        m.budget_stops,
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
    let p = pilot(store::json(path)?, store::json(results)?)?;
    if json {
        return Ok(format!("{}\n", serde_json::to_string(&p)?));
    }
    let mut out = format!("{}  {}\n", p.suite, p.advisory);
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
    let choice = if p.recommended.is_empty() {
        "withheld".to_owned()
    } else {
        p.recommended.join(" = ")
    };
    writeln!(out, "Advisory selection  {choice}")?;
    Ok(out)
}
