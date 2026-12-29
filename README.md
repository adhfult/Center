# Center

A local command center for agent work. Open tasks, choose a skill and model role, review individual actions, track a fixed budget and leave an evidence-backed handoff. Choose either full native CLI, Rust or Blood. They share version 1 JSON, locking, commands, role names, exit codes and Markdown handoffs. Each runs independently and offline.

See the [end-to-end comparison](docs/full-comparison.md) and [product roadmap](docs/roadmap.md).

**An approval is a recorded decision.** You operate any external tools yourself. Center has no shell executor, model client, posting integration, payment connection or background service.

## Try the sample

The synthetic demo uses Bash, grep, wc and mktemp. It creates a fresh temporary directory and prints its path. Each run is isolated. All dollars and outcomes in the sample are simulated.

```bash
# Rust 1.89+ and Cargo
bash examples/demo.sh

# Or Blood 0.0.26 with Clang 20, tested on Linux x86-64
bash blood/build.sh
bash examples/demo.sh blood
```

The demo reserves 75¢ against a $1 cap, blocks another 26¢ and denies publication. It records a 42¢ final cost, leaving 58¢ available. Two local checks verify the quote and word count. See the saved [spec](examples/sample/packet/SPEC.md), [evidence](examples/sample/packet/EVIDENCE.md), [acceptance](examples/sample/packet/ACCEPTANCE.md) and [task history](examples/sample/state/brief.json).

## Start your own task

Build Rust with `cargo build --release --locked` or Blood with `bash blood/build.sh`. Cargo may need to download dependencies on the first build. Add `--offline` if the crates are cached. For Blood put `blood` on PATH and set `BLOOD_CC` to your compatible Clang executable if needed. The Blood demo reuses an existing release build. Rerun the build script after source changes. Use a private directory for your data. The default is `.center` in the current working directory.

```bash
bin=./target/release/center
# For Blood use bin=./target/release/center-blood
export CENTER_DIR="$PWD/.center"
"$bin" new examples/task.json examples/skill.json
"$bin" list
"$bin" route brief coding
"$bin" request brief briefing coding draft write brief.md 75
```

The last command prints `Pending` and exits 2. Review the target, role, tool and maximum in `show`. On a fresh task the request is event 1. To follow the synthetic example, approve once and record the simulated cost. Use `reject brief 1 "reason"` instead if the request is unsuitable.

```bash
"$bin" show brief
"$bin" approve brief 1 "One local draft"
"$bin" settle brief 1 42
"$bin" evidence brief decision scope "Keep distribution manual"
"$bin" outcome brief parked 0 15 0 "Awaiting review"
"$bin" log brief
"$bin" handoff brief ./brief-packet
```

View your entire queue with `list`. Use `inspect ID` for the complete JSON, `resume ID` to reopen a parked task and `--help` for every command. `handoff` requires a new directory under an existing parent. It works mid-task too.

| Exit | Meaning |
|---|---|
| 0 | Successful command. For a request or approval, the action was allowed. |
| 1 | Invalid input, invalid transition or storage error. Inspect the log before retrying. |
| 2 | Request awaiting a decision. |
| 3 | Request forbidden or over budget. The denial is logged. |

## Configure work

Copy [task.json](examples/task.json) and [skill.json](examples/skill.json). Pass one or more skill files to `new`. The task snapshots all settings. Edit your input files for future tasks and choose a fresh ID. Use ASCII letters, digits, underscores and hyphens for task IDs, skills and tools, up to 64 characters.

| Task field | Purpose |
|---|---|
| `id`, `goal`, `constraints` | Stable handle, objective and human-readable boundaries |
| `budget_cents` | Hard task cap in whole US cents, including zero |
| `allowed_tools` | Exact tool name mapped to granted permissions |
| `approval_gates` | Permissions that require review in addition to mandatory gates |
| `acceptance` | Named checks to show in the handoff |
| `routes` | All four model labels below |

| Role | Intended use |
|---|---|
| `triage` | Cheap classification and intake |
| `coding` | Strong implementation model |
| `red_team` | Independent adversarial review |
| `local` | On-device or offline work |

Routes are configurable labels. The operator selects a role on each request. Center records the choice without contacting a provider.

A skill pack has `name`, `purpose`, `inputs`, `outputs`, `tools`, `permissions`, `tests` and `cost_estimate_cents`. Inputs, outputs and tests are lists of descriptions. Every requested action must be permitted by both the skill and the task's grant for that exact tool. The estimate is the default and minimum ceiling **per request**. Supply a higher ceiling when needed. Use a separate zero-cost skill for free work.

## Record results

- `evidence ID KIND REFERENCE DETAIL` supports `source`, `quote`, `file`, `test_pass`, `test_fail` and `decision`. Pair a quote with its source using the same reference. Use a file path as the reference for a change. Keep each field on one line.
- For test evidence, use the exact acceptance or skill test name as the reference. The latest reported result wins. Unverified criteria remain open. Test descriptions are plain text.
- `outcome ID STATUS REVENUE_CENTS MINUTES STARS FEEDBACK` records `shipped`, `killed` or `parked` after all pending requests and reservations are resolved. Repeat the same status with updated cumulative metrics to track later feedback. Net hourly return is (revenue − settled costs) × 60 ÷ minutes, rounded to cents. Zero minutes shows `n/a`.
- All evidence and outcomes are operator reports. Recording `shipped` never publishes anything or certifies that checks passed.

## Verify

```bash
cargo fmt --check
cargo clippy --locked --all-targets -- -D warnings
cargo test --locked
```

For both binaries run `bash comparison/check.sh`. This adds Blood lint, both release test runs, demos, shared-state checks and mixed-language races. Append `--bench` to repeat the [full comparison](docs/full-comparison.md) on Linux. The measurement helper is separate from both production binaries.

Read the [architecture](docs/architecture.md), [security model](docs/security.md) and [earlier policy-only comparison](docs/comparison.md).
