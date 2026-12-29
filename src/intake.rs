//! Draft files are deliberately separate from task creation and policy replay.
use crate::model::{OutputCheck, PackMetadata, Routes, Skill, Spec, Task, field, identifier};
use crate::store::Store;
use anyhow::{Result, bail, ensure};
use center::Permission;
use serde::{Deserialize, Serialize, de};
use std::{
    collections::{BTreeMap, BTreeSet},
    fs,
    io::{self, BufRead, Read, Write},
    path::Path,
};

// Serde's struct derive also accepts positional arrays. Require the same
// object form as the editor schemas and the Blood decoder.
fn object<T: de::DeserializeOwned>(raw: &[u8]) -> Result<T> {
    ensure!(
        raw.iter().find(|c| !c.is_ascii_whitespace()) == Some(&b'{'),
        "expected a JSON object"
    );
    Ok(serde_json::from_slice(raw)?)
}

fn intake_json<T: de::DeserializeOwned>(file: &str) -> Result<T> {
    object(&fs::read(file)?)
}

pub fn validate_metadata(skill: &Skill) -> Result<()> {
    let Some(m) = &skill.metadata else {
        return Ok(());
    };
    field(&m.version)?;
    field(&m.audience)?;
    field(&m.source_note)?;
    ensure!(
        m.max_cost_cents >= skill.cost_estimate_cents,
        "estimate exceeds pack maximum"
    );
    ensure!(
        !m.input_types.is_empty() && !m.output_checks.is_empty(),
        "missing input types or output checks"
    );
    for ty in &m.input_types {
        field(ty)?;
    }
    for link in &m.output_checks {
        ensure!(
            skill.outputs.contains(&link.output) && skill.tests.contains(&link.test),
            "output check references unknown output or test"
        );
    }
    Ok(())
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Answers {
    template: String,
    id: String,
    goal: Option<String>,
    budget_cents: Option<u64>,
}

fn template(a: Answers) -> Result<Task> {
    let (goal, input, output, test) = match a.template.as_str() {
        "research" => (
            "Prepare a research brief",
            "notes",
            "brief",
            "Cite a note for each claim",
        ),
        "review" => (
            "Review one supplied code change",
            "diff",
            "review",
            "Locate each finding in the diff",
        ),
        "memo" => (
            "Compare two personal options",
            "options",
            "memo",
            "Record one tradeoff per option",
        ),
        "experiment" => (
            "Design one product experiment",
            "hypothesis",
            "plan",
            "Define a measurable stop rule",
        ),
        _ => bail!("choose research, review, memo or experiment"),
    };
    let spec = Spec {
        id: a.id,
        goal: a.goal.unwrap_or_else(|| goal.into()),
        budget_cents: a.budget_cents.unwrap_or_default(),
        constraints: vec![
            "Use only supplied material".into(),
            "Keep all work local".into(),
        ],
        allowed_tools: BTreeMap::from([("supplied".into(), vec![Permission::Read])]),
        approval_gates: vec![Permission::Read],
        acceptance: vec!["Identify unresolved questions".into()],
        required_tests: None,
        routes: Routes {
            triage: "local".into(),
            coding: "local".into(),
            red_team: "local".into(),
            local: "local".into(),
        },
    };
    let metadata = PackMetadata {
        version: "1".into(),
        audience: "Local operator".into(),
        input_types: vec!["text/plain".into()],
        output_checks: vec![OutputCheck {
            output: output.into(),
            test: test.into(),
        }],
        max_cost_cents: 0,
        source_note: format!("Built-in {} template", a.template),
    };
    let skill = Skill {
        name: a.template,
        purpose: goal.into(),
        inputs: vec![input.into()],
        outputs: vec![output.into()],
        tools: vec!["supplied".into()],
        permissions: vec![Permission::Read],
        tests: vec![test.into()],
        cost_estimate_cents: 0,
        metadata: Some(metadata),
    };
    Ok(Task {
        version: 1,
        spec,
        skills: vec![skill],
        enrollment: None,
        history: vec![],
    })
}

fn prompt(question: &str) -> Result<String> {
    print!("{question}");
    io::stdout().flush()?;
    let mut answer = String::new();
    io::stdin().lock().take(8194).read_line(&mut answer)?;
    ensure!(
        answer.trim_end_matches('\n').len() <= 8192,
        "answer too long"
    );
    Ok(answer.trim().to_owned())
}

fn draft_dir(dir: &str) -> Result<()> {
    let mut builder = fs::DirBuilder::new();
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt;
        builder.mode(0o700);
    }
    builder.create(dir)?;
    Ok(())
}

