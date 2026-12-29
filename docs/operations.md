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

Type uppercase `APPROVE` or `REJECT` followed by a nonempty reason. Enter alone defers. While the prompt waits, the store lock is released. A changed task revision or changed effective balance stops the decision. Use `r` to review again. Output uses no color or cursor escape codes. Long targets wrap in the terminal and appear in full as quoted text.

```sh
center inbox --task brief --needs approval --permission write --min-age 60 --min-cents 5 --max-cents 90 --json
center search "draft" --task brief --kind decision --label scope --json
center verify brief --json
center inspect brief
```

The inbox returns one row per pending decision or hold. It also flags failed checks and tasks waiting for evidence. A ready row is a cue to check `verify --strict`. Waivers count as outstanding in the inbox. `--min-age` is in seconds. The ceiling filters are inclusive. A partial scan sets `incomplete`, names invalid records and returns exit 1. Never infer that an incomplete queue is empty. The version 1 review JSON contract uses decimal strings for amounts, independent of on-disk task version. Search matches case-sensitive literal text or a task ID. Labels select the exact legacy evidence reference or public source key. Only public captures are searchable among linked proof records. Legacy text, including feedback, has no sensitivity marker and remains searchable locally. Use `log` for private review.

## Receipts and revisions

Prefix an event command with `--op KEY` for a task-scoped retry identifier. A replay with the same parsed action returns the original receipt and exit status, even if `--at REVISION` or `--balance CENTS` has since changed. Changing an argument under that key fails. A pending request receipt always describes that original submission. Use `show` to see whether the request is still pending. Omitted keys become reserved `event-N` IDs. Specify keys on the first attempt if a response could be lost. After an ambiguous unkeyed write, inspect the log before submitting anything else.

`--at` requires the stated number of events. `--balance` checks the minimum of the remaining task and envelope budgets. These options apply to task events only. On a scope change, record `supersede ID REQUEST REASON` and submit a new request. `expire ID REQUEST REASON` explicitly closes abandoned proposals. Neither releases a reservation. The clock alone cannot invalidate or free a recorded decision.

## Cost reconciliation

- `costs brief` displays settled, reserved, pending demand and effective free cents. Pending proposals can sum to more than the cap. Advisory levels use (settled + reserved) / task cap at 50%, 80% and 100%. A zero cap is exhausted. `costs brief 2 20` projects two more units at 20¢ each. Only a new policy decision can authorize them.
- `usage brief 1 120 34 450 local-v1 41500000` records input tokens, output tokens, compute milliseconds, pricing version and 41.5¢. One annotation per authorized request. Divide by 1,000,000 and round up for comparison with the ceiling. This entry never debits funds. Reconcile against the actual bill in cents, for example `settle brief 1 42`. Use zero only after confirming cancellation. Holds older than 24 hours prompt review.
- `refund brief 1 5 "Correction"` reduces the settled amount by 5¢. `receipt brief 1 37 "Invoice 7"` records a reference matching the current net. It cannot create another settlement.
- If a 70¢ hold receives a reported charge of 75¢, record `incident brief 1 75 "Disputed"`. The hold stays in place and the task freezes further paid decisions. `resolve brief 1 70 "Corrected invoice"` settles only a corrected amount within the original ceiling. An unresolved overrun remains explicit. The ledger cannot enforce external billing.
- Create an immutable group with `envelope week52 100 first second` for existing v2 tasks. Each task retains its own cap. A paid approval must fit both. `envelope` lists balances. Week names are operator labels. Start a fresh group with fresh tasks for another period. Midnight never releases funds, and children cannot be moved into another week. Keep groups small because a balance lookup replays every sibling.

## Upgrading a shared budget

Run `CENTER_DIR=/path/to/work center doctor` first. Check the resolved directory, task count and group count. A nonexistent directory fails inspection and stays absent. An empty workspace is labeled. An older shared budget can be readable and internally consistent yet still need migration before a new positive-cost request or approval.

1. Stop writers. Preserve the complete original, including hidden files. Reconcile the membership, actual costs and outstanding holds independently. Use a trusted full backup if a history or ledger is missing.
2. In the original workspace run `center migrate --preview`, then `center migrate NEW_DIR` for a fresh, unused directory outside the live workspace. Set `CENTER_DIR` explicitly for both commands. Migration keeps the source untouched.
3. Check `CENTER_DIR=NEW_DIR center doctor` and `CENTER_DIR=NEW_DIR center envelope`. Compare the actual members, settled charges, outstanding approvals and holds with the original. Preserve the separate `.dashboard/` folder when moving settings and plans. After reconciliation point both updated programs at the new copy. Earlier builds may reject the new fields.

Both engines write the ledger first, with an `enrolled_at` revision for each member, then atomically add a v2 task field `enrollment` of the form `v1/name/cap/revision`. The workspace lock covers the entire operation. After an interruption, a fresh migration can complete a missing marker only if the task remains at that recorded revision. A conflicting marker or a later revision requires investigation. The process cannot recover a lost history. Never reconstruct a member by repeating intake.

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

Retain a known good private backup before migration and until reconciliation is complete. Backups contain plaintext. The inventory detects missing records and truncated histories, but cannot authenticate a same-length replacement. An explicit selection by a trusted operator is essential.
