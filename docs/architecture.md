# Architecture

Blood is primary. Both Blood and Rust implement independent, synchronous, single-operator CLIs. Every invocation reads the same local task format. No database daemon, background worker, provider account or model runtime is required.

```text
Task JSON + skill packs  →  validated snapshot
                                  ↓
CLI command  →  locked task  →  replay history  →  evaluate one action
                                  ↓                       ↓
                         dashboard / packet     persist decision and snapshot
```

## Components

| Path | Responsibility |
|---|---|
| `dashboard/src/` | TypeScript and React screens, keyboard controls, charts and ZIP export of previewed bytes |
| `dashboard/server.py` | Optional loopback HTTP adapter for a single store and a single release binary |
| `dashboard/demo.py` | Synthetic histories for an empty temporary directory, checked with native replay |
| `src/main.rs` | Command parsing, exit status, event timestamps and reporting |
| `src/model.rs` | Versioned types, validation, grant intersection and task transitions |
| `src/lib.rs` | Side-effect-free decision function shared with the Rust comparison driver |
| `src/store.rs` | Exclusive file lock, snapshot reads and atomic replacement |
| `src/report.rs` | Queue, task details, event log, outcome calculations and Markdown |
| `blood/main.blood` | Blood argument parsing, exit status, locking and dispatch |
| `blood/model.blood` | Typed JSON, grants, approval checks, reservations and replay |
| `blood/store.blood` | Strict Unicode handling, private directories, atomic writes and packet staging |
| `blood/report.blood` | Dashboard, metrics, human-readable log and Markdown generation |
| Blood and Rust modules named `review`, `desk`, `budget` | Structured decisions, keyboard session, cost reconciliation and envelopes |
| Paired `intake`, `proof`, `insights` and `recovery` modules | Drafts, revision checks, offline evaluations and verified copies |
| `comparison/full.py` | Shared scenarios, mixed-language checks and measurement orchestration |
| `comparison/main.blood` | Historical standalone microbenchmark, independent of the production CLI |

Rust supports a native CLI with standard file locks. Serde decodes a strict JSON format, tempfile provides same-directory staging and anyhow adds context to command errors. Blood uses the compiler's standard library for JSON, filesystem operations, clocks and exact arithmetic. Neither CLI launches the other. Rust stores indented JSON and Blood writes compact JSON. Compare parsed values to avoid treating whitespace as a state change.

The advisory lock is the same `.lock` file in both builds. Blood opens the exact file and takes an exclusive whole-file lock. Both reject a symlink at the final state directory even with a trailing slash. New tasks check for collisions under lock. Rust also uses no-clobber installation. The store assumes no other writer bypasses that lock.

## Graphical dashboard

The optional browser client uses a standard-library Python adapter so both release CLIs can serve the same screens without duplicating policy in a third language. The adapter binds to loopback, serializes API calls and invokes only fixed native commands. It imports no provider SDKs. Task intake, preview, explanation, mutation, verification and packet generation all go through the selected binary.

Both engines implement `summary --json` version 1 under the same native lock as the inbox. Each task has its spec, skills, exact balances as decimal strings, criterion results and an activity list. Evidence, proof text and other unneeded events become timestamped placeholders so request numbers still match. The adapter caches one projection in process memory, invalidates it when task files or the shared ledger change, and retries scans when file fingerprints change. Opening a task requests its original history with `inspect` after checking the displayed revision, balance and funding fingerprint. An intervening write invalidates this read. This display cache is disposable. Each dashboard task event rechecks revision, available cents and the reviewed funding fingerprint under the store lock. Amounts cross the browser boundary as decimal strings and use BigInt for accounting. Charts use approximate numeric coordinates.

The adapter stores saved and archived skills, route defaults and [planning metadata](planning.md) in `.dashboard/`. Skill and route records use native validation. Planning has separate graph and revision checks. The adapter compares the previous value under the store lock before replacing a record. The [backup workflow](recovery.md) includes these files. Snapshots and restored copies use separate private directories. Model suggestions run outside both locks with preflight and postflight checks. The offline lab stages submitted data for native evaluation. A packet is staged in a new temporary directory. The adapter checks revision, effective balance, funding fingerprint and file generation. On download, the browser requests the same snapshot again and requires all three strings to match the reviewed preview before packaging them. See the [dashboard guide](dashboard.md) for deployment-free operation.

## State and ordering

Each task lives in `CENTER_DIR/ID.json`. Versions 1 and 2 store the original spec, skill packs and ordered events. V2 adds a receipt to every event. Each contains a task-scoped operation ID, rule code and optional pre-decision envelope balance. A request references the immutable pack and route by name, avoiding duplicated fields that might disagree. An event number is its one-based position, unique within the task. Unix seconds supply context. The event order determines precedence even if the clock moves backward.

