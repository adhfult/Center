# Operator guide

Examples use `center` as a short name for `target/release/center-blood`. The Rust executable accepts the same arguments. Use a new private `CENTER_DIR` for experiments. Every amount in a command is an integer number of US cents unless the argument explicitly says microcents.

## A five-minute review

```bash
export CENTER_DIR="$(mktemp -d)"
center new examples/task.json examples/skill.json
center preview brief briefing coding draft write draft.md 70 --json
center --op first request brief briefing coding draft write draft.md 70
center --op second request brief briefing coding draft write alternative.md 70
center inbox --needs approval,settlement --sort oldest
center costs brief
center explain brief 1
center --op review1 --at 2 --balance 100 approve brief 1 "One local draft"
center explain brief 2 --json
center costs brief 2 20
center desk
```

Run these commands individually. A pending request returns exit code 2. Preview never appends an event. On the second proposal, `original` shows 100¢ available while `current` shows 30¢ and a 40¢ shortfall. Event 3 explains the change. This assessment prices the original proposal again using today's balance. Check `pending` before attempting a decision. An approval that fails policy consumes its pending request. Resolve an unwanted proposal with `reject brief 2 "Use the first draft"`.

### Keyboard review

| Input | What it opens |
|---|---|
| `i` | Current inbox |
| `t brief`, `s brief` | Task details and frozen skills |
| `r brief 1` | Exact pending request, full target, risk, ceiling, original and current decision |
| `r` | Refresh the last selected request and ask again |
| `e brief`, `v brief` | Local evidence log and criterion statuses |
| `c brief`, `o brief` | Costs and latest observed return |
| `f draft` | Literal search |
| `q` | Quit |

Type uppercase `APPROVE` or `REJECT` followed by a nonempty reason. Enter alone defers. While the prompt waits, the store lock is released. Center checks the reviewed task, its funding source and all shared members again under lock. Changing a sibling or enrolling an independent task stops the decision even if the available amount stays the same. Use `r` to review again. Output uses no color or cursor escape codes. Long targets wrap in the terminal and appear in full as quoted text.

```sh
center inbox --task brief --needs approval --permission write --min-age 60 --min-cents 5 --max-cents 90 --json
center search "draft" --task brief --kind decision --label scope --json
center verify brief --json
center inspect brief
```

The inbox returns one row per pending decision or hold. It also flags failed checks and tasks waiting for evidence. The `review_support` row asks the operator to recheck stale advisory evidence even on a shipped task. A ready row is a cue to check `verify --strict`. Waivers count as outstanding in the inbox. `--min-age` is in seconds. The ceiling filters are inclusive. A partial scan sets `incomplete`, names invalid records and returns exit 1. Never infer that an incomplete queue is empty. The version 1 review JSON contract uses decimal strings for amounts, independent of on-disk task version. Search matches case-sensitive literal text or a task ID. Labels select the exact legacy evidence reference or public source key. Only public captures are searchable among linked proof records. Legacy text, including feedback, has no sensitivity marker and remains searchable locally. Use `log` for private review.

## Receipts and revisions

Prefix an event command with `--op KEY` for a task-scoped retry identifier. A replay with the same parsed action returns the original receipt and exit status, even if the revision, balance or funding context has since changed. Changing an argument under that key fails. A pending request receipt always describes that original submission. Use `show` to see whether the request is still pending. Omitted keys become reserved `event-N` IDs. Specify keys on the first attempt if a response could be lost. After an ambiguous unkeyed write, inspect the log before submitting anything else.

`--at` requires the stated number of events. `--balance` checks the minimum of the remaining task and envelope budgets. These options apply to task events only.

For an approval or rejection, open `center review-row ID REQUEST` first. Review the target and the funding line, then pass its exact `--funding HASH` alongside `--at` and `--balance`. The dashboard and desk do this for you. The same value appears as `tasks[].funding` in `summary --json`. The versioned fingerprint covers the task file, including each request. For a shared budget it also covers the pool name, cap, membership and every committed member file. An unrelated change in the pool may require another review. A mismatch leaves the proposal pending. For grouped tasks Center requires the fingerprint when either numeric guard accompanies a decision. A direct unguarded CLI decision deliberately accepts current state. The fingerprint is a check against stale views, never an authorization credential.

On a scope change, record `supersede ID REQUEST REASON` and submit a new request. `expire ID REQUEST REASON` explicitly closes abandoned proposals. Neither releases a reservation. The clock alone cannot invalidate or free a recorded decision.

## Cost reconciliation

