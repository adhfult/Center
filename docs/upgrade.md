# Center upgrade and verification guide

## Before opening existing work

Upgrade both CLIs and the dashboard together, restart the server and reload the browser. New v2 `loss` and `proof_critical` events require this release. Keep older copies for comparison and reconcile subsequent costs before considering a rollback. Preserve the entire dashboard folder and ledger with the tasks. New experiment designs separate first answers from assisted workflows. Older results are descriptive only. For new recommendations, review a [source map](insights.md) before collection. The [software qualification report](software-qualification.md) covers this change, recovery and dashboard response times.

Use both updated programs together. Preserve a complete copy of the workspace, including hidden files, before changing formats. Keep the original until you have reconciled costs and verified the new copy. A backup on the same drive is useful for testing restores. Keep another trusted copy elsewhere.

- **Existing shared budgets** remain readable. Follow [Upgrading a shared budget](operations.md#upgrading-a-shared-budget) before editing any member of an older group. Never replace a lost task by creating a new task with the same ID. If files are missing, use [a complete backup](recovery.md).
- **Older Rust records** with disallowed pasted characters may need the [copy-only repair tool](insights.md#repair-old-rust-only-text-on-a-copy). Review its preview first. A damaged ledger needs a complete backup.
- **Previously shipped tasks** can have open failures or outdated tests. Review **Evidence → Open problems** and recheck changed drafts. Shipment history stays intact even when verification changes.

## Try it in the dashboard

Start with `python3 -B dashboard/server.py --demo` and open [Center](http://127.0.0.1:4317/). The demo is disposable. The programs use the same task format. Switch to Rust with `--backend rust` on a new launch.

1. **Plan a task.** In **New task**, compare a skill with its earlier versions. Check tools and permission changes. Add a second skill if needed. Choose the test, expected value and target for each requirement that needs an enforced check. An output mapping in the skill editor describes coverage. Only a required test binds acceptance.
2. **Organize the work.** Use [Project plan and subtasks](planning.md) to set a milestone, due date, dependencies and estimate. Save a board view or a workflow template. Open **Task guide** to compare pending costs with available funds. Add only the steps you select and confirm. Planning metadata cannot authorize work.
3. **Review costs.** Open **Budgets** to check forecasts, then review membership and the permanent cap before creating a shared budget. The overview accounts for a group once. A reservation reduces the funds available to every member. Center never moves money.
4. **Check the work.** The overview separates missing tests from failed or outdated checks. Review the exact target before approving a request. From Evidence, flag a specific draft or quote when a mechanical pass misses a problem. Use the [proof guide](proof.md) to link earlier failure reports, resolve concerns and rerun stale tests. Search history from the search dialog.
5. **Check the result.** Record a shipment, then add a correction. Review the original and latest numbers in the private handoff. Use **Time unknown** if no measurement was taken. Review all three files before sharing. The shareable packet omits private feedback and proof text.
6. **Protect the workspace.** In **Workspace settings → Backups and recovery**, inspect the resolved path, create and verify a backup, then restore a fresh copy. Review memberships, balances and pending work before switching. The dashboard includes plans, templates, archived skills and settings in addition to native records.
7. **Compare performance.** The [evaluation lab](insights.md) keeps quality comparisons separate from policy regressions. Check paired results, unknown costs, budget stops, duplicate cases and unresolved reviews. Freeze a fresh comparison before gathering measurements. A blind ballot can be scored later. Recommendations cannot switch routes.

The [optional local model](dashboard.md#local-suggestions) is off by default. Center previews the task fields before each request. The checklist works without a model. Even a well-formed answer may contradict a requirement.

Visit [Today and Projects](workspace.md) for current priorities and connected evidence, **Simulation** to replay a decision, and **Knowledge** for explicitly reviewed facts. Read the [recovery guide](recovery.md) before restoring a checkpoint. A verified file copy may still be incomplete.

## What the release checks established

| Regression | Evidence |
|---|---|
| Missing member, missing ledger or interrupted enrollment | Both engines reject recreation of a reserved ID and block funding with incomplete membership. Thirty-two interruption checks per engine cover ledger, member and reservation writes. |
| Cross-engine text mismatch | Common invalid text, pasted separators and ordinary international text are exercised on intake, replay, observations and evaluation. |
| Manual failures disappearing behind passes | Open problems block strict verification even on shipped work. Resolving a problem leaves stale checks outstanding. Shareable packets exclude private reasons. |
| Conflicting financial reports | The mixed-engine rehearsal spends a 50¢ group limit, reports $10 revenue, $1 direct cost and one hour, then restores a backup. Both tasks still have zero available. The latest net is $8.50 per hour. |
| Repetition rewarded in a comparison | The native tests withhold a winner for duplicate holdouts, identical configurations and disqualifying stops. Quality and policy examples use invented data. |
| Repeated group reads | All 18 measured layouts opened each task file once. The [results](results.md) include latency, memory, lock wait and binary sizes. |
| Mistyped paths and incomplete backups | Native diagnostics reject nonexistent directories without creating them. Dashboard tests detect changed bytes, linked files, omitted settings and invalid archived configuration. |

From the source tree use `bash dashboard/check.sh` with both toolchains and Chromium available. The run includes formatting, Clippy, native tests, release builds, two Bash demos, 6,144 compact policy cases, 45,024 independent production expectations per engine, four writer orders, 12 mixed races, 57 adapter tests, both human trial fixture orders and 13 screens at five widths in both themes. The combined operator rehearsal is in `dashboard/test_rehearsal.py`. See the [architecture](architecture.md) and [security model](security.md) for guarantees and limitations.

## Remaining boundaries

- In the [local diagnostic](advisor.md#local-diagnostic-sample), five of six requests completed and the model ranked the intended priority first twice. The offline guide remains available.
- The scripted 20 decisions and five handoffs passed on both programs. The [timed human trial](qualification.md) remains separate. A scripted result provides no usability score or measured model-quality improvement.
- ARM64 correctness passed under QEMU. Use the device kit on actual hardware before drawing performance or capacity conclusions.
- The trusted single-user boundary still applies. Anyone with local access can act as the operator. A consistent rollback or removal of every trace of a group may escape detection. Reconcile real spending independently.