fn draft(t: Task, dir: &str) -> Result<(u8, String)> {
    t.replay()?;
    draft_dir(dir)?;
    fs::write(
        Path::new(dir).join("task.json"),
        serde_json::to_vec_pretty(&t.spec)?,
    )?;
    for (i, pack) in t.skills.iter().enumerate() {
        fs::write(
            Path::new(dir).join(format!("skill-{}.json", i + 1)),
            serde_json::to_vec_pretty(pack)?,
        )?;
    }
    Ok((
        0,
        "Draft only. Review task.json and every skill-*.json before using new.\n".into(),
    ))
}

pub fn init(args: &[String]) -> Result<(u8, String)> {
    match args {
        [_, dir] => {
            let name = prompt("Template (research, review, memo, experiment)? ")?;
            let id = prompt("Task ID? ")?;
            let goal = prompt("Goal (blank for template default)? ")?;
            let t = template(Answers {
                template: name,
                id,
                goal: (!goal.is_empty()).then_some(goal),
                budget_cents: None,
            })?;
            t.replay()?;
            println!(
                "\n{}\n{}",
                serde_json::to_string(&t.spec)?,
                serde_json::to_string(&t.skills[0])?
            );
            ensure!(
                prompt("Type DRAFT to write files only. ")? == "DRAFT",
                "draft cancelled"
            );
            draft(t, dir)
        }
        [_, flag, file, dir] if flag == "--json" => draft(template(intake_json(file)?)?, dir),
        [_, flag, name, id, dir] if flag == "--template" => draft(
            template(Answers {
                template: name.clone(),
                id: id.clone(),
                goal: None,
                budget_cents: None,
            })?,
            dir,
        ),
        _ => bail!("init [--template TEMPLATE ID | --json INPUT.json] NEW_DIR"),
    }
}

// Rebuild a zero-budget proposal from labels. Never clone the old task or copy
// evidence, arbitrary descriptions, routes, grants or old budget fields.
fn repeat(t: Task, id: &str, dir: &str) -> Result<(u8, String)> {
    t.replay()?;
    ensure!(id != t.spec.id, "use a fresh task ID");
    let mut proposal = template(Answers {
        template: "memo".into(),
        id: id.into(),
        goal: Some("Review the new scope".into()),
        budget_cents: None,
    })?;
    proposal.spec.allowed_tools.clear();
    proposal.spec.acceptance = t.spec.acceptance;
    proposal.skills = t
        .skills
        .into_iter()
        .map(|old| Skill {
            name: old.name,
            purpose: "Review the new scope".into(),
            inputs: vec![],
            outputs: vec![],
            tools: vec!["supplied".into()],
            permissions: vec![Permission::Read],
            tests: old.tests,
            cost_estimate_cents: 0,
            metadata: None,
        })
        .collect();
    let (code, mut message) = draft(proposal, dir)?;
    if t.spec.required_tests.is_some() {
        message.push_str("Only requirement labels were copied. Set up required tests again before creating the task.\n");
    }
    Ok((code, message))
}

