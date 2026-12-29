use crate::dispatch;
use anyhow::{Result, bail, ensure};
use std::io::{self, BufRead, Read, Write};

const BANNER: &str = "CENTER   i inbox   t ID task   r ID EVENT review, r refresh   f TEXT search   q quit\n         e ID evidence   v ID checks   c ID costs   s ID skills   o ID outcomes\n";

fn prompt(text: &str) -> Result<String> {
    print!("{text}");
    io::stdout().flush()?;
    let mut line = String::new();
    if io::stdin().lock().take(8194).read_line(&mut line)? == 0 {
        return Ok("quit".into());
    }
    ensure!(line.len() <= 8193, "line too long");
    Ok(line.trim().to_string())
}

fn ticket(id: &str, event: &str) -> Result<(String, String, String, String)> {
    let store = crate::Store::open(true)?;
    let t = store.load(id)?;
    let mut state = t.replay()?;
    state.limit = crate::budget::group_limit(&store, &t)?;
    ensure!(
        state.pending.contains_key(&event.parse::<usize>()?),
        "request is not pending"
    );
    let a = ["review-row".to_owned(), id.to_owned(), event.to_owned()];
    let text = crate::review::explain(&t, &state, &a, false)?;
    let revision = t.history.len().to_string();
    let balance = state.available(&t).to_string();
    let (stamp, source) = crate::budget::funding(&store, &t)?;
    Ok((
        format!(
            "Revision {revision} available {balance} cents\n{source}\n{}\n{text}",
            t.spec.goal
        ),
        revision,
        balance,
        stamp,
    ))
}

fn page(line: &str) -> Result<String> {
    let a: Vec<_> = line.split_whitespace().collect();
    let words = |parts: &[&str]| parts.iter().map(|s| s.to_string()).collect::<Vec<_>>();
    match a.as_slice() {
        ["r", id, event] => {
            let (review, revision, balance, stamp) = ticket(id, event)?;
            print!("{review}");
            let confirm = prompt("Type APPROVE or REJECT to decide, anything else defers > ")?;
            if !matches!(confirm.as_str(), "APPROVE" | "REJECT") {
                return Ok("Deferred\n".into());
            }
            let reason = prompt("Reason > ")?;
            if reason.is_empty() || reason == "quit" {
                return Ok("Deferred\n".into());
            }
            Ok(dispatch(&words(&[
                "--at",
                &revision,
                "--balance",
                &balance,
                "--funding",
                &stamp,
                &confirm.to_ascii_lowercase(),
                id,
                event,
                &reason,
            ]))?
            .1)
        }
        ["i", ..] => Ok(dispatch(&words(&["inbox"]))?.1),
        ["f", _, ..] => Ok(dispatch(&words(&["search", line[1..].trim()]))?.1),
        ["o", id] => Ok(dispatch(&words(&["outcomes", "latest", id]))?.1),
        [cmd, id] => {
            let verb = match *cmd {
                "t" => "show",
                "s" => "skills",
                "v" => "verify",
                "c" => "costs",
                "e" => "log",
                _ => bail!("unknown view"),
            };
            Ok(dispatch(&words(&[verb, id]))?.1)
        }
        _ => Ok("Unknown view. Use i for inbox or q to quit.\n".into()),
    }
}

pub fn run() -> Result<(u8, String)> {
    print!("{BANNER}{}", dispatch(&["inbox".into()])?.1);
    let mut focus = String::new();
    loop {
        let mut line = prompt("center > ")?;
        if line == "r" && !focus.is_empty() {
            line.clone_from(&focus);
        }
        if matches!(
            line.split_whitespace().collect::<Vec<_>>().as_slice(),
            ["r", _, _]
        ) {
            focus.clone_from(&line);
        }
        if matches!(line.as_str(), "quit" | "q") {
            break;
        }
        if !line.is_empty() {
            match page(&line) {
                Ok(text) => print!("{text}"),
                Err(e) => println!("Review stopped  {e}"),
            }
        }
    }
    Ok((0, String::new()))
}