On every load the CLI validates the snapshot and replays events to rebuild pending requests, reservations, settled cost and the latest outcome. Replay recomputes policy decisions and checks stored verdicts. Changing policy semantics requires a new version or migration. The CLI exposes no history edit command.

A single advisory lock covers all tasks, including reads and exports. A writer creates a temporary file on the same filesystem, writes and syncs it, then installs the new version and syncs the directory on Unix. New tasks use no-clobber creation. A crash before replacement leaves the previous file available. Check `log` after an ambiguous write failure before retrying.

This trades throughput for simple, inspectable state. Replay and file replacement grow with task history. The dashboard reads every task. Revisit the design if long histories or concurrent writers make these operations slow.

## Request lifecycle

1. Validate task status, pack, role, tool name, target and cost floor. Find the intersection of the pack and task grants.
2. Evaluate permissions, then available funds, then approval requirements. The result is `Forbidden`, `OverBudget`, `Pending` or `Allowed`.
3. A pending request holds no funds. A reviewer may reject it or approve the exact recorded fields. Approval rechecks the same policy under the lock. An over-budget approval consumes the pending request and logs the denial. Submit a new request to try again.
4. A positive approved ceiling creates a reservation under the original request number. Settle it once with an actual cost from zero through the ceiling. Zero cancels an unused reservation. Free allowed requests need no settlement.
5. Only tasks with no pending requests or reservations can record an outcome. Parked tasks can resume. Their earlier metrics remain in the history.

The authorization invariant is `authorized settled + reserved ≤ budget`. A confirmed excess is tracked separately. Available funds subtract excess, saturate at zero and stay at zero across a shared budget during an open dispute. Comparisons use the available balance before adding the ceiling. This avoids overflowing an unsigned sum, even at the largest representable budget. Rust uses signed 128-bit intermediates for hourly rates. Blood uses the standard library BigInt for the unsigned magnitude before restoring the sign. Both round half cents away from zero.

## Handoff

An export takes one locked snapshot and writes a temporary sibling directory. Renaming the directory makes the complete packet visible together. `SPEC.md` describes the task and available skills. `EVIDENCE.md` includes decisions, denials, costs, evidence and outcomes. `ACCEPTANCE.md` combines task criteria and skill test names with latest test references, open items and outstanding work. Legacy reports share results by label. V2 proof checks reference criterion IDs and prior event numbers. An artifact replacement makes old checks stale. The shareable renderer enumerates safe fields and marks withheld details.

## Shared balances and retries

Each entry owns the consequences of its decision. A group is an immutable cap and set of v2 members in `.envelopes`. Center holds the same directory lock across group validation, replay and replacement of one task. The aggregate comes from authorized settlement, net excess and holds in child histories. Reported charges replace their disputed holds when computing exposure. There is no second writable parent balance that could diverge in a crash. A summary builds a temporary projection under lock, replaying each member once before computing group balances and projecting rows. Failed projections mark the scan incomplete. A new cost-bearing request or approval checks the workspace for inconsistent membership, even when its own task appears independent. This extra scan trades write throughput for protection against missing ledgers. See [group measurements](results.md).

