use anyhow::{Result, ensure};
use center::{Gate, Permission, Verdict};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

// A duplicate tool key must never silently replace an earlier, narrower grant.
type Grants = BTreeMap<String, Vec<Permission>>;
fn grants<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Grants, D::Error> {
    struct UniqueTools;
    impl<'de> serde::de::Visitor<'de> for UniqueTools {
        type Value = Grants;
        fn expecting(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
            f.write_str("a permission list for each unique tool")
        }
        fn visit_map<M: serde::de::MapAccess<'de>>(self, mut map: M) -> Result<Grants, M::Error> {
            let mut tools = Grants::new();
            while let Some((name, permissions)) = map.next_entry()? {
                if tools.insert(name, permissions).is_some() {
                    return Err(serde::de::Error::custom("duplicate tool grant"));
                }
            }
            Ok(tools)
        }
    }
    d.deserialize_map(UniqueTools)
}

pub fn identifier(s: &str) -> Result<()> {
    ensure!(
        (1..=64).contains(&s.len())
            && s.bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_'),
        "use 1–64 letters, digits, hyphens or underscores for IDs and names"
    );
    Ok(())
}

fn field(s: &str) -> Result<()> {
    ensure!(
        !s.trim().is_empty() && s.len() <= 8192 && !s.contains(char::is_control),
        "expected nonblank single-line text up to 8192 bytes"
    );
    Ok(())
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Spec {
    pub id: String,
    pub goal: String,
    pub constraints: Vec<String>,
    pub budget_cents: u64,
    #[serde(deserialize_with = "grants")]
    pub allowed_tools: Grants,
    pub approval_gates: Vec<Permission>,
    pub acceptance: Vec<String>,
    pub routes: Routes,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Routes {
    pub triage: String,
    pub coding: String,
    pub red_team: String,
    pub local: String,
}

impl Routes {
    pub fn model(&self, role: &str) -> Result<&str> {
        Ok(match role {
            "triage" => &self.triage,
            "coding" => &self.coding,
            "red_team" => &self.red_team,
            "local" => &self.local,
            _ => anyhow::bail!("role must be triage, coding, red_team or local"),
        })
    }
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Skill {
    pub name: String,
    pub purpose: String,
    pub inputs: Vec<String>,
    pub outputs: Vec<String>,
    pub tools: Vec<String>,
    pub permissions: Vec<Permission>,
    pub tests: Vec<String>,
    pub cost_estimate_cents: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Request {
    pub skill: String,
    pub role: String,
    pub tool: String,
    pub permission: Permission,
    pub target: String,
    pub ceiling_cents: u64,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Kind {
    Source,
    Quote,
    File,
    TestPass,
    TestFail,
    Decision,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Status {
    Shipped,
    Killed,
    Parked,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Outcome {
    pub status: Status,
    pub revenue_cents: u64,
    pub minutes: u64,
    pub stars: u64,
    pub feedback: String,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(tag = "op", rename_all = "snake_case", deny_unknown_fields)]
pub enum Op {
    Request(Request),
    Approve {
        id: usize,
        reason: String,
    },
    Reject {
        id: usize,
        reason: String,
    },
    Settle {
        id: usize,
        actual_cents: u64,
    },
    Evidence {
        kind: Kind,
        reference: String,
        detail: String,
    },
    Outcome(Outcome),
    Resume,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Entry {
    pub unix_seconds: u64,
    pub action: Op,
    pub verdict: Option<Verdict>,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Task {
    pub version: u32,
    pub spec: Spec,
    pub skills: Vec<Skill>,
    pub history: Vec<Entry>,
}

// Derived only from the history. No second balance or independent approval file.
#[derive(Default)]
pub struct State {
    pub spent: u64,
    pub held: u64,
    pub pending: BTreeMap<usize, Request>,
    pub holds: BTreeMap<usize, u64>,
    pub outcome: Option<Outcome>,
}

impl Task {
    pub fn skill(&self, name: &str) -> Result<&Skill> {
        self.skills
            .iter()
            .find(|s| s.name == name)
            .ok_or_else(|| anyhow::anyhow!("unknown skill"))
    }

    pub fn replay(&self) -> Result<State> {
        let t = &self.spec;
        ensure!(self.version == 1, "unsupported history version");
        identifier(&t.id)?;
        field(&t.goal)?;
        ensure!(!t.acceptance.is_empty(), "missing acceptance criteria");
        for text in t.constraints.iter().chain(&t.acceptance) {
            field(text)?;
        }
        for name in t.allowed_tools.keys() {
            identifier(name)?;
        }
        for role in ["triage", "coding", "red_team", "local"] {
            field(t.routes.model(role)?)?;
        }
        ensure!(!self.skills.is_empty(), "provide at least one skill");
        for (i, s) in self.skills.iter().enumerate() {
            identifier(&s.name)?;
            ensure!(
                !self.skills[..i].iter().any(|p| p.name == s.name),
                "duplicate skill"
            );
            field(&s.purpose)?;
            ensure!(
                !s.tools.is_empty() && !s.permissions.is_empty() && !s.tests.is_empty(),
                "skill needs tools, permissions and tests"
            );
            for tool in &s.tools {
                identifier(tool)?;
            }
            for text in s.inputs.iter().chain(&s.outputs).chain(&s.tests) {
                field(text)?;
            }
        }
        let mut state = State::default();
        for (i, entry) in self.history.iter().enumerate() {
            let result = state.apply(self, i + 1, &entry.action)?;
            ensure!(
                result == entry.verdict,
                "inconsistent decision at event {}",
                i + 1
            );
        }
        Ok(state)
    }
}

impl State {
    pub fn remaining(&self, task: &Task) -> u64 {
        task.spec.budget_cents - self.spent - self.held
    }

    fn decide(&mut self, task: &Task, id: usize, r: &Request, approved: bool) -> Result<Verdict> {
        field(&r.target)?;
        identifier(&r.tool)?;
        task.spec.routes.model(&r.role)?;
        let skill = task.skill(&r.skill)?;
        ensure!(
            r.ceiling_cents >= skill.cost_estimate_cents,
            "ceiling below skill estimate"
        );
        let permits = |p| {
            skill.tools.contains(&r.tool)
                && skill.permissions.contains(&p)
                && task
                    .spec
                    .allowed_tools
                    .get(&r.tool)
                    .is_some_and(|v| v.contains(&p))
        };
        let verdict = Gate {
            permission: r.permission,
            permitted: permits(r.permission),
            spend_permitted: permits(Permission::Spend),
            gated: task.spec.approval_gates.contains(&r.permission),
            approved,
            ceiling: r.ceiling_cents,
            available: self.remaining(task),
        }
        .decide();
        match verdict {
            Verdict::Pending => {
                self.pending.insert(id, r.clone());
            }
            Verdict::Allowed if r.ceiling_cents > 0 => {
                self.held += r.ceiling_cents;
                self.holds.insert(id, r.ceiling_cents);
            }
            _ => {}
        }
        Ok(verdict)
    }

    pub fn apply(&mut self, task: &Task, seq: usize, action: &Op) -> Result<Option<Verdict>> {
        match action {
            Op::Request(r) => {
                ensure!(self.outcome.is_none(), "task closed");
                return Ok(Some(self.decide(task, seq, r, false)?));
            }
            Op::Approve { id, reason } => {
                field(reason)?;
                let r = self
                    .pending
                    .remove(id)
                    .ok_or_else(|| anyhow::anyhow!("no such pending request"))?;
                return Ok(Some(self.decide(task, *id, &r, true)?));
            }
            Op::Reject { id, reason } => {
                field(reason)?;
                ensure!(self.pending.remove(id).is_some(), "no such pending request");
            }
            Op::Settle { id, actual_cents } => {
                let cap = self
                    .holds
                    .get(id)
                    .ok_or_else(|| anyhow::anyhow!("no such reservation"))?;
                ensure!(actual_cents <= cap, "actual exceeds reservation");
                self.held -= cap;
                self.spent += actual_cents;
                self.holds.remove(id);
            }
            Op::Evidence {
                reference, detail, ..
            } => {
                field(reference)?;
                field(detail)?;
            }
            Op::Outcome(o) => {
                field(&o.feedback)?;
                ensure!(
                    self.pending.is_empty() && self.holds.is_empty(),
                    "resolve all requests and reservations first"
                );
                ensure!(
                    self.outcome
                        .as_ref()
                        .is_none_or(|old| old.status == o.status),
                    "outcome already set, only metrics may change"
                );
                self.outcome = Some(o.clone());
            }
            Op::Resume => {
                ensure!(
                    matches!(
                        self.outcome.as_ref().map(|o| &o.status),
                        Some(Status::Parked)
                    ),
                    "only parked tasks can resume"
                );
                self.outcome = None;
            }
        }
        Ok(None)
    }
}
