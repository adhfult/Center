use crate::{
    budget::{self, Envelope},
    model::*,
    report,
    store::{self, Store},
};
use anyhow::{Result, ensure};
use serde::{Deserialize, Serialize};
use std::{
    fmt::Write,
    fs::{self, File},
    path::Path,
};

#[derive(Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
struct Inventory {
    version: u32,
    ids: Vec<String>,
    revisions: Vec<usize>,
    #[serde(deserialize_with = "crate::object::many")]
    envelopes: Vec<Envelope>,
}

fn upgrade(t: &mut Task) -> Result<()> {
    if t.version == 2 {
        return Ok(());
    }
    let old = t.replay()?;
    let project = |t: &Task, s: &State| {
        (
            report::details(t, s),
            report::spec(t),
            report::log(t),
            report::acceptance(t, s),
        )
    };
    let before = project(t, &old);
    let mut s = State::default();
    for i in 0..t.history.len() {
        s.apply(t, i + 1, &t.history[i].action)?;
        t.history[i].receipt = Some(Receipt {
            operation_id: format!("event-{}", i + 1),
            rule: s.rule.clone(),
            limit_cents: None,
        });
    }
    t.version = 2;
    ensure!(
        before == project(t, &t.replay()?),
        "migration changed task projection"
    );
    Ok(())
}

fn examine(store: &Store, id: &str, migrate: bool, now: u64) -> Result<String> {
    let mut t = store.load(id)?;
    budget::group_limit(store, &t)?;
    let old = t.version;
    if migrate {
        upgrade(&mut t)?;
    }
    let s = t.replay()?;
    let mut out = format!(
        "{id} v{old} -> v{} events {} pending {} holds {} incidents {}\n",
        t.version,
        t.history.len(),
        s.pending.len(),
        s.holds.len(),
        s.incidents.len()
    );
    for e in &t.history {
        if let Op::Approve { id: request, .. } = e.action
            && s.holds.contains_key(&request)
            && now.saturating_sub(e.unix_seconds) >= 86400
        {
            writeln!(out, "REVIEW {id} hold #{request}")?;
        }
    }
    Ok(out)
}

pub fn run(store: &Store, a: &[String], now: u64) -> Result<(u8, String)> {
    let migrate = a[0] == "migrate";
    let restore = a[0] == "restore";
    if a[0] == "doctor" || (migrate && a.len() == 2 && a[1] == "--preview") {
        ensure!(migrate || a.len() == 1, "doctor takes no arguments");
        let mut out = String::new();
        let mut code = 0;
        for id in store.list()? {
            match examine(store, &id, migrate, now) {
                Ok(line) => out.push_str(&line),
                Err(e) => {
                    code = 1;
                    writeln!(out, "INVALID {id:?} {e:?}", id = id, e = e.to_string())?;
                }
            }
        }
        if budget::envelope(store, &["envelope".into()]).is_err() {
            code = 1;
            out.push_str("INVALID envelope ledger\n");
        }
        if code == 0 {
            out.push_str("OK\n");
        }
        return Ok((code, out));
    }
    ensure!(
        a.len() == if restore { 3 } else { 2 },
        "expected fresh destination"
    );
    let dest = Path::new(a.last().unwrap());
    ensure!(
        !dest.as_os_str().is_empty() && !dest.try_exists()? && !dest.is_symlink(),
        "destination exists or is invalid"
    );
    let ids = store.list()?;
    let envelopes = budget::groups(store)?;
    for g in &envelopes {
        budget::group_free(store, g)?;
    }
    let revisions = ids
        .iter()
        .map(|id| Ok(store.load(id)?.history.len()))
        .collect::<Result<Vec<_>>>()?;
    let inventory = Inventory {
        revisions,
        version: 1,
        ids,
        envelopes,
    };
    if restore {
        let marker = store.dir.join(".inventory");
        ensure!(marker.symlink_metadata()?.is_file(), "missing inventory");
        ensure!(
            store::json::<Inventory>(&marker)? == inventory,
            "backup inventory mismatch"
        );
    }
    let parent = dest
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .unwrap_or(Path::new("."));
    let stage = tempfile::Builder::new()
        .permissions(std::os::unix::fs::PermissionsExt::from_mode(0o700))
        .prefix(".center-copy-")
        .tempdir_in(parent)?;
    {
        let target = Store::at(stage.path().into())?;
        for id in &inventory.ids {
            let mut t = store.load(id)?;
            t.replay()?;
            budget::group_limit(store, &t)?;
            if migrate {
                upgrade(&mut t)?;
            }
            target.save(&t, true)?;
            let copy = target.load(id)?;
            copy.replay()?;
            ensure!(
                serde_json::to_vec(&copy)? == serde_json::to_vec(&t)?,
                "copy verification failed"
            );
        }
        if !inventory.envelopes.is_empty() {
            budget::save_json(&target, ".envelopes", &inventory.envelopes)?;
        }
        if a[0] == "backup" {
            budget::save_json(&target, ".inventory", &inventory)?;
        }
    }
    fs::rename(stage.path(), dest)?;
    File::open(parent)?.sync_all()?;
    Ok((
        0,
        format!(
            "Verified {} tasks in {}\n",
            inventory.ids.len(),
            dest.display()
        ),
    ))
}
