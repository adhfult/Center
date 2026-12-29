use anyhow::{Result, ensure};
use center::{Permission, Verdict};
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

pub fn field(s: &str) -> Result<()> {
    ensure!(
        !s.trim().is_empty() && s.len() <= 8192 && !s.contains(|c:char| c.is_control() || matches!(c,'\u{2028}'..='\u{202e}'|'\u{2066}'..='\u{2069}'|'\u{200e}'|'\u{200f}'|'\u{061c}')),
        "expected nonblank single-line text up to 8192 bytes"
    );
    Ok(())
}

#[derive(Debug, Clone, Serialize, Deserialize)]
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
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "crate::object::optional"
    )]
    pub required_tests: Option<RequiredTests>,
    #[serde(deserialize_with = "crate::object::one")]
    pub routes: Routes,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RequiredTests {
    pub version: u64,
    #[serde(deserialize_with = "crate::object::many")]
    pub tests: Vec<RequiredTest>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RequiredTest {
    pub criterion: String,
    pub method: String,
    pub expected: String,
    pub target: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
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

#[derive(Debug, Clone, Serialize, Deserialize)]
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
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[serde(deserialize_with = "crate::object::optional")]
    pub metadata: Option<PackMetadata>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PackMetadata {
    pub version: String,
    pub audience: String,
    pub input_types: Vec<String>,
    #[serde(deserialize_with = "crate::object::many")]
    pub output_checks: Vec<OutputCheck>,
    pub max_cost_cents: u64,
    pub source_note: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct OutputCheck {
    pub output: String,
    pub test: String,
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
#[serde(try_from = "String")]
pub enum Kind {
    Source,
    Quote,
    File,
    TestPass,
    TestFail,
    Decision,
}

// Accept only the documented JSON strings, including inside grant lists.
impl TryFrom<String> for Kind {
    type Error = &'static str;
    fn try_from(s: String) -> std::result::Result<Self, Self::Error> {
        match s.as_str() {
            "source" => Ok(Self::Source),
            "quote" => Ok(Self::Quote),
            "file" => Ok(Self::File),
            "test_pass" => Ok(Self::TestPass),
            "test_fail" => Ok(Self::TestFail),
            "decision" => Ok(Self::Decision),
            _ => Err("invalid Kind name"),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
#[serde(try_from = "String")]
pub enum Status {
    Shipped,
    Killed,
    Parked,
}

// Accept only the documented JSON strings, including inside grant lists.
impl TryFrom<String> for Status {
    type Error = &'static str;
    fn try_from(s: String) -> std::result::Result<Self, Self::Error> {
        match s.as_str() {
            "shipped" => Ok(Self::Shipped),
            "killed" => Ok(Self::Killed),
            "parked" => Ok(Self::Parked),
            _ => Err("invalid Status name"),
        }
    }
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

#[derive(Debug, Clone, Serialize, Deserialize)]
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
    Record {
        kind: String,
        args: Vec<String>,
    },
    Resume {},
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Receipt {
    pub operation_id: String,
    pub limit_cents: Option<u64>,
    pub rule: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Entry {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[serde(deserialize_with = "crate::object::optional")]
    pub receipt: Option<Receipt>,
    pub unix_seconds: u64,
    #[serde(deserialize_with = "crate::object::one")]
    pub action: Op,
    pub verdict: Option<Verdict>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Task {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub enrollment: Option<String>,
    pub version: u32,
    #[serde(deserialize_with = "crate::object::one")]
    pub spec: Spec,
    #[serde(deserialize_with = "crate::object::many")]
    pub skills: Vec<Skill>,
    #[serde(deserialize_with = "crate::object::many")]
    pub history: Vec<Entry>,
}

// Derived only from the history. No second balance or independent approval file.
#[derive(Default)]
pub struct State {
    pub incidents: BTreeMap<usize, u64>,
    pub refundable: BTreeMap<usize, u64>,
    pub limit: Option<u64>,
    pub rule: String,
    pub spent: u64,
    pub loss: u64,
    pub losses: BTreeMap<usize, u64>,
    pub funding: String,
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
        if let Some(m) = &self.enrollment {
            ensure!(
                self.version == 2 && (m.starts_with("v1/") || m.starts_with("v2/")),
                "invalid task enrollment"
            );
            field(m)?;
        }
        ensure!(matches!(self.version, 1 | 2), "unsupported history version");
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
            crate::intake::validate_metadata(s)?;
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
        crate::proof::validate_tests(self)?;
        let mut state = State::default();
        let mut keys = std::collections::BTreeSet::new();
        for (i, entry) in self.history.iter().enumerate() {
            if let Some(r) = &entry.receipt {
                identifier(&r.operation_id)?;
                ensure!(
                    self.version == 2
                        && keys.insert(&r.operation_id)
                        && (!r.operation_id.starts_with("event-")
                            || r.operation_id == format!("event-{}", i + 1)),
                    "unexpected or duplicate operation ID"
                );
                state.limit = r.limit_cents;
            } else {
                ensure!(self.version == 1, "missing receipt");
            }
            let result = state.apply(self, i + 1, &entry.action)?;
            if let Some(r) = &entry.receipt {
                ensure!(r.rule == state.rule, "inconsistent decision rule");
            }
            state.limit = None;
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
    pub fn available(&self, task: &Task) -> u64 {
        self.remaining(task).min(self.limit.unwrap_or(u64::MAX))
    }
    pub fn remaining(&self, task: &Task) -> u64 {
        if !self.incidents.is_empty() {
            return 0;
        }
        task.spec
            .budget_cents
            .saturating_sub(self.spent + self.held + self.loss)
    }

    fn decide(&mut self, task: &Task, id: usize, r: &Request, approved: bool) -> Result<Verdict> {
        let decision = crate::review::assess(task, self, r, approved)?;
        let verdict = decision.verdict;
        self.rule = decision.rule.into();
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
        self.rule = "recorded".into();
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
                ensure!(!self.incidents.contains_key(id), "resolve incident first");
                let cap = self
                    .holds
                    .get(id)
                    .ok_or_else(|| anyhow::anyhow!("no such reservation"))?;
                ensure!(actual_cents <= cap, "actual exceeds reservation");
                self.held -= cap;
                self.spent += actual_cents;
                self.holds.remove(id);
                self.refundable.insert(*id, *actual_cents);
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
            Op::Record { kind, args } => {
                ensure!(task.version == 2, "migrate task to v2 first");
                if kind.starts_with("proof_") {
                    crate::proof::valid(task, seq, kind, args)?;
                } else if matches!(kind.as_str(), "observe" | "stop") {
                    crate::insights::record(task, self, seq, kind, args)?;
                } else {
                    crate::budget::record(task, self, seq, kind, args)?;
                }
            }
            Op::Resume {} => {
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
