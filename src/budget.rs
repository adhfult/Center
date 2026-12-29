use crate::{ledger, model::*, report, store::Store};
use anyhow::{Context, Result, bail, ensure};
use serde::{Deserialize, Serialize};
use std::{
    collections::{BTreeMap, BTreeSet},
    fmt::Write,
    fs::File,
};
use tempfile::NamedTempFile;

#[derive(Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Envelope {
    pub name: String,
    pub cap: u64,
    pub members: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub enrolled_at: Vec<usize>,
    #[serde(
        default,
        skip_serializing_if = "Vec::is_empty",
        deserialize_with = "crate::object::many"
    )]
    pub heads: Vec<ledger::Head>,
    #[serde(
        default,
        skip_serializing_if = "Vec::is_empty",
        deserialize_with = "crate::object::many"
    )]
    pub pending: Vec<ledger::Pending>,
}

fn validate(all: &[Envelope]) -> Result<()> {
    let mut names = BTreeSet::new();
    let mut members = BTreeSet::new();
    for g in all {
        identifier(&g.name)?;
        ensure!(
            g.heads.is_empty()
                || (g.heads.len() == g.members.len() && g.heads.len() == g.enrolled_at.len()),
            "incomplete member heads"
        );
        ensure!(
            g.enrolled_at.is_empty() || g.enrolled_at.len() == g.members.len(),
            "invalid enrollment record"
        );
        ensure!(
            names.insert(&g.name) && !g.members.is_empty(),
            "invalid or duplicate envelope"
        );
        for id in &g.members {
            identifier(id)?;
            ensure!(members.insert(id), "task already allocated");
        }
    }
    Ok(())
}

pub fn groups(store: &Store) -> Result<Vec<Envelope>> {
    let all = read_groups(store)?;
    ensure!(
        all.iter().all(|g| g.pending.is_empty()),
        "interrupted group update, run doctor first"
    );
    Ok(all)
}

pub fn read_groups(store: &Store) -> Result<Vec<Envelope>> {
    let path = store.dir.join(".envelopes");
    ensure!(!path.is_symlink(), "invalid envelope ledger");
    if !path.try_exists()? {
        return Ok(vec![]);
    }
    ensure!(path.is_file(), "invalid envelope ledger");
    let all: Vec<Envelope> =
        serde_json::from_slice::<Vec<crate::object::Object<Envelope>>>(&std::fs::read(&path)?)?
            .into_iter()
            .map(|x| x.0)
            .collect();
    validate(&all)?;
    Ok(all)
}

pub fn marker(group: &Envelope, revision: usize) -> String {
    format!("v2/{}/{}/{revision}", group.name, group.cap)
}

// Only a fresh migration copy can finish an interrupted enrollment. A child
// with later events or contradictory membership must be restored instead.
pub fn membership(
    t: &Task,
    group: Option<(&Envelope, usize)>,
    migrate: bool,
) -> Result<Option<String>> {
    let Some((g, i)) = group else {
        ensure!(
            t.enrollment.is_none()
                && !t
                    .history
                    .iter()
                    .any(|e| e.receipt.as_ref().is_some_and(|r| r.limit_cents.is_some())),
            "missing envelope membership"
        );
        return Ok(None);
    };
    ensure!(t.version == 2, "envelopes require v2 tasks");
    if g.enrolled_at.is_empty() {
        ensure!(t.enrollment.is_none(), "inconsistent enrollment");
        return Ok(None);
    }
    let at = g.enrolled_at[i];
    let expected = if g.heads.is_empty() {
        format!("v1/{}/{}/{at}", g.name, g.cap)
    } else {
        marker(g, at)
    };
    ensure!(
        at <= t.history.len()
            && (t.enrollment.as_ref() == Some(&expected)
                || (migrate
                    && g.heads.is_empty()
                    && t.enrollment.is_none()
                    && at == t.history.len())),
        "incomplete enrollment, migrate a verified workspace to a fresh directory"
    );
    Ok(Some(expected))
}

// Bind all committed member contents, including the exact request, to the
// displayed budget. The store lock protects the comparison through append.
fn group_stamp(g: &Envelope) -> String {
    let mut key = format!("center/funding/1/group/{}/{}", g.name, g.cap);
    for (i, member) in g.members.iter().enumerate() {
        write!(
            key,
            "/{member}/{}",
            g.heads.get(i).map_or("-", |h| &h.sha256)
        )
        .unwrap();
    }
    ledger::digest(key.as_bytes())
}

fn member_stamp(group: &str, id: &str) -> String {
    ledger::digest(format!("{group}/{id}").as_bytes())
}

fn solo_stamp(raw: &[u8]) -> String {
    ledger::digest(format!("center/funding/1/task/{}", ledger::digest(raw)).as_bytes())
}

