use serde_json::{Value, json};
use std::{
    fs,
    process::{Command, Stdio},
};
use tempfile::TempDir;

struct Demo(TempDir);
impl Demo {
    fn command(&self, args: &[&str]) -> Command {
        let binary = std::env::var_os("CENTER_TEST_BIN")
            .unwrap_or_else(|| env!("CARGO_BIN_EXE_center").into());
        let mut cmd = Command::new(binary);
        Command::env_remove(&mut cmd, "CENTER_DIR");
        cmd.current_dir(self.0.path()).args(args);
        cmd
    }
    fn run(&self, code: i32, args: &[&str]) -> String {
        let out = self.command(args).output().unwrap();
        let text = format!(
            "{}{}",
            String::from_utf8_lossy(&out.stdout),
            String::from_utf8_lossy(&out.stderr)
        );
        assert_eq!(out.status.code(), Some(code), "{args:?} -> {text}");
        text
    }
    fn create(edit: impl FnOnce(&mut Value, &mut Value)) -> Self {
        let d = Self(tempfile::tempdir().unwrap());
        let mut task: Value = serde_json::from_str(include_str!("../examples/task.json")).unwrap();
        let mut skill: Value =
            serde_json::from_str(include_str!("../examples/skill.json")).unwrap();
        edit(&mut task, &mut skill);
        for (file, v) in [("task.json", task), ("pack.json", skill)] {
            fs::write(d.0.path().join(file), v.to_string()).unwrap();
        }
        d.run(0, &["new", "task.json", "pack.json"]);
        d
    }
    fn plain() -> Self {
        Self::create(|_, _| {})
    }
    fn write(&self, code: i32, n: &str) -> String {
        self.run(
            code,
            &[
                "request", "brief", "briefing", "coding", "draft", "write", "test.md", n,
            ],
        )
    }
    fn inspect(&self) -> Value {
        serde_json::from_str(&self.run(0, &["inspect", "brief"])).unwrap()
    }
}

#[test]
fn all_six_permissions_and_hard_approval_floor() {
    let d = Demo::create(|t, s| {
        let all = json!(["read", "write", "delete", "send", "spend", "publish"]);
        t["allowed_tools"]["draft"] = all.clone();
        s["permissions"] = all;
        t["approval_gates"] = json!([]);
    });
    for (i, p) in ["read", "write", "delete", "send", "spend", "publish"]
        .iter()
        .enumerate()
    {
        d.run(
            if i < 2 { 0 } else { 2 },
            &["request", "brief", "briefing", "local", "draft", p, "x"],
        );
    }
    for id in ["3", "4", "5", "6"] {
        d.run(0, &["approve", "brief", id, "checked"]);
        d.run(1, &["approve", "brief", id, "replay"]);
    }
    assert!(d.run(0, &["show", "brief"]).contains("pending 0"));
}

#[test]
fn task_and_skill_must_both_grant_exact_tool_action_and_spend() {
    let d = Demo::create(|t, s| {
        t["allowed_tools"]["unlisted"] = json!(["read"]);
        s["permissions"] = json!(["read", "write"]);
    });
    for (tool, p, cost) in [
        ("unlisted", "read", "0"),
        ("draft", "read", "0"),
        ("notes", "write", "0"),
        ("draft", "write", "1"),
        ("absent", "delete", "0"),
    ] {
        assert!(
            d.run(
                3,
                &["request", "brief", "briefing", "triage", tool, p, "x", cost]
            )
            .contains("Forbidden")
        );
    }
    d.run(1, &["approve", "brief", "1", "cannot override"]);
    d.run(
        1,
        &[
            "request", "brief", "briefing", "local", "draft", "shell", "x",
        ],
    );
    d.run(
        1,
        &[
            "request", "brief", "briefing", "unknown", "notes", "read", "x",
        ],
    );
    assert_eq!(d.inspect()["history"].as_array().unwrap().len(), 5);
}

#[test]
fn approval_bound_to_one_request_and_task() {
    let d = Demo::plain();
    d.write(2, "0");
    d.run(1, &["approve", "other", "1", "wrong task"]);
    d.run(1, &["approve", "brief", "1", "   "]);
    d.run(0, &["reject", "brief", "1", "wrong draft"]);
    d.run(1, &["approve", "brief", "1", "replay"]);
    d.write(2, "0");
    d.run(0, &["approve", "brief", "3", "ok"]);
    d.run(1, &["settle", "brief", "3", "1"]);
    d.write(2, "0");
}