fn capabilities(skill: &Skill) -> Result<BTreeSet<String>> {
    identifier(&skill.name)?;
    field(&skill.purpose)?;
    validate_metadata(skill)?;
    ensure!(
        !skill.tools.is_empty() && !skill.permissions.is_empty() && !skill.tests.is_empty(),
        "incomplete skill"
    );
    for text in skill
        .inputs
        .iter()
        .chain(&skill.outputs)
        .chain(&skill.tests)
    {
        field(text)?;
    }
    let mut result = BTreeSet::new();
    for tool in &skill.tools {
        identifier(tool)?;
        for p in &skill.permissions {
            let label = serde_json::to_string(p)?;
            result.insert(format!("{tool}/{}", label.trim_matches('"')));
        }
    }
    Ok(result)
}

#[derive(Serialize)]
struct Diff {
    old_name: String,
    old_version: Option<String>,
    new_name: String,
    new_version: Option<String>,
    added: Vec<String>,
    removed: Vec<String>,
}

fn diff(old: Skill, new: Skill) -> Result<(u8, String)> {
    let before = capabilities(&old)?;
    let after = capabilities(&new)?;
    let changes = Diff {
        old_name: old.name,
        old_version: old.metadata.map(|m| m.version),
        new_name: new.name,
        new_version: new.metadata.map(|m| m.version),
        added: after.difference(&before).cloned().collect(),
        removed: before.difference(&after).cloned().collect(),
    };
    Ok((0, format!("{}\n", serde_json::to_string(&changes)?)))
}

fn duplicates<T: PartialEq>(values: &[T]) -> bool {
    values
        .iter()
        .enumerate()
        .any(|(i, value)| values[..i].contains(value))
}

fn validate(t: Task) -> Result<(u8, String)> {
    t.replay()?;
    let mut warnings = BTreeSet::new();
    if duplicates(&t.spec.approval_gates) {
        warnings.insert("duplicate_gate".into());
    }
    for (tool, grants) in &t.spec.allowed_tools {
        if duplicates(grants) {
            warnings.insert(format!("duplicate_grant {tool}"));
        }
    }
    let mut labels = BTreeSet::new();
    for label in &t.spec.acceptance {
        if !labels.insert(label) {
            warnings.insert("duplicate_test task".into());
        }
    }
    for s in &t.skills {
        let name = &s.name;
        for label in &s.tests {
            if !labels.insert(label) {
                warnings.insert(format!("duplicate_test {name}"));
            }
        }
        if duplicates(&s.tools) || duplicates(&s.permissions) || duplicates(&s.outputs) {
            warnings.insert(format!("duplicate_identifier {name}"));
        }
        let max = s
            .metadata
            .as_ref()
            .map(|m| m.max_cost_cents)
            .unwrap_or(s.cost_estimate_cents);
        if max > t.spec.budget_cents {
            warnings.insert(format!("estimate_above_cap {name}"));
        }
        if max == 0 && s.permissions.contains(&Permission::Spend) {
            warnings.insert(format!("zero_cost_spend {name}"));
        }
        for tool in &s.tools {
            let grants = t
                .spec
                .allowed_tools
                .get(tool)
                .map(Vec::as_slice)
                .unwrap_or_default();
            if s.cost_estimate_cents > 0
                && (!s.permissions.contains(&Permission::Spend)
                    || !grants.contains(&Permission::Spend))
            {
                warnings.insert(format!("spend_missing {name} {tool}"));
            }
            for p in &s.permissions {
                if !grants.contains(p) {
                    let label = serde_json::to_string(p)?;
                    warnings.insert(format!(
                        "permission_missing {name} {tool}/{}",
                        label.trim_matches('"')
                    ));
                }
            }
        }
        for (i, output) in s.outputs.iter().enumerate() {
            if !s
                .metadata
                .as_ref()
                .is_some_and(|m| m.output_checks.iter().any(|c| c.output == *output))
            {
                warnings.insert(format!("unreferenced_output {name} {}", i + 1));
            }
        }
    }
    let mut out = String::from("valid\n");
    for w in warnings {
        out.push_str(&format!("warning {w}\n"));
    }
    Ok((0, out))
}