pub fn funding(store: &Store, t: &Task) -> Result<(String, String)> {
    for g in groups(store)? {
        if g.members.contains(&t.spec.id) {
            return Ok((
                member_stamp(&group_stamp(&g), &t.spec.id),
                format!(
                    "Shared budget {} cap {}c tasks {}",
                    g.name,
                    g.cap,
                    g.members.join(",")
                ),
            ));
        }
    }
    Ok((
        solo_stamp(&store.task_bytes(&t.spec.id)?),
        format!("Task budget {} cap {}c", t.spec.id, t.spec.budget_cents),
    ))
}

type Snapshot = (Task, State);
fn load_group(store: &Store, g: &Envelope, migrate: bool) -> Result<(u64, Vec<Snapshot>)> {
    let mut free = g.cap;
    let mut children = vec![];
    let mut losses = 0_u64;
    let mut frozen = false;
    for (i, id) in g.members.iter().enumerate() {
        let bytes = store.task_bytes(id)?;
        let t = Store::decode_task(id, &bytes)?;
        ledger::check_head(g, i, &t, &bytes)?;
        membership(&t, Some((g, i)), migrate)?;
        let state = t.replay()?;
        free = free
            .checked_sub(state.spent + state.held)
            .context("envelope exceeded")?;
        losses = losses.saturating_add(state.loss);
        frozen |= !state.incidents.is_empty();
        children.push((t, state));
    }
    Ok((
        if frozen {
            0
        } else {
            free.saturating_sub(losses)
        },
        children,
    ))
}

pub fn group_free(store: &Store, g: &Envelope, migrate: bool) -> Result<u64> {
    Ok(load_group(store, g, migrate)?.0)
}

// One locked projection. Drop snapshots as rows are emitted. Mark the entire
// group unreadable if any member is missing or invalid.
pub struct Projection {
    pub groups: Vec<Envelope>,
    children: BTreeMap<String, Option<Snapshot>>,
}
impl Projection {
    pub fn new(store: &Store) -> Result<Self> {
        let mut groups = groups(store)?;
        let mut children = BTreeMap::new();
        for g in &groups {
            if let Ok((free, items)) = load_group(store, g, false) {
                let stamp = group_stamp(g);
                for (t, mut s) in items {
                    s.funding = member_stamp(&stamp, &t.spec.id);
                    s.limit = Some(free);
                    children.insert(t.spec.id.clone(), Some((t, s)));
                }
            } else {
                for id in &g.members {
                    children.insert(id.clone(), None);
                }
            }
        }
        // Keep internal file fingerprints out of the dashboard projection.
        for g in &mut groups {
            g.heads.clear();
        }
        Ok(Self { groups, children })
    }
    pub fn ids(&self, store: &Store) -> Result<Vec<String>> {
        let mut ids = store.list()?;
        ids.extend(self.children.keys().cloned());
        ids.sort();
        ids.dedup();
        Ok(ids)
    }
    pub fn take(&mut self, store: &Store, id: &str) -> Result<Snapshot> {
        if let Some(child) = self.children.remove(id) {
            return child.context("incomplete shared budget");
        }
        let raw = store.task_bytes(id)?;
        let t = Store::decode_task(id, &raw)?;
        membership(&t, None, false)?;
        let mut s = t.replay()?;
        s.funding = solo_stamp(&raw);
        Ok((t, s))
    }
}

pub fn group_limit(store: &Store, t: &Task) -> Result<Option<u64>> {
    for g in groups(store)? {
        if g.members.contains(&t.spec.id) {
            return Ok(Some(group_free(store, &g, false)?));
        }
    }
    membership(t, None, false)?;
    Ok(None)
}

pub fn guard_funding(store: &Store, task: &Task, state: &State) -> Result<()> {
    if state.limit.is_some() {
        ensure!(
            task.enrollment
                .as_deref()
                .is_some_and(|m| m.starts_with("v2/")),
            "migrate legacy shared budgets before approving new costs"
        );
    }
    check_workspace(store)
}

// A quiet legacy sibling may have no receipts of its own. Never let a new
// group conceal a missing ledger or permit paid work on inconsistent data.
fn check_workspace(store: &Store) -> Result<()> {
    let ledger = groups(store)?;
    let members: BTreeSet<_> = ledger.iter().flat_map(|g| &g.members).collect();
    for g in &ledger {
        group_free(store, g, false)?;
    }
    for id in store.list()? {
        if !members.contains(&id) {
            membership(&store.load(&id)?, None, false)?;
        }
    }
    Ok(())
}

pub fn save_json(store: &Store, name: &str, value: &impl Serialize) -> Result<()> {
    let mut file = NamedTempFile::new_in(&store.dir)?;
    std::io::Write::write_all(&mut file, &serde_json::to_vec(value)?)?;
    file.as_file().sync_all()?;
    file.persist(store.dir.join(name))?;
    File::open(&store.dir)?.sync_all()?;
    Ok(())
}

