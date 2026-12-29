//! The durable .envelopes replacement commits a group change. Until its
//! children are installed it also contains every byte needed for redo.
use crate::{
    budget::{self, Envelope},
    model::Task,
    store::Store,
};
use anyhow::{Context, Result, ensure};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::fmt::Write;

#[derive(Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Head {
    pub revision: usize,
    pub sha256: String,
}

#[derive(Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Pending {
    index: usize,
    before: String,
    body: String,
}

pub fn digest(raw: &[u8]) -> String {
    format!("{:x}", Sha256::digest(raw))
}

pub fn head(t: &Task, raw: &[u8]) -> Head {
    Head {
        revision: t.history.len(),
        sha256: digest(raw),
    }
}

pub fn check_head(g: &Envelope, i: usize, t: &Task, raw: &[u8]) -> Result<()> {
    if let Some(expected) = g.heads.get(i) {
        ensure!(
            *expected == head(t, raw),
            "shared budget {} member {} expected revision {}, found {} with different contents. Run envelope-status",
            g.name,
            g.members[i],
            expected.revision,
            t.history.len()
        );
    }
    Ok(())
}

pub fn stage(g: &mut Envelope, i: usize, t: &Task, before: &[u8]) -> Result<()> {
    let body = Store::encode_task(t)?;
    let next = head(t, &body);
    let old = digest(before);
    if i == g.heads.len() {
        g.heads.push(next);
    } else {
        let previous = &g.heads[i];
        ensure!(
            previous.sha256 == old && previous.revision.checked_add(1) == Some(next.revision),
            "member changed before commit"
        );
        g.heads[i] = next;
    }
    g.pending.push(Pending {
        index: i,
        before: old,
        body: String::from_utf8(body)?,
    });
    Ok(())
}

pub fn append(store: &Store, t: &Task, grouped: bool) -> Result<()> {
    if !grouped {
        return store.save(t, false);
    }
    let mut groups = budget::groups(store)?;
    for (n, group) in groups.iter_mut().enumerate() {
        if let Some(i) = group.members.iter().position(|id| id == &t.spec.id) {
            ensure!(
                !group.heads.is_empty(),
                "migrate legacy shared budgets to a fresh directory before editing"
            );
            stage(group, i, t, &store.task_bytes(&t.spec.id)?)?;
            return commit(store, &mut groups, n);
        }
    }
    anyhow::bail!("missing shared budget")
}

pub fn commit(store: &Store, groups: &mut [Envelope], n: usize) -> Result<()> {
    budget::save_json(store, ".envelopes", &groups)?;
    install(store, groups, n)
}

fn install(store: &Store, groups: &mut [Envelope], n: usize) -> Result<()> {
    let g = &mut groups[n];
    for change in &g.pending {
        store.write_task(&g.members[change.index], change.body.as_bytes(), false)?;
    }
    g.pending.clear();
    budget::save_json(store, ".envelopes", &groups)
}

// Run under .lock before opening a task. Check the entire write set first.
// A different generation, a missing file, or an invalid intent is a hard stop.
pub fn recover(store: &Store) -> Result<()> {
    let mut groups = budget::read_groups(store)?;
    let mut active = groups
        .iter()
        .enumerate()
        .filter(|(_, g)| !g.pending.is_empty());
    let Some((n, g)) = active.next() else {
        return Ok(());
    };
    ensure!(
        active.next().is_none() && !g.heads.is_empty(),
        "invalid pending group"
    );
    let mut changes = g.pending.iter().peekable();
    let mut free = g.cap;
    for (i, id) in g.members.iter().enumerate() {
        let current = store.task_bytes(id)?;
        let bytes = if let Some(change) = changes.next_if(|p| p.index == i) {
            let found = digest(&current);
            ensure!(
                found == change.before || found == g.heads[i].sha256,
                "member {id} changed during recovery"
            );
            change.body.as_bytes()
        } else {
            &current
        };
        let t = Store::decode_task(id, bytes)?;
        check_head(g, i, &t, bytes)?;
        budget::membership(&t, Some((g, i)), false)?;
        let s = t.replay()?;
        free = free
            .checked_sub(s.spent + s.held)
            .context("envelope exceeded")?;
    }
    ensure!(changes.next().is_none(), "invalid pending index");
    // The interrupted writer may have renamed this manifest without
    // flushing the directory. Make it durable before the first child rename.
    std::fs::File::open(&store.dir)?.sync_all()?;
    install(store, &mut groups, n)
}

#[derive(Serialize)]
struct Diagnostic<'a> {
    group: &'a str,
    id: &'a str,
    expected: Option<usize>,
    found: Option<usize>,
    status: &'static str,
}

pub fn status(store: &Store, json: bool) -> Result<String> {
    let groups = budget::read_groups(store)?;
    let mut members = vec![];
    let mut out = String::new();
    for g in &groups {
        for (i, id) in g.members.iter().enumerate() {
            let expected = g.heads.get(i).map(|h| h.revision);
            let mut found = None;
            let mut status = "unreadable";
            if let Ok(bytes) = store.task_bytes(id)
                && let Ok(t) = Store::decode_task(id, &bytes)
            {
                found = Some(t.history.len());
                status = if check_head(g, i, &t, &bytes).is_err()
                    || budget::membership(&t, Some((g, i)), false).is_err()
                    || t.replay().is_err()
                {
                    "mismatch"
                } else if expected.is_none() {
                    "legacy"
                } else {
                    "ok"
                };
            }
            if json {
                members.push(Diagnostic {
                    group: &g.name,
                    id,
                    expected,
                    found,
                    status,
                });
            } else {
                let show = |revision: Option<usize>| {
                    revision.map_or_else(|| "?".into(), |v| v.to_string())
                };
                writeln!(
                    out,
                    "{} {id} expected {} found {} {status}",
                    g.name,
                    show(expected),
                    show(found)
                )?;
            }
        }
    }
    if json {
        writeln!(
            out,
            "{}",
            serde_json::json!({"version":1, "members":members})
        )?;
    }
    Ok(out)
}