// Ignore foreign fields, but still walk their objects so an escaped duplicate
// cannot slip through in a nested policy block. No foreign value is executed.
struct Unique;
impl<'de> Deserialize<'de> for Unique {
    fn deserialize<D: de::Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        d.deserialize_any(Unique)
    }
}
impl<'de> de::Visitor<'de> for Unique {
    type Value = Self;
    fn expecting(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
        f.write_str("JSON with unique keys")
    }
    fn visit_map<M: de::MapAccess<'de>>(self, mut m: M) -> Result<Self, M::Error> {
        let mut keys = BTreeSet::new();
        while let Some(key) = m.next_key::<String>()? {
            if !keys.insert(key) {
                return Err(de::Error::custom("duplicate key"));
            }
            m.next_value::<Unique>()?;
        }
        Ok(self)
    }
    fn visit_seq<S: de::SeqAccess<'de>>(self, mut s: S) -> Result<Self, S::Error> {
        while s.next_element::<Unique>()?.is_some() {}
        Ok(self)
    }
    fn visit_bool<E>(self, _: bool) -> Result<Self, E> {
        Ok(self)
    }
    fn visit_unit<E>(self) -> Result<Self, E> {
        Ok(self)
    }
    fn visit_i64<E>(self, _: i64) -> Result<Self, E> {
        Ok(self)
    }
    fn visit_u64<E>(self, _: u64) -> Result<Self, E> {
        Ok(self)
    }
    fn visit_f64<E>(self, _: f64) -> Result<Self, E> {
        Ok(self)
    }
    fn visit_str<E>(self, _: &str) -> Result<Self, E> {
        Ok(self)
    }
}
#[derive(Deserialize)]
struct Description {
    name: String,
    purpose: Option<String>,
    description: Option<String>,
}

fn import(file: &str, dir: &str) -> Result<(u8, String)> {
    let stat = fs::symlink_metadata(file)?;
    ensure!(
        stat.is_file() && stat.len() <= 1_048_576,
        "use a local JSON file up to 1 MiB"
    );
    let raw = fs::read(file)?;
    serde_json::from_slice::<Unique>(&raw)?;
    let d: Description = object(&raw)?;
    identifier(&d.name)?;
    let purpose = d
        .purpose
        .or(d.description)
        .ok_or_else(|| anyhow::anyhow!("missing description"))?;
    field(&purpose)?;
    let skill = Skill {
        name: d.name,
        purpose,
        inputs: vec![],
        outputs: vec![],
        tools: vec![],
        permissions: vec![],
        tests: vec![],
        cost_estimate_cents: 0,
        metadata: None,
    };
    draft_dir(dir)?;
    fs::write(
        Path::new(dir).join("skill-draft.json"),
        serde_json::to_vec_pretty(&skill)?,
    )?;
    let message = "Inert draft. Review skill-draft.json and supply local tools, permissions and tests before use.\n";
    Ok((0, message.into()))
}

pub fn run(args: &[String], store: &Store) -> Result<(u8, String)> {
    match args {
        [cmd, spec, files @ ..] if cmd == "validate" && !files.is_empty() => validate(Task {
            version: 2,
            spec: intake_json(spec)?,
            skills: files
                .iter()
                .map(|f| intake_json(f))
                .collect::<Result<_>>()?,
            enrollment: None,
            history: vec![],
        }),
        [cmd, op, old, new] if cmd == "pack" && op == "diff" => {
            diff(intake_json(old)?, intake_json(new)?)
        }
        [cmd, op, file, dir] if cmd == "pack" && op == "import" => import(file, dir),
        [cmd, old, id, dir] if cmd == "repeat" => repeat(store.load(old)?, id, dir),
        _ => bail!(
            "expected validate TASK SKILL..., pack diff OLD NEW, pack import FILE NEW_DIR or repeat ID NEW_ID NEW_DIR"
        ),
    }
}