fn exposure<'a>(cap: u64, states: impl Iterator<Item = &'a State>) -> String {
    let (mut spent, mut loss, mut held, mut disputed) = (0_u128, 0_u128, 0_u128, 0_u128);
    for s in states {
        spent += u128::from(s.spent);
        loss += u128::from(s.loss);
        held += u128::from(s.held);
        for (id, amount) in &s.incidents {
            // Replace the disputed hold with the reported charge, never add both.
            held -= u128::from(s.holds[id]);
            disputed += u128::from(*amount);
        }
    }
    if disputed == 0 && loss == 0 {
        return String::new();
    }
    let total = spent + loss + held + disputed;
    let deficit = total.saturating_sub(u128::from(cap));
    let warning = if disputed > 0 { " PAUSED" } else { "" };
    format!(
        "authorized settled {spent}c external loss {loss}c disputed {disputed}c exposure {total}c deficit {deficit}c{warning}\n"
    )
}

pub fn envelope(store: &Store, a: &[String]) -> Result<String> {
    let mut all = groups(store)?;
    let checked = a[0] == "envelope-checked";
    let mut out = String::new();
    for g in &all {
        let (free, items) = load_group(store, g, false)?;
        writeln!(
            out,
            "{} cap {}c available {free}c tasks {}",
            g.name,
            g.cap,
            g.members.join(",")
        )?;
        out.push_str(&exposure(g.cap, items.iter().map(|(_, s)| s)));
    }
    if !checked && a.len() == 1 {
        return Ok(out);
    }
    ensure!(a.len() >= 4, "envelope NAME CAP_CENTS TASK [TASK...]");
    check_workspace(store)?;
    let n = all.len();
    all.push(Envelope {
        name: a[1].clone(),
        cap: a[2].parse()?,
        members: a[3..]
            .iter()
            .map(|v| {
                if checked {
                    v.split(':').next().unwrap().into()
                } else {
                    v.clone()
                }
            })
            .collect(),
        enrolled_at: vec![],
        heads: vec![],
        pending: vec![],
    });
    validate(&all)?;
    let g = &mut all[n];
    let mut free = g.cap;
    for i in 0..g.members.len() {
        let id = &g.members[i];
        let before = store.task_bytes(id)?;
        let mut child = Store::decode_task(id, &before)?;
        ensure!(child.version == 2, "envelopes require v2 tasks");
        let s = child.replay()?;
        let revision = child.history.len();
        if checked {
            ensure!(
                a[3 + i]
                    == format!(
                        "{id}:{revision}:{}:{}:{}",
                        s.held,
                        s.spent + s.loss,
                        child.spec.budget_cents
                    ),
                "member changed, review again"
            );
        }
        ensure!(
            s.incidents.is_empty(),
            "resolve disputed charges before enrollment"
        );
        free = free
            .checked_sub(s.spent + s.held + s.loss)
            .context("envelope exceeded")?;
        g.enrolled_at.push(revision);
        child.enrollment = Some(marker(g, revision));
        ledger::stage(g, i, &child, &before)?;
    }
    writeln!(
        out,
        "{} cap {}c available {free}c tasks {}",
        g.name,
        g.cap,
        g.members.join(",")
    )?;
    ledger::commit(store, &mut all, n)?;
    Ok(out)
}