Committed member revisions and SHA-256 hashes pin exact task file bytes. Both engines preserve those bytes across backup and restore. A new group or change to a member first commits its intended bytes and prior identity under the same lock in the group manifest. Installation flushes affected children and clears pending data only after success. Recovery revalidates all members, synchronizes the manifest directory, and finishes a committed change idempotently. This is a redo protocol. The durable transaction history remains in member receipts. A fully consistent older copy requires an independent checkpoint. See [interrupted writes](operations.md#interrupted-writes).

During historical replay, a receipt supplies the shared balance that was visible when the event was accepted. Today's balance is recalculated from the group before a new decision. Replay verifies event numbers, uniqueness, verdict and rule. It does not reconstruct an independent global ordering of child updates. Restoring only individual files from different snapshots can give an inconsistent view. Restore the entire store.

A retry key is checked before revision, funding and balance preconditions so an interrupted successful decision returns the original receipt. All other requests pass the current policy. A keyboard review releases the lock while awaiting human input, then reacquires it and checks the revision, available cents and funding fingerprint before applying the action. The fingerprint is computed from the current task file or the full set of group heads, cap, member identities and selected task. This catches enrollment even when the effective balance stays the same.

## Evidence and reports

V2 task specs can include `required_tests` with its own format version 1. Older binaries reject the unknown field. Both current engines understand earlier test definitions. Older shared budgets need migration before new group events. See the [upgrade procedure](operations.md#upgrading-a-shared-budget). Each rule names a frozen criterion by position, a built-in method, an exact string expectation and a target. Both engines validate the complete task at creation and replay. Each check or waiver resolves its target through previously validated events before append and during replay. The existing revision projection still determines freshness. A verification row includes `required_test` only when specified. The dashboard uses the task definitions to guide entry.

The proof projection evaluates inert supplied text. A correction withdraws an earlier record without deleting it. Strict verification is computed independently of shipment. The evaluation layer binds a collector run, exact suite bytes, configurations and individual inputs before scoring. A blinded review uses held-out cases for rating comparisons, with disputed keys and unsupported answers considered across the study. Any recommendation remains advisory. Outcome checkpoints are explicit cumulative reports. No provider integration or implicit activity capture is involved.

## Dashboard projection

The adapter computes coordination in dependency order for a full refresh. A background check can present its previous display identifier. The adapter checks the native file identities twice around the read, including the shared ledger, and reads plans, archived skills, defaults and routing choices before testing for a match. The identifier covers those inputs and the engine, mode and configured local model. A match saves the projection and JSON transfer. Explicit refreshes still request a full view. Clock and notebook views refresh separately. The identifier never authorizes any operation. A changed task summary invalidates the selected detail even when event count and available cents match.

A full view returns waiting tasks, open step counts, unavailable state, operational readiness and verified completion alongside the unchanged native verification and outcome. The CLI has no dependency on dashboard planning files. The browser presents these independent facts together. See [workspace semantics](workspace.md).

The notebook and experiment files use revision or record comparisons under the same configuration lock as plans. The notebook loads explicitly. Experiments use a frozen design and a single collection per run. Repeat measurements receive new identities. Historical simulation reads validated receipts and balances from a single workspace generation, discarding results on concurrent modification. Proposed changes build disposable stores and call the selected engine for each replayed decision. Neither simulation nor experiment reports grant access to tools or models.

## Version 0.2

Daily issues, agent profiles, cost forecasts and deadline ordering are projections of the same locked native summaries and planning records. Replay uses detail records only after a reviewed task opens. The shared interface keeps native accounting and event replay identical on Blood and Rust. Lesson entries use the notebook's existing explicit write, replace and remove protocol. The optional reviewer shares the guide's bounded transport, with a separate fixed local alias, validation schema and cancellation slot. See [the workflow guide](v02.md).

## Incremental dashboard refresh

Automatic polls and refreshes after writes can opt in with `incremental: true` and `ifCurrent`. A manual refresh always requests a complete snapshot. The adapter retains a single in-memory display generation. It checks both filesystem fingerprints, validates the settings and re-reads the plan as before. A native file change triggers a complete native summary under the existing lock. It then compares the projected rows, including work status, sibling funding and redacted history, with that generation. The transport can send only changed tasks. The native read still covers the whole store.

A delta contains `deltaFrom`, the full ordered `taskOrder`, changed `tasks` and all current workspace metadata. A missing generation, incomplete store, damaged plan or change to every task returns a full response. A stale browser response cannot replace a newer request. The client reconstructs membership before validating every inbox row against its task. A failed merge blocks actions and invalidates the local marker. The next refresh asks for a full snapshot. The display generation is never used for authorizing actions. See [measurements](v022.md).

## Review sessions and cost breakdowns

The shared adapter owns the [0.3 review workflow](v03.md). Session lookup, task snapshot validation and assigning an attempt happen under the adapter lock. Network I/O occurs after releasing it. The cancellable job exists before that release. Completion takes the lock again and checks session identity, attempt identity and pinned task inputs. Changing the proposal or closing its guide requests session disposal. Each attempt records its own status. A model response can populate ratings or add a counterexample, with no native write path. Manual comparisons convert UTF-16 browser selections to Unicode code point offsets, then validate both passages against the original text on the server.

Handoff costs come from replayed request events. The display groups net settlements, losses and open holds by operator-selected purpose and compares the totals against the native projection. Shared budgets use all members. A discrepancy suppresses the breakdown. The display never reserves, settles or refunds money. Labels exist only while viewing a breakdown.

## Version 0.3.1

For compact native summaries at least 256 KiB long, the adapter keeps the previous serialized task rows and their decoded objects in process memory. Each candidate must match the exact task JSON at the same position, including nested values. An edit or reorder triggers normal decoding there. It parses the outer object and inbox on each new summary, checks separators and duplicate keys, and falls back to full decoding for unfamiliar layouts. Treat decoded rows as immutable. A projection adds display information to a separate dictionary. This trades memory for less repeated parsing and does not change the native lock, replay, funding or proof rules.

First reviews use an ordered map of up to 64 numbered passages. Concatenation in insertion order recovers the original proposal, including whitespace. The model selects a passage ID or zero. Center derives a single focus from the requirement or asks the model to select from its parts when several are available. A compound requirement cannot get an automatic positive. A passage over 160 characters is withheld instead of shortened. The independent challenge still takes the original string with one requirement and validates two distinct excerpts. See the [comparison and limitations](v031.md).

## Version 0.3.2

The dashboard uses vertical flex containers for project groups and milestones. This removes nested single-column grid sizing when switching between retained landing pages. Card count, page size, selection, focus and access to all Activity choices stay the same. Route changes no longer read the window scroll position between layout changes and heading focus.

The guide, first review and independent challenge use the same local inference slot. A Linux abstract Unix socket name is bound for the life of each model call. Binding is atomic across separate dashboard processes for the same effective environment and user. This also works for a demo and a normal workspace running together. Center holds no workspace lock while waiting on a model. A competing request fails immediately with a busy message and cannot cancel the first request. No waiting list, content cache or automatic resubmission exists. The operator previews any retry.

For a single requirement the reviewer returns a bounded choice like `2 addressed`. Center checks exact membership before interpreting either field. Multiple details still require a separate, constrained focus choice. The normalized decision goes through the existing numbered-passage validator. Center copies evidence from the original proposal. Repeated, contradictory, uncertain and irrelevant passages can block a positive. The native CLIs continue to handle every acceptance check and policy decision.

### Evidence selection in 0.3.3

The review preview and the model request use the same numbered proposal and criterion IDs. The response schema shortlists passages for each criterion by matching meaningful words, then preferring explicit roles and measured values. A tie keeps multiple options. If no passage matches, all choices remain available along with the zero choice for no reference. Even a single candidate permits all three verdicts. Only the reviewer can propose a positive. Center validates exact membership and checks the original text including passages outside the shortlist. An ambiguous amount or conflicting time can still block a positive. The follow-up checks compare requested numbers, simple quantity and destination pairs, time limits and competing colors for an item. Similar descriptions of distinct objects can cause a false alarm. These checks can only withhold support.

The shortlist uses English vocabulary. It can exclude a good paraphrase or match two items with similar names. Check the quote against the complete proposal before acting. A suggestion can never become a native test result or authorize a request. The saved guide format remains version 1. Proposal review exports identify the updated rules as `center-review-3.3.0`.

Warm Projects navigation reuses the brand and workspace controls. The date depends on the workspace clock. The control group depends on the workspace, warnings, theme and action callbacks. CSS isolates the widths of milestones and cards from their contents. The first three cards in the leading milestone lay out directly. The browser can skip later offscreen cards and the two Overview lists below the charts, retaining their last measured heights. The shared view still resets changed filters on departure and keeps the inactive view inert. Changing workspaces, funding, themes or task data must still refresh the relevant controls.

## Version 0.3.4

Proposal review now asks a short yes, partial or no question for each selected requirement. The local decoder maps those three answers to the existing ratings after validating the exact allowed passage and verdict. The response grammar and the prompt use the same candidate numbers in criterion order. Only generated numbers enter the hint. Text, labels and proposal excerpts remain in the user data preview. No prior decision or output is supplied to a new challenge. The guide stays at version 1. The proposal checks identify themselves as `center-review-3.4.0`.

A compound requirement can receive a positive only with a positive model answer and one matching passage that covers every clause in order. The matcher tolerates limited equivalent wording and preserves operators, units and destination assignments. Denials, conditions, repeated quotes and detected conflicts still warrant review. The rules can miss paraphrases or interpret a topic incorrectly. They cannot create a positive from a negative or an uncertain answer, and they have no authority over acceptance tests or policy.

Large workspaces apply inline size and layout containment to the main landing column with or without Activity. The menu controls and heading buttons reuse their rendered elements when their inputs are unchanged. A different evidence task, a busy refresh, a blocked workspace or a different action updates the relevant control. The inactive view remains inert. Existing limits on retained views, reset on interaction and page size still apply. See the [0.3.4 measurements](v034.md) for the control, failed attempts and final measurements.

## 0.3.5 proposal diagnostics and browser scheduling

The local reviewer keeps the same JSON proposal preview, numbered evidence and three verdicts. It uses the same model instructions as 0.3.4. An experimental shorter prompt reduced accuracy. Explicit named transfers must match both parties and the action. A generic audience may match an explicit public access statement. Quantity checks preserve differences in sign, decimal placement, comparison operators and common units. The final reviewer also checks counts in the clause for the requested direction, comparable clock times and explicit timing or email actions. A model decision can still be wrong. An addressed proposal grants no permission and does not satisfy a required test.

Only the synthetic evaluation process instruments the decoder. It records the candidate IDs, the selected ID, an index into the permitted focus choices, the model verdict and the local guard message. The report replays these choices through the pinned module and compares the result and excerpt position before counting errors. Neither the running dashboard nor an operator workspace stores these diagnostics.

The Chromium harness samples Linux scheduler counters for its own driver and the main thread of its Chromium process. The in-page timer and end-to-end timer retain their original boundaries. See the [0.3.5 measurements](v035.md) for sampling overhead, queue time and interpretation.