- `costs brief` displays settled, reserved, pending demand and effective free cents. Pending proposals can sum to more than the cap. Advisory levels use (settled + reserved) / task cap at 50%, 80% and 100%. A zero cap is exhausted. `costs brief 2 20` projects two more units at 20¢ each. Only a new policy decision can authorize them.
- `usage brief 1 120 34 450 local-v1 41500000` records input tokens, output tokens, compute milliseconds, pricing version and 41.5¢. One annotation per authorized request. Divide by 1,000,000 and round up for comparison with the ceiling. This entry never debits funds. Reconcile against the actual bill in cents, for example `settle brief 1 42`. Use zero only after confirming cancellation. Holds older than 24 hours prompt review.
- `refund brief 1 5 "Correction"` reduces the settled amount by 5¢. `receipt brief 1 37 "Invoice 7"` records a reference matching the current net. It cannot create another settlement.
- If a 70¢ hold receives a reported charge of 75¢, record `incident brief 1 75 "Disputed"`. The hold stays in place. Center freezes further paid work on the task and every sibling until all disputes are resolved. `resolve brief 1 70 "Corrected invoice"` settles a correction within the original ceiling.
- Create an immutable group with `envelope week52 100 first second` for existing v2 tasks. Each task retains its own cap. A paid approval must fit both. `envelope` lists balances. Week names are operator labels. Start a fresh group with fresh tasks for another period. Midnight never releases funds, and children cannot be moved into another week. Keep groups small because a balance lookup replays every sibling.

### Confirm an external loss

If the provider confirms the full disputed 75¢, use `center --op bill7 loss brief 1 75 "Invoice 7" "Reviewed statement with provider"`. Supply the exact reported amount, supporting reference and reason. This records the original authorized 70¢ and a separate 5¢ external loss. It never raises the ceiling, initiates payment or verifies the reference. Keep sensitive billing details outside Center. Older clients that predate the `loss` event cannot replay tasks containing it. Update both engines before use.

- `costs ID` and `envelope` show disputed amounts, net external loss and any deficit. Exposure counts confirmed costs plus undisputed holds plus disputed charges, replacing each corresponding hold. On a 70¢ cap this example leaves a 5¢ deficit and zero available. A confirmed loss consumes remaining capacity on both the task and its group. Each task supports total confirmed costs plus holds up to 18,446,744,073,709,551,615¢. A larger reconciliation fails and leaves the dispute open.
- A `refund` applies to that request's excess first. A 3¢ credit here leaves 70¢ authorized plus a 2¢ loss. A further 72¢ credit restores the full balance. The original approval and charge remain visible in history.
- `summary --json` keeps the authorized net in `spent` and excess in `loss` as decimal cents. Add them for total cost. Human-readable spend and `outcomes` already include both. All outcome checkpoints validate the requested tasks and their shared siblings. An inconsistent group prevents its totals from appearing. Healthy unrelated groups remain readable unless the ledger itself is invalid.

### Confirm the starting balance

Before enrolling existing work, review `center summary --json`. Check that each task is outside any current group and has no disputed charges. Include any `loss` in your capacity calculation. For each member note its event count, held amount, total paid (`spent` plus `loss`) and maximum amount in cents. To bind a decision to that exact view, pass one `ID:REVISION:HELD:SPENT:CAP` argument per member. Use plain decimal integers without leading zeroes.

```sh
center envelope-checked week52 100 first:3:0:15:100 second:2:40:0:100
```

Here the first task has settled 15¢ and the second has reserved 40¢, leaving 45¢. Center checks each field and group membership under the workspace lock. A stale member, duplicate ID, conflicting group, or insufficient shared cap aborts the entire enrollment. Review the new snapshot before submitting again, even when the total is unchanged. The shorter `envelope NAME CAP TASK ...` command accepts the balances at execution time.

### Diagnose a changed group

Run `center envelope-status` to compare the last committed revision to each file on disk. The `--json` form returns a version 1 object with a `members` array. Each row has `group`, `id`, `expected`, `found` and `status`. A missing revision is `null`. A successful exit means the diagnostic ran. Check every status before accepting a group.

| Status | Next step |
|---|---|
| `ok` | The member matches its committed contents and passes replay. Use `doctor` to verify the entire workspace. |
| `legacy` | Reconcile balances and migrate to a fresh directory before editing the group. |
| `mismatch` | A different revision, changed bytes, invalid membership or failed replay requires investigation. Even formatting a JSON file changes its fingerprint. |
| `unreadable` | Check that the file is present, readable and valid JSON for the expected task ID. |

