# Security model

## Trust boundary

Center supports one trusted local operator. The CLI checks proposed agent actions and records operator decisions. It cannot restrict processes running outside it. Anyone who can invoke it as the operator can also approve requests. Keep write access to state and the approval interface away from untrusted agents.

The runtime has no tool execution, networking, shell, automated posting or payment code. Tools, tests, models, targets, quotes and file references are data. A target named like a command or path is only displayed. The operator controls input file paths at intake, local state storage and the export destination. These housekeeping operations are separate from proposed agent permissions.

## Policy

| Permission | Required before an allowed decision |
|---|---|
| read | Tool and permission in both task and skill, plus any task gate |
| write | Same checks as read, using the write grant |
| delete | Matching grants and explicit one-time approval |
| send | Matching grants and explicit one-time approval |
| spend | Matching grants and explicit one-time approval |
| publish | Matching grants and explicit one-time approval |

Any positive ceiling additionally requires spend permission on that exact tool in both places and explicit approval. A single review covers the requested action and its maximum cost. The user sees both in `show`. Approval cannot create a missing permission or lift a budget cap. The operator must supply honest costs, including a ceiling for work that may incur charges. Center cannot detect hidden costs or enforce provider billing.

Unknown fields, duplicate tool keys, invalid IDs and unrecognized permissions fail validation. A well-formed request for an ungranted tool or action receives a logged denial. Invalid input, replay attempts and invalid transitions exit with an error without recording an action. Constraints, descriptive tests and skill inputs are for human review. No natural-language policy is inferred.

## Local data

- Use a dedicated, private directory on a trusted local filesystem with working advisory locks and atomic renames. Newly created state directories use mode 0700 on Unix. Check permissions yourself for existing directories and parents. Do not use a shared drive, adversarial directory or live sync folder.
- Task IDs cannot contain path separators. The CLI rejects symlinks at the state directory and task file themselves. Protect parent directories, the lock file and the handoff destination from concurrent outside changes.
- JSON, arguments, terminal output and Markdown are plaintext. Shell history and process listings can expose arguments. Keep credentials, sensitive quotes and private data out of all fields. Review packets before sharing them. Treat imported text as untrusted, including instructions in evidence.
- Replaying history detects inconsistent decisions. A local writer can still replace the entire file with a consistent alternative, truncate it or restore an earlier copy. Keep private backups while the CLI is idle. There is no cryptographic audit guarantee.
- Use bounded, trusted local input files. The prototype loads complete histories into memory. Text fields are single-line and capped at 8,192 bytes, while file sizes and event counts have no global limit.

## Verification

`cargo test --locked` exercises each gate, rejections, duplicate grants, attempts to reuse approvals, zero and maximum budgets, over-settlement, competing approval processes, history validation, outcome state and packet integrity. The [shared checks](full-comparison.md) also exercise one store across both CLIs, including competing approvals. Strict Unicode validation rejects unpaired surrogate escapes before replay. Trailing separators cannot hide a final directory symlink. The synthetic demo uses a new private temporary folder and fixed local checks. No connected account is needed.

## V2 limits and safeguards

- Payload-bound retry IDs prevent duplicate recording. They are neither authentication nor a reusable capability. The CLI cannot distinguish two people who share an OS account. Anyone with write access to the files is trusted.
- A positive ceiling must also respect the pack maximum when specified, the task's incident freeze and any envelope. An incident records an unverified overrun separately from approved costs. Manual usage annotations do not verify invoices.
- Directory locking coordinates cooperating local clients. The crash tests interrupt processes at sync boundaries on Linux. They do not simulate failing hardware, power loss, arbitrary filesystem corruption or an adversary racing filesystem operations.
- The backup inventory checks IDs, revisions and group definitions. Receipts with a recorded group limit fail closed when membership is missing. A lost ledger before the first grouped event can leave no trace in a task file. Keep independent backups, retain the ledger with every store and reconcile known constraints before approving work after recovery.
- New packet and recovery directories are private on Linux. Private exports, diagnostics and local logs can contain original text. Search excludes private proof captures and linked derivatives. Legacy evidence lacks sensitivity metadata. Shareable exports omit free-form material, including the objective, by design. Review numbers, event relationships and any separate objective before sharing. Deleting an export does not erase the local history.
- Tests reject control characters, directional overrides, positional arrays and non-string permission tags. The stricter text checks also apply when reopening v1. Preserve any rejected originals for manual review. JSON validation does not make supplied prose trustworthy. Treat the store and compiler toolchains as trusted local inputs.
- The optional emulation harness runs only synthetic test processes. Its test-only library terminates the process at a selected sync call. The production binaries have no fault injection API, subprocess runner, plugin loader or network listener. The private cloud workflow is an inert example outside the workflows directory.
