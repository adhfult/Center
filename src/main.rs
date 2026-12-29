mod model;
mod report;
mod store;

use anyhow::{Context, Result, bail};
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
            stars: stars.parse()?,
            feedback: feedback.clone(),
        }),
        ("resume", []) => Op::Resume,
        _ => bail!("invalid command or arguments\n{HELP}"),
    })
}

fn run() -> Result<u8> {
    let args: Vec<_> = env::args().skip(1).collect();
    if args.is_empty() || matches!(args[0].as_str(), "help" | "--help" | "-h") {
        println!("{HELP}");
        return Ok(0);
    }
    if let [cmd, file, pack, rest @ ..] = &args[..]
        && cmd == "new"
    {
        let task = Task {
            version: 1,
            spec: store::json(Path::new(file))?,
            skills: std::iter::once(pack)
                .chain(rest)
                .map(|s| store::json(Path::new(s)))
                .collect::<Result<_>>()?,
            history: vec![],
        };
        let state = task.replay()?;
        Store::open()?.save(&task, true)?;
        println!("{}", report::summary(&task, &state));
        return Ok(0);
    }
    let store = Store::open()?;
    if args == ["list"] {
        let names = store.list()?;
        if names.is_empty() {
            println!("No tasks. Use center new TASK.json SKILL.json");
        }
        for name in names {
            let t = store.load(&name)?;
            println!("{}", report::summary(&t, &t.replay()?));
        }
        return Ok(0);
    }
    let [cmd, id, tail @ ..] = &args[..] else {
        bail!("{HELP}")
    };
    let mut task = store.load(id)?;
    let mut state = task.replay().context("validate history")?;
    match (cmd.as_str(), tail) {
        ("show", []) => println!("{}", report::details(&task, &state)),
        ("log", []) => print!("{}", report::log(&task)),
        ("inspect", []) => println!("{}", serde_json::to_string_pretty(&task)?),
        ("route", [role]) => println!("{}", task.spec.routes.model(role)?),
        ("handoff", [path]) => {
            report::export(&task, &state, Path::new(path))?;
            println!("Wrote SPEC.md, EVIDENCE.md and ACCEPTANCE.md in {path}");
        }
        _ => {
            let action = action(&task, cmd, tail)?;
            let seq = task.history.len() + 1;
            let verdict = state.apply(&task, seq, &action)?;
            let unix_seconds = SystemTime::now().duration_since(UNIX_EPOCH)?.as_secs();
            task.history.push(Entry {
                unix_seconds,
                action,
                verdict,
            });
            store.save(&task, false)?;
            print!("event #{seq}  ");
            if let Some(v) = verdict {
                println!("{v:?}");
            }
            println!("{}", report::details(&task, &state));
            return Ok(match verdict {
                Some(Verdict::Pending) => 2,
                Some(Verdict::Forbidden | Verdict::OverBudget) => 3,
                _ => 0,
            });
        }
    }
    Ok(0)
}

fn main() -> ExitCode {
    match run() {
        Ok(code) => ExitCode::from(code),
        Err(e) => {
            eprintln!("center: {e:#}");
            ExitCode::FAILURE
        }
    }
}