pub fn record(t: &Task, s: &mut State, seq: usize, kind: &str, args: &[String]) -> Result<()> {
    for v in args {
        field(v)?;
    }
    let id: usize = args.first().context("missing request ID")?.parse()?;
    ensure!(id > 0 && id < seq, "unknown request");
    if matches!(kind, "expire" | "supersede") {
        ensure!(
            args.len() == 2 && s.pending.remove(&id).is_some(),
            "pending request and reason required"
        );
        return Ok(());
    }
    if kind == "usage" {
        ensure!(
            args.len() == 6,
            "usage ID REQUEST INPUT_TOKENS OUTPUT_TOKENS COMPUTE_MS PRICE_VERSION MICROCENTS"
        );
        for x in &args[1..=3] {
            x.parse::<u64>()?;
        }
        let micro = args[5].parse::<u64>()?;
        let Op::Request(req) = &t.history[id - 1].action else {
            bail!("not a request")
        };
        ensure!(
            micro.div_ceil(1000000) <= req.ceiling_cents,
            "fractional usage exceeds ceiling, record an incident"
        );
        ensure!(
            s.holds.contains_key(&id)
                || s.refundable.contains_key(&id)
                || t.history[id - 1].verdict == Some(center::Verdict::Allowed)
                || t.history[id..seq - 1]
                    .iter()
                    .any(|e| matches!(e.action,Op::Approve{id:n,..} if n==id)
                        && e.verdict == Some(center::Verdict::Allowed)),
            "request not authorized"
        );
        for entry in &t.history[..seq - 1] {
            if let Op::Record { kind, args } = &entry.action
                && kind == "usage"
            {
                ensure!(args[0].parse::<usize>()? != id, "usage already recorded");
            }
        }
        return Ok(());
    }
    if kind == "loss" {
        ensure!(
            args.len() == 4,
            "loss ID REQUEST ACTUAL_CENTS EVIDENCE REASON"
        );
        let actual: u64 = args[1].parse()?;
        ensure!(
            s.incidents.remove(&id) == Some(actual),
            "amount must match open incident"
        );
        let cap = s.holds.remove(&id).context("no open hold")?;
        let excess = actual - cap;
        ensure!(
            excess <= u64::MAX - s.spent - s.held - s.loss,
            "external cost exceeds supported range"
        );
        s.held -= cap;
        s.spent += cap;
        s.loss += excess;
        s.losses.insert(id, excess);
        s.refundable.insert(id, actual);
        return Ok(());
    }
    ensure!(
        args.len() == 3,
        "expected request, amount and reason or receipt"
    );
    let n: u64 = args[1].parse()?;
    match kind {
        "incident" => {
            let cap = *s.holds.get(&id).context("no open hold")?;
            ensure!(
                n > cap && !s.incidents.contains_key(&id),
                "expected a new overrun"
            );
            s.incidents.insert(id, n);
        }
        "resolve" => {
            ensure!(s.incidents.remove(&id).is_some(), "no open incident");
            let cap = s.holds.remove(&id).context("no open hold")?;
            ensure!(n <= cap, "corrected cost must fit approval");
            s.held -= cap;
            s.spent += n;
            s.refundable.insert(id, n);
        }
        "refund" => {
            let amount = s.refundable.get_mut(&id).context("invalid refund")?;
            ensure!(n > 0 && n <= *amount, "invalid refund");
            *amount -= n;
            let excess = s.losses.entry(id).or_default();
            let credit = n.min(*excess);
            *excess -= credit;
            s.loss -= credit;
            s.spent -= n - credit;
        }
        "receipt" => ensure!(
            s.refundable.get(&id) == Some(&n),
            "receipt must match net settlement"
        ),
        _ => bail!("unknown accounting event"),
    }
    Ok(())
}

pub fn costs(t: &Task, s: &State, a: &[String], now: u64) -> Result<String> {
    ensure!(matches!(a.len(), 2 | 4), "costs ID [UNITS UNIT_CENTS]");
    let demand: u128 = s
        .pending
        .values()
        .map(|r| u128::from(r.ceiling_cents))
        .sum();
    let cap = t.spec.budget_cents;
    let used = s.spent + s.held + s.loss;
    let level = [100, 80, 50, 0]
        .into_iter()
        .find(|p| u128::from(used) * 100 >= u128::from(cap) * p)
        .unwrap();
    let free = s.available(t);
    let mut out = format!(
        "cap {cap}c settled {}c held {}c pending {demand}c available {free}c threshold {level}%\n",
        s.spent + s.loss,
        s.held
    );
    out.push_str(&exposure(cap, std::iter::once(s)));
    if a.len() == 4 {
        let units = a[2].parse::<u64>()?;
        let unit = a[3].parse::<u64>()?;
        let extra = u128::from(unit) * u128::from(units);
        let warning = if extra > u128::from(free) {
            "over"
        } else {
            "within"
        };
        writeln!(
            out,
            "advisory {used} + {units} x {unit} = {}c {warning}",
            extra + u128::from(used)
        )?;
    }
    for (i, e) in t.history.iter().enumerate() {
        let id = i + 1;
        match &e.action {
            Op::Request(r) => {
                write!(
                    out,
                    "#{id} estimate {}c ceiling {}c",
                    t.skill(&r.skill)?.cost_estimate_cents,
                    r.ceiling_cents
                )?;
                if let Some(net) = s.refundable.get(&id) {
                    write!(
                        out,
                        " net {net}c unused {}c",
                        r.ceiling_cents.saturating_sub(*net)
                    )?;
                }
                if let Some(actual) = s.incidents.get(&id) {
                    write!(out, " INCIDENT {actual}c")?;
                }
                out.push('\n');
            }
            Op::Approve { id, .. } if s.holds.contains_key(id) => {
                let age = now.saturating_sub(e.unix_seconds);
                writeln!(
                    out,
                    "#{id} reserved {age}s{}",
                    if age >= 86400 { " REVIEW" } else { "" }
                )?;
            }
            Op::Record { kind, .. } if kind.starts_with("proof_") => (),
            Op::Record { .. } | Op::Settle { .. } => {
                writeln!(out, "{}", report::describe(t, &e.action))?
            }
            _ => (),
        }
    }
    Ok(out)
}