#[test]
fn exact_cap_reservations_and_release() {
    let d = Demo::plain();
    assert!(d.write(3, "101").contains("OverBudget"));
    d.write(2, "100");
    d.run(0, &["approve", "brief", "2", "cap"]);
    d.write(3, "1");
    d.run(1, &["settle", "brief", "2", "101"]);
    d.run(1, &["outcome", "brief", "shipped", "0", "0", "0", "early"]);
    assert!(d.run(0, &["show", "brief"]).contains("reserved $1.00"));
    d.run(0, &["settle", "brief", "2", "99"]);
    d.run(1, &["settle", "brief", "2", "0"]);
    d.write(2, "1");
    d.run(0, &["approve", "brief", "6", "last cent"]);
    d.run(0, &["settle", "brief", "6", "1"]);
    d.write(3, "1");
    assert!(d.run(0, &["list"]).contains("available $0.00"));
    d.run(
        0,
        &[
            "request", "brief", "briefing", "local", "notes", "read", "free",
        ],
    );
}

#[test]
fn racing_approvals_cannot_double_reserve() {
    let d = Demo::plain();
    d.write(2, "70");
    d.write(2, "70");
    let mut children = ["1", "2"].map(|id| {
        d.command(&["approve", "brief", id, "ok"])
            .stdout(Stdio::null())
            .spawn()
            .unwrap()
    });
    let mut codes = children
        .each_mut()
        .map(|c| c.wait().unwrap().code().unwrap());
    codes.sort();
    assert_eq!(codes, [0, 3]);
    assert!(
        d.run(0, &["show", "brief"])
            .contains("reserved $0.70   available $0.30   pending 0")
    );
    d.run(1, &["approve", "brief", "1", "repeat"]);
    d.run(1, &["approve", "brief", "2", "repeat"]);
    assert_eq!(d.inspect()["history"].as_array().unwrap().len(), 4);
}

#[test]
fn unsigned_limits_and_estimate_floor() {
    let d = Demo::create(|t, s| {
        t["budget_cents"] = json!(u64::MAX);
        s["cost_estimate_cents"] = json!(1);
        t["approval_gates"] = json!([]);
    });
    for bad in ["0", "-1", "1.1", "18446744073709551616"] {
        d.write(1, bad);
    }
    d.run(
        2,
        &[
            "request", "brief", "briefing", "local", "draft", "write", "x",
        ],
    );
    d.run(0, &["reject", "brief", "1", "cancel"]);
    let max = u64::MAX.to_string();
    d.write(2, &max);
    d.run(0, &["approve", "brief", "3", "limit"]);
    d.run(0, &["settle", "brief", "3", &max]);
    d.write(3, "1");
    assert!(
        d.run(0, &["outcome", "brief", "killed", "0", "60", "0", "stop"])
            .contains("-$184467440737095516.15/hr")
    );
}

#[test]
fn corruption_is_not_silently_repaired() {
    let d = Demo::plain();
    d.write(2, "32");
    let mut task = d.inspect();
    task["history"][0]["verdict"] = json!("allowed");
    let path = d.0.path().join(".center/brief.json");
    fs::write(&path, task.to_string()).unwrap();
    assert!(
        d.run(1, &["show", "brief"])
            .contains("inconsistent decision")
    );
    d.write(1, "20");
    assert_eq!(fs::read_to_string(path).unwrap(), task.to_string());
}

#[test]
fn intake_fails_closed_and_routes_are_snapshotted() {
    let d = Demo::plain();
    d.run(1, &["new", "task.json", "pack.json"]);
    let mut t = d.inspect()["spec"].clone();
    for id in ["../escape", "new"] {
        t["id"] = json!(id);
        if id == "new" {
            t["approval_gate"] = json!(["read"]);
        }
        fs::write(d.0.path().join("task.json"), t.to_string()).unwrap();
        d.run(1, &["new", "task.json", "pack.json"]);
    }
    d.run(1, &["show", "../escape"]);
    for (role, name) in [
        ("triage", "economy-classifier"),
        ("coding", "strong-coder"),
        ("red_team", "independent-critic"),
        ("local", "local-instruct"),
    ] {
        assert_eq!(d.run(0, &["route", "brief", role]).trim(), name);
    }
}

#[test]
fn handoff_is_fresh_complete_and_uses_latest_test() {
    let d = Demo::plain();
    for kind in [
        "source",
        "quote",
        "file",
        "decision",
        "test_pass",
        "test_fail",
    ] {
        d.run(
            0,
            &["evidence", "brief", kind, "quote matches notes", "example"],
        );
    }
    d.run(0, &["handoff", "brief", "packet"]);
    d.run(1, &["handoff", "brief", "packet"]);
    let dir = d.0.path().join("packet");
    assert_eq!(fs::read_dir(&dir).unwrap().count(), 3);
    let read = |file: &str| fs::read_to_string(dir.join(file)).unwrap();
    assert!(read("SPEC.md").contains("strong-coder"));
    let log = read("EVIDENCE.md");
    for kind in [
        "Source", "Quote", "File", "Decision", "TestPass", "TestFail",
    ] {
        assert!(log.contains(kind));
    }
    assert!(read("ACCEPTANCE.md").contains("[FAIL #6] quote matches notes"));
    assert!(read("ACCEPTANCE.md").contains("[OPEN] draft under 50 words"));
}

