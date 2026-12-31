# Center

**Center 0.3.5** · [Reviewer decisions and navigation under load](docs/v035.md) · [0.3.4 results](docs/v034.md) · [0.3.3 results](docs/v033.md) · [0.3.2 results](docs/v032.md) · [0.3.1 audit](docs/v031.md) · [0.3 results](docs/v03.md) · [0.2.2 results](docs/v022.md) · [Gambit design comparison](docs/gambit.md) · [0.2.1 results](docs/v021.md) · [Walk through the new workspace](docs/v02.md) · [Read the 0.2 engineering review](docs/v02-audit.md)

A local command center for agent work. Open tasks, choose a skill and model role, review individual actions, track a fixed budget and leave an evidence-backed handoff. Blood is the primary native CLI. Rust independently implements the same commands, locking and JSON histories. New tasks use v2. Both CLIs still replay and update v1.

Open **Task guide → Independent proposal review** to compare conflicting passages, retry unfinished requirements or save a private review. **Handoffs → Cost breakdown** reconciles requests with recorded totals. **Backups and recovery** separates verified history advances from possible conflicts. These tools work with both native engines. Model review is optional.

Use [Today and Projects](docs/workspace.md) to follow deadlines and dependencies. Review [shared budgets](docs/operations.md#upgrading-a-shared-budget), [local suggestions](docs/advisor.md) and [blinded experiments](docs/insights.md) before relying on them. The notebook is manual. Simulation opens on recorded history. Proposed changes run in temporary copies.

Start with the [operator guide](docs/operations.md), [implementation record](docs/implementation.md), [software checks](docs/software-qualification.md), [previous stress tests](docs/response.md), [earlier Activity results](docs/activity.md), [native comparison](docs/results.md) or [research and roadmap](docs/roadmap.md).

**An approval is a recorded decision.** You operate any external tools yourself. Neither CLI executes commands, calls models, publishes or pays. The optional dashboard advisor sends reviewed fields only to a local model you configure. It cannot act on suggestions.

**Start with the [upgrade guide](docs/upgrade.md)** for the new planning tools, shared budgets, recovery, evaluation lab and verification results. If you have existing shared budgets, read the [migration steps](docs/operations.md#upgrading-a-shared-budget) before writing to an existing group.

The [release checklist](docs/qualification.md#field-trial-checklist) separates automated checks from native-device and human evidence. Upgrade both engines before recording an excess charge or a required claim. Older binaries cannot replay these newer events.

## Verify a local installation

Run `python3 -B dashboard/verify_kit.py` after building both CLIs or extracting a dashboard kit. It checks both writer orders against fixed balances and compares two valid backup generations. All records live in a disposable folder.

For existing work, save a [trusted checkpoint](docs/recovery.md#keep-an-independent-checkpoint) separately from each backup. After restoring a copy, compare it before approving new costs. For [model comparisons](docs/insights.md), freeze the source map before collecting answers. Press Tab then Enter to skip navigation or Ctrl+K to search.

## Open the graphical dashboard

Start in **Needs your attention** to review requests, confirm held costs and check changed evidence. The sidebar tells you whether your workspace is temporary. Settings includes the local engine name for troubleshooting. Use `center summary --json` for the same read-only, versioned overview from either CLI. The summary excludes private evidence text but still contains task and financial details.

From this workspace or the extracted Linux x86-64 dashboard kit, run

```bash
python3 -B dashboard/server.py --demo
```

Open [Center on this device](http://127.0.0.1:4317/). The demo runs Blood with 15 synthetic tasks and discards changes on stop. Select the moon for dark mode, or press Ctrl+K to find a task. Open **Approvals** and review the checkout audit to see policy and cost checks.

For a persistent workspace, stop the demo with Ctrl+C and run `python3 -B dashboard/server.py --store .center`. Reload the page after any restart. Add `--backend rust` to use the independent Rust binary. Keep the listener private on a trusted single-user machine. Local processes can access it.

From source, build the selected CLI first with `bash blood/build.sh` or `cargo build --release --locked`. Build web assets once with `npm ci --prefix dashboard && npm run build --prefix dashboard`. See the [dashboard guide](docs/dashboard.md) for workflows, tests, offline use and data limits.

To try a fixed acceptance test, open **Evidence**, select **Audit checkout accessibility** and choose **Run test** under the word limit. For your own task, use **New task → Required tests**. Pick one test per requirement you want to lock in and check the preview. See the [guided example](docs/dashboard.md#require-a-specific-test) or [CLI walkthrough](docs/proof.md#require-a-specific-test).

## Try the CLI sample

The synthetic demo uses Bash, grep, wc and mktemp. It creates a fresh temporary directory and prints its path. Each run is isolated. All dollars and outcomes in the sample are simulated.

```bash
# Blood 0.0.26 with Clang 20, tested on Linux x86-64
bash blood/build.sh
bash examples/demo.sh

# Compatible Rust 1.89+ and Cargo
bash examples/demo.sh rust
```

The demo reserves 75¢ against a $1 cap, blocks another 26¢ and denies publication. It records a 42¢ final cost, leaving 58¢ available. Two local checks verify the quote and word count. The saved v1 compatibility fixture contains the same scenario. See the [spec](examples/sample/packet/SPEC.md), [evidence](examples/sample/packet/EVIDENCE.md), [acceptance](examples/sample/packet/ACCEPTANCE.md) and [task history](examples/sample/state/brief.json).

The [v2 review sample](examples/review/private/SPEC.md) uses a 90¢ shared envelope within the $1 task budget. Its [evidence](examples/review/private/EVIDENCE.md) records a 75¢ hold, a 16¢ refusal and a 42¢ settlement. That leaves 48¢ available. Both implementations verified the [acceptance checks](examples/review/private/ACCEPTANCE.md). Compare the [shareable evidence](examples/review/shareable/EVIDENCE.md) with the private packet. Copy the whole sample directory, including `.envelopes`, before opening it as a task store.

## Start your own task

Build Rust with `cargo build --release --locked` or Blood with `bash blood/build.sh`. Cargo may need to download dependencies on the first build. Add `--offline` if the crates are cached. For Blood put `blood` on PATH and set `BLOOD_CC` to your compatible Clang executable if needed. The Blood demo reuses an existing release build. Rerun the build script after source changes. Use a private directory for your data. The default is `.center` in the current working directory.

```bash
bin=./target/release/center-blood
# For Rust use bin=./target/release/center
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

Use the keyboard dashboard with `"$bin" desk`. Review pending items with `"$bin" inbox --needs approval,settlement`. Propose an action with `preview` before recording it, or look back with `explain ID REQUEST`. Only use `--shareable` after inspecting the handoff preview. The default profile contains the full private history.

| Workflow | Commands and examples |
|---|---|
| [Draft and compare packs](docs/intake.md) | init, pack diff, pack import, validate, repeat |
| [Review, reconcile and recover](docs/operations.md) | desk, inbox, search, costs, envelope, doctor, backup, restore, migrate |
| [Check evidence and export](docs/proof.md) | proof, verify --strict, handoff --preview |
| [Compare outcomes and route options](docs/insights.md) | observe, stop, outcomes, evaluate |
| [Test another device](docs/qualification.md) | Native Linux check, emulation and human pilot |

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
| `required_tests` | Optional [versioned test rules](examples/required-tests.json) for task or skill requirements. Expectations appear in local task summaries. |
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
- For test evidence, use the exact acceptance or skill test name as the reference. Legacy reports use the latest result by label. Strict readiness requires linked checks against current revisions. Test descriptions are plain text.
- `outcome ID STATUS REVENUE_CENTS MINUTES STARS FEEDBACK` records `shipped`, `killed` or `parked` after all pending requests and reservations are resolved. Repeat the same status with updated cumulative metrics to track later feedback. Net hourly return is (revenue − settled costs) × 60 ÷ minutes, rounded to cents. Zero minutes shows `n/a`.
- All evidence and outcomes are operator reports. Recording `shipped` never publishes anything or certifies that checks passed.

## Verify

```bash
cargo fmt --check
cargo clippy --locked --all-targets -- -D warnings
cargo test --locked
```

For both binaries run `bash comparison/check.sh`. This adds Blood lint, both release test runs, demos, shared-state checks and mixed-language races. Append `--bench` to repeat the [full comparison](docs/results.md) on Linux. The measurement helper is separate from both production binaries.

Read the [architecture](docs/architecture.md), [security model](docs/security.md) and [earlier policy-only comparison](docs/comparison.md).