`center inspect ID` shows an individually replayable task even if a sibling or its ledger is damaged. Inspect and envelope-status leave interrupted writes untouched. Treat these records as evidence for reconciliation. An inconsistent member blocks the entire group in the queue and prevents new funding across the workspace. Center also refuses to migrate or back up a mixed group. Restore a trusted complete snapshot to a fresh directory and account for every change since that snapshot before resuming work.

## Upgrading a shared budget

Run `CENTER_DIR=/path/to/work center doctor` first. Check the resolved directory, task count and group count. A nonexistent directory fails inspection and stays absent. An empty workspace is labeled. An earlier budget without member fingerprints, including one with `v1/` enrollment markers, remains readable. It needs migration before any new group event.

1. Stop writers. Preserve the complete original, including hidden files. Reconcile the membership, actual costs and outstanding holds independently. Use a trusted full backup if a history or ledger is missing.
2. In the original workspace run `center migrate --preview`, then `center migrate NEW_DIR` for a fresh, unused directory outside the live workspace. Set `CENTER_DIR` explicitly for both commands. Migration keeps the source untouched.
3. Check `CENTER_DIR=NEW_DIR center doctor` and `CENTER_DIR=NEW_DIR center envelope`. Compare the actual members, settled charges, outstanding approvals and holds with the original. Preserve the separate `.dashboard/` folder when moving settings and plans. After reconciliation point both updated programs at the new copy. Earlier builds may reject the new fields.

For older interrupted enrollments, migration can complete a missing `v1/` marker only at the recorded enrollment revision. A conflicting marker, a later revision, or a mismatch with an existing fingerprint requires investigation. Never reconstruct a member by repeating intake.

### Interrupted writes

Each new membership uses a `v2/name/cap/revision` marker in the task. The private `.envelopes` file holds the enrollment revisions and each member's latest revision and SHA-256 fingerprint. Balances still come from replaying the member histories. Protect the ledger as carefully as the tasks because it can temporarily contain full task text.

1. Under the exclusive workspace lock, Center atomically installs and flushes the next ledger with a temporary `pending` list. Each entry records the previous fingerprint and the exact bytes to install. This manifest commits the intended change.
2. Center atomically writes and flushes the affected files. It then durably replaces the ledger again without the temporary list.
3. After a crash, `center doctor` or an ordinary task command first validates the entire affected group, checks that each affected file is still at its old or intended fingerprint, then finishes the committed writes. A third version or missing file stops recovery before any rewrite. Backup, restore and migration require a clean source. Run `doctor` before those commands.

After losing a response to an event, retry with the original `--op` and arguments to get the same receipt. For enrollment, inspect the group with `envelope` and `envelope-status` before retrying. If there is no group, review the members again. If a transaction fails verification, preserve the source for investigation.

## Recovery drill

```sh
center doctor
center migrate --preview
center backup snapshot
center restore snapshot candidate
CENTER_DIR=candidate center doctor
center handoff brief --preview --private --deterministic > original.txt
CENTER_DIR=candidate center handoff brief --preview --private --deterministic > candidate.txt
diff -u original.txt candidate.txt
```

Use new paths outside the live store. Protect any redirected files with a private directory or `umask 077`. The recovery commands validate membership and replay. Restoration checks the backup inventory, including task IDs, revision counts and envelope definitions, then reopens every staged task. A verified candidate is installed in a new directory. Nothing switches the active store. For a damaged task, restore a known good snapshot, compare its histories, approvals, evidence, holds and envelopes with the original, and account for any newer costs before explicitly choosing the candidate with `CENTER_DIR`. Never combine a task with an unrelated ledger.

`migrate NEW_DIR` upgrades a copy, retaining original sequence numbers. Its preview runs the conversion in memory and compares task details, log, spec and acceptance projections. The original v1 files stay in place. Both implementations can still read and update valid v1 tasks using legacy commands. Receipts, linked proof, observations and shared budgets require v2. To roll back, switch back to the preserved original after reviewing any post-migration work. That older copy lacks all subsequent changes. There is no automatic merge or destructive repair.

Retain a known good private backup before migration and until reconciliation is complete. Backups contain plaintext. The inventory detects missing records and truncated histories. Current grouped tasks also have exact content fingerprints. Ungrouped files lack this native same-revision check. Keep a separately protected checkpoint outside the workspace and reconcile it against trusted cost records. Replacing an entire workspace with an older, internally consistent copy or rewriting both files and hashes can evade local checks. An explicit selection by a trusted operator is essential.
