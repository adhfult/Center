mod budget;
mod desk;
mod insights;
mod intake;
mod ledger;
mod model;
mod object;
mod proof;
mod recovery;
mod report;
mod review;
mod store;

use anyhow::{Context, Result, bail, ensure};
use center::Verdict;
use model::*;
use serde::de::DeserializeOwned;
use std::{
    env,
    path::Path,
    process::ExitCode,
    time::{SystemTime, UNIX_EPOCH},
};
use store::Store;

const HELP: &str = "center — offline task control
  center list
  center new TASK.json SKILL.json [SKILL.json ...]
  center summary --json
  center show|log|inspect ID
  center route ID ROLE
  center request ID SKILL ROLE TOOL PERMISSION TARGET [MAX_CENTS]
  center approve|reject ID REQUEST_NUMBER REASON
  center settle ID REQUEST_NUMBER ACTUAL_CENTS
  center evidence ID KIND REFERENCE DETAIL
  center outcome ID STATUS REVENUE_CENTS MINUTES STARS FEEDBACK
  center resume ID
  center handoff ID NEW_DIRECTORY

ROLE         triage, coding, red_team, local
PERMISSION   read, write, delete, send, spend, publish
KIND         source, quote, file, test_pass, test_fail, decision
STATUS       shipped, killed, parked
STARS        0 to 5
CENTER_DIR defaults to .center in the current directory.
Exit 0 recorded/success, 2 pending, 3 denied, 1 error. No tool is executed.";

fn word<T: DeserializeOwned>(s: &str) -> Result<T> {
    Ok(serde_json::from_value(serde_json::Value::String(
        s.to_owned(),
    ))?)
}

fn action(task: &Task, cmd: &str, args: &[String]) -> Result<Op> {
    Ok(match (cmd, args) {
        ("request", [skill, role, tool, p, target, cost @ ..]) if cost.len() <= 1 => {
            Op::Request(Request {
                skill: skill.clone(),
                role: role.clone(),
                tool: tool.clone(),
                permission: word(p)?,
                target: target.clone(),
                ceiling_cents: cost
                    .first()
                    .map(|v| v.parse())
                    .transpose()?
                    .unwrap_or(task.skill(skill)?.cost_estimate_cents),
            })
        }
        ("approve", [id, reason]) => Op::Approve {
            id: id.parse()?,
            reason: reason.clone(),
        },
        ("reject", [id, reason]) => Op::Reject {
            id: id.parse()?,
            reason: reason.clone(),
        },
        ("settle", [id, cost]) => Op::Settle {
            id: id.parse()?,
            actual_cents: cost.parse()?,
        },
        ("evidence", [kind, reference, detail]) => Op::Evidence {
            kind: word(kind)?,
            reference: reference.clone(),
            detail: detail.clone(),
        },
        ("outcome", [status, revenue, minutes, stars, feedback]) => Op::Outcome(Outcome {
            status: word(status)?,
            revenue_cents: revenue.parse()?,
            minutes: minutes.parse()?,
            stars: {
                let rating = stars.parse()?;
                ensure!(rating <= 5, "rating must be 0 to 5 stars");
                rating
            },
            feedback: feedback.clone(),
        }),
        ("resume", []) => Op::Resume {},
        _ => bail!("invalid command or arguments\n{HELP}"),
    })
}

const MORE: &str = r#"
Review     inbox [--needs N,N] [--sort oldest|newest] [--task ID] [--permission P]
           [--min-age SECONDS] [--min-cents N] [--max-cents N]
           search TEXT [--kind KIND] [--label LABEL] [--task ID]    desk
           explain ID EVENT    preview ID SKILL ROLE TOOL PERMISSION TARGET [MAX]
           Append --json to inbox, search, explain or preview for structured results.
Intake     init [--template TEMPLATE ID | --json INPUT] NEW_DIR
           validate TASK.json SKILL.json ...    pack diff OLD NEW
           pack import FILE NEW_DIR    repeat ID NEW_ID NEW_DIR
Receipts   [--op KEY] [--at REVISION] [--balance CENTS] [--funding HASH] EVENT ...    inspect ID
           expire|supersede ID REQUEST REASON
Evidence   proof ID source|quote|artifact|claim|check|decision|waive|correct|flag|resolve_flag ...
           verify ID [--strict] [--json]
           handoff ID DIR|--preview [--shareable|--private] [--since EVENT] [--deterministic]
Accounts   costs ID [UNITS UNIT_CENTS]    envelope [NAME CAP_CENTS TASK ...]
           envelope-checked NAME CAP_CENTS ID:REVISION:HELD:SPENT:CAP ...
           envelope-status [--json]
           incident|resolve|receipt|refund ID REQUEST CENTS DETAIL
           loss ID REQUEST ACTUAL_CENTS EVIDENCE REASON
           usage ID REQUEST INPUT_TOKENS OUTPUT_TOKENS COMPUTE_MS PRICE_VERSION MICROCENTS