#[test]
fn outcome_metrics_resume_and_close() {
    let d = Demo::plain();
    for status in ["parked", "shipped"] {
        assert!(
            d.run(0, &["outcome", "brief", status, "250", "0", "1", "ok"])
                .contains("n/a/hr")
        );
        d.write(1, "0");
        d.run(if status == "parked" { 0 } else { 1 }, &["resume", "brief"]);
    }
    d.run(
        0,
        &["outcome", "brief", "shipped", "250", "30", "4", "revised"],
    );
    assert!(
        d.run(0, &["list"])
            .contains("net $5.00/hr   4 stars   feedback revised")
    );
    d.run(1, &["outcome", "brief", "killed", "0", "1", "0", "changed"]);
}

#[test]
fn duplicate_tool_grants_do_not_replace_restrictions() {
    let d = Demo::plain();
    let spec = include_str!("../examples/task.json")
        .replace("\"brief\"", "\"second\"")
        .replace("\"notes\":", "\"notes\": [], \"notes\":");
    fs::write(d.0.path().join("ambiguous.json"), spec).unwrap();
    assert!(
        d.run(1, &["new", "ambiguous.json", "pack.json"])
            .contains("duplicate tool grant")
    );
}

#[test]
fn zero_budget_and_configured_read_gate() {
    let d = Demo::create(|t, _| {
        t["budget_cents"] = json!(0);
        t["approval_gates"] = json!(["read"]);
    });
    d.write(3, "1");
    d.run(
        2,
        &[
            "request", "brief", "briefing", "local", "notes", "read", "x",
        ],
    );
    d.run(1, &["outcome", "brief", "parked", "0", "0", "0", "pending"]);
    d.run(0, &["approve", "brief", "2", "read only"]);
    d.write(0, "0");
}

#[test]
fn unicode_blank_and_control_fields_fail_without_mutation() {
    let d = Demo::plain();
    for detail in ["\u{a0}", "\u{2003}", "\u{2028}", "\u{3000}", "a\u{85}b"] {
        d.run(1, &["evidence", "brief", "decision", "review", detail]);
    }
    d.run(
        0,
        &["evidence", "brief", "decision", "review", "\u{a0}東京"],
    );
    assert_eq!(d.inspect()["history"].as_array().unwrap().len(), 1);
}

#[test]
fn malformed_surrogates_cannot_be_rewritten_by_append() {
    let d = Demo::plain();
    let path = d.0.path().join(".center/brief.json");
    let invalid = fs::read_to_string(&path)
        .unwrap()
        .replace("Prepare", r"\udfff");
    fs::write(&path, &invalid).unwrap();
    d.write(1, "20");
    assert_eq!(fs::read_to_string(&path).unwrap(), invalid);
    fs::write(&path, invalid.replace(r"\udfff", r"\ud83c\udf31")).unwrap();
    assert!(d.run(0, &["show", "brief"]).contains('🌱'));
}

#[cfg(unix)]
#[test]
fn creates_private_parent_directories() {
    use std::os::unix::fs::PermissionsExt;
    let d = Demo::plain();
    let mut cmd = d.command(&["list"]);
    Command::env(&mut cmd, "CENTER_DIR", "private/child/state");
    assert!(cmd.output().unwrap().status.success());
    for part in ["private", "private/child", "private/child/state"] {
        assert_eq!(
            fs::metadata(d.0.path().join(part))
                .unwrap()
                .permissions()
                .mode()
                & 0o077,
            0
        );
    }
}

#[cfg(unix)]
#[test]
fn trailing_dot_creates_missing_directory_and_cannot_hide_a_symlink() {
    let d = Demo::plain();
    let run = |dir: &str| {
        let mut cmd = d.command(&["list"]);
        Command::env(&mut cmd, "CENTER_DIR", dir);
        cmd.output().unwrap().status.code().unwrap()
    };
    assert_eq!(run("one/."), 0);
    std::os::unix::fs::symlink("one", d.0.path().join("link")).unwrap();
    for dir in ["link", "link/", "link/."] {
        assert_eq!(run(dir), 1, "{dir}");
    }
}