Insights   evaluate CASES RESULTS [--json]    outcomes ship|7d|30d|latest ID ... [--json]
           observe ID POINT REVENUE_CENTS DIRECT_CENTS MINUTES|? DAYS STARS FEEDBACK
           stop ID parked|killed REASON REVISIT
Recovery   doctor    migrate --preview|NEW_DIR    backup NEW_DIR    restore BACKUP NEW_DIR
"#;
fn code(v: Option<Verdict>) -> u8 {
    match v {
        Some(Verdict::Pending) => 2,
        Some(Verdict::Forbidden | Verdict::OverBudget) => 3,
        _ => 0,
    }
}

fn dispatch(raw: &[String]) -> Result<(u8, String)> {
    if raw.is_empty() || matches!(raw[0].as_str(), "help" | "--help" | "-h") {
        return Ok((0, format!("{HELP}\n{MORE}")));
    }
    if raw[0] == "init" {
        return intake::init(raw);
    }
    let mut a = raw;
    let mut key = None;
    let mut rev = None;
    let mut balance = None;
    let mut stamp = None;
    while let [flag, v, rest @ ..] = a {
        match flag.as_str() {
            "--op" if key.is_none() => {
                identifier(v)?;
                key = Some(v.as_str());
            }
            "--at" if rev.is_none() => rev = Some(v.parse::<usize>()?),
            "--funding" if stamp.is_none() => stamp = Some(v.as_str()),
            "--balance" if balance.is_none() => balance = Some(v.parse::<u64>()?),
            _ => break,
        }
        a = rest;
    }
    let verb = a.first().context("missing command")?.as_str();
    ensure!(
        raw.len() == a.len()
            || matches!(
                verb,
                "request"
                    | "approve"
                    | "reject"
                    | "settle"
                    | "evidence"
                    | "outcome"
                    | "resume"
                    | "proof"
                    | "expire"
                    | "supersede"
                    | "usage"
                    | "incident"
                    | "loss"
                    | "resolve"
                    | "refund"
                    | "receipt"
                    | "observe"
                    | "stop"
            ),
        "prefix flags require a task event"
    );
    let store = if verb == "restore" {
        ensure!(
            a.len() == 3 && Path::new(&a[1]).is_dir(),
            "expected backup and fresh destination"
        );
        Store::at((&a[1]).into())?
    } else {
        Store::open(matches!(verb, "doctor" | "backup" | "migrate"))?
    };
    if !matches!(
        verb,
        "backup" | "migrate" | "restore" | "envelope-status" | "inspect"
    ) {
        ledger::recover(&store)?;
    }
    let now = SystemTime::now().duration_since(UNIX_EPOCH)?.as_secs();
    let json = matches!(verb, "summary" | "inbox" | "search" | "explain" | "preview")
        && a.last().is_some_and(|v| v == "--json");
    if json {
        a = &a[..a.len() - 1];
    }
    match verb {
        "new" => {
            ensure!(a.len() >= 3, "provide a task and at least one pack");
            let task = Task {
                version: 2,
                spec: store::json(Path::new(&a[1]))?,
                skills: a[2..]
                    .iter()
                    .map(|p| store::json(Path::new(p)))
                    .collect::<Result<_>>()?,
                enrollment: None,
                history: vec![],
            };
            let state = task.replay()?;
            ensure!(
                !budget::groups(&store)?
                    .iter()
                    .any(|g| g.members.contains(&task.spec.id)),
                "task ID reserved by a shared budget, restore its history"
            );
            store.save(&task, true)?;
            return Ok((0, format!("{}\n", report::summary(&task, &state))));
        }
        "list" if a.len() == 1 => {
            let mut rows = vec![];
            let mut projection = budget::Projection::new(&store)?;
            for name in projection.ids(&store)? {
                let (t, state) = projection.take(&store, &name)?;
                rows.push(report::summary(&t, &state));
            }
            if rows.is_empty() {
                rows.push("No tasks. Use center new TASK.json SKILL.json".into());
            }
            return Ok((0, format!("{}\n", rows.join("\n"))));
        }
        "summary" if json && a.len() == 1 => return review::inbox(&store, a, true, now),
        "summary" => bail!("use summary --json"),
        "inbox" | "search" => return review::inbox(&store, a, json, now),
        "envelope-status" => {
            ensure!(
                a.len() == 1 || (a.len() == 2 && a[1] == "--json"),
                "envelope-status [--json]"
            );
            return Ok((0, ledger::status(&store, a.len() == 2)?));
        }
        "envelope" | "envelope-checked" => return Ok((0, budget::envelope(&store, a)?)),
        "doctor" | "backup" | "restore" | "migrate" => return recovery::run(&store, a, now),
        "pack" | "validate" | "repeat" => return intake::run(a, &store),
        "evaluate" | "outcomes" => return insights::run(a, &store),
        _ => (),
    }
    let [_, id, tail @ ..] = a else {
        bail!("missing task ID")
    };
    let mut task = store.load(id)?;
    let mut state = task.replay().context("validate history")?;
    if verb != "inspect" {
        state.limit = budget::group_limit(&store, &task)?;
    }

    let output = match (verb, tail) {
        ("show", []) => format!("{}\n", report::details(&task, &state)),
        ("skills", []) => report::spec(&task),
        ("log", []) => report::log(&task),
        ("inspect", []) => format!("{}\n", serde_json::to_string_pretty(&task)?),
        ("route", [role]) => format!("{}\n", task.spec.routes.model(role)?),
        ("handoff", [path]) if task.version == 1 && !path.starts_with('-') => {
            report::export(&task, &state, Path::new(path))?;
            format!("Wrote SPEC.md, EVIDENCE.md and ACCEPTANCE.md in {path}\n")
        }
        ("review-row", [number]) => {
            ensure!(
                state.pending.contains_key(&number.parse::<usize>()?),
                "request is not pending"
            );
            let (stamp, source) = budget::funding(&store, &task)?;
            format!(
                "Revision {} available {} cents\n{source}\n--funding {stamp}\n{}\n{}",
                task.history.len(),
                state.available(&task),
                task.spec.goal,
                review::explain(&task, &state, a, false)?
            )
        }
        ("preview" | "explain", _) => review::explain(&task, &state, a, json)?,
        ("costs", _) => budget::costs(&task, &state, a, now)?,
        ("handoff" | "packet" | "verify", _) => return proof::report(&task, &state, a),
        _ => {
            let op = match verb {
                "proof" => proof::command(&task, a)?,
                "expire" | "supersede" | "usage" | "incident" | "resolve" | "loss" | "refund"
                | "receipt" | "observe" | "stop" => Op::Record {
                    kind: verb.into(),
                    args: tail.to_vec(),
                },
                _ => action(&task, verb, tail)?,
            };
            if let Some(k) = key {
                ensure!(
                    task.version == 2 && !k.starts_with("event-"),
                    "v2 and a non-reserved operation ID required"
                );
                for (i, e) in task.history.iter().enumerate() {
                    if let Some(r) = &e.receipt
                        && r.operation_id == k
                    {
                        ensure!(
                            serde_json::to_value(&op)? == serde_json::to_value(&e.action)?,
                            "operation ID payload conflict"
                        );
                        return Ok((
                            code(e.verdict),
                            format!("receipt {k} event #{} {}\n", i + 1, r.rule),
                        ));
                    }
                }
            }
            if let Some(b) = balance {
                ensure!(state.available(&task) == b, "balance changed, review again");
            }
            if let Some(n) = rev {
                ensure!(n == task.history.len(), "stale revision, review again");
            }
            if let Some(expected) = stamp {
                ensure!(
                    budget::funding(&store, &task)?.0 == expected,
                    "funding changed, review again"
                );
            } else if state.limit.is_some()
                && (rev.is_some() || balance.is_some())
                && matches!(&op, Op::Approve { .. } | Op::Reject { .. })
            {
                bail!("shared budget requires --funding, review again");
            }
            if matches!(&op, Op::Request(r) if r.ceiling_cents > 0)
                || matches!(&op, Op::Approve {id,..} if state.pending.get(id).is_some_and(|r| r.ceiling_cents>0))
            {
                budget::guard_funding(&store, &task, &state)?;
            }
            let seq = task.history.len() + 1;
            let verdict = state.apply(&task, seq, &op)?;
            let receipt = (task.version == 2).then(|| Receipt {
                operation_id: key.map_or_else(|| format!("event-{seq}"), String::from),
                limit_cents: state.limit,
                rule: state.rule.clone(),
            });
            task.history.push(Entry {
                unix_seconds: now,
                action: op,
                verdict,
                receipt,
            });
            ledger::append(&store, &task, state.limit.is_some())?;
            if let Some(k) = key {
                return Ok((
                    code(verdict),
                    format!("receipt {k} event #{seq} {}\n", state.rule),
                ));
            }
            if state.limit.is_some() {
                state.limit = budget::group_limit(&store, &task)?;
            }
            let tag = verdict.map_or(String::new(), |v| format!("{v:?}\n"));
            return Ok((
                code(verdict),
                format!("event #{seq}  {tag}{}\n", report::details(&task, &state)),
            ));
        }
    };
    Ok((0, output))
}

fn main() -> ExitCode {
    let args: Vec<_> = env::args().skip(1).collect();
    let result = if args == ["desk"] {
        desk::run()
    } else {
        dispatch(&args)
    };
    match result {
        Ok((code, text)) => {
            print!("{text}");
            ExitCode::from(code)
        }
        Err(e) => {
            eprintln!("center: {e:#}");
            ExitCode::FAILURE
        }
    }
}
