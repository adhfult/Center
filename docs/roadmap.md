# Center product roadmap

**Build a review inbox first.** When you sit down after a break, you should be able to see which tasks need a decision, what each decision would cost, what changed since the last review and what evidence is missing. Start with a read-only view of existing tasks. That delivers immediate value without changing existing histories.

This is the original research and design proposal. The [implementation record](implementation.md) maps all nine phases to working commands, tests and pending field measurements. The [v1 benchmark](full-comparison.md) is historical.

## The product in one session

Suppose six tasks are open. Two need approval, one has an unsettled cost, one failed its last check and two are ready for review. The default screen should surface the decisions before the activity feed.

```text
CENTER    6 active     2 approvals     1 settlement due     1 failed check

Needs review               Why now                         Budget after decision
brief      #4   Write      brief.md · max $0.75               $0.25 free
parser     #8   Read       notes.txt · read gate              $0.00 free
research   #6   Settle     $0.60 reserved for 2 days       actual unknown
report     #9   Verify     quote no longer matches          no new cost

Selected   brief #4   ·   briefing   ·   coding   ·   strong-coder
Goal       Produce a private draft from supplied notes
Scope      draft / write / brief.md
Checks     task ✓  skill ✓  spend ✓  budget ✓  human review required
Before     $1.00 cap   $0.00 settled   $0.00 held   $1.00 free
After      $1.00 cap   $0.00 settled   $0.75 held   $0.25 free
Evidence   1 source   1 quote   2 checks outstanding
Actions    Review details   Reject with reason   Request revision   Defer
```

1. Review the request, including tool, exact target, context, ceiling and model label. A separate confirmation records the decision. No external operation is launched.
2. A duplicate submission returns the existing receipt. A changed target or amount gets a new request. If another approval consumes the budget, the stale screen cannot authorize the old amount.
3. Record actual cost and attach evidence. If the output changes, mark tests tied to the old revision stale.
4. Preview the packet as the next operator will see it, including what remains uncertain. Export exactly three files to a fresh directory.
5. Revisit a shipped task after a chosen interval. Record revenue, time, feedback and what you learned. Use that history to decide whether a similar task is worth doing again.

## Product boundaries

- One trusted operator, one local workspace, two interchangeable command implementations. Keep an offline workflow with no model, account, network listener or paid dependency.
- Grants remain explicit. A skill may request capabilities but cannot grant them to itself. Never execute instructions embedded in packs, targets, model output, examples, evidence or imported logs.
- Keep send, spend, publish and delete as reviewable proposals. No autonomous posting, billing, shell runner, webhooks, credential storage, cross-project crawling or ambient collection.
- Store visible records with export, correction and retention rules. Keep model influence advisory. No hidden profile, remote telemetry, opaque score or model-based authorization.
- Distinguish a recorded approval from enforcement outside the process. A same-user program can currently edit files or call the approval command. Strong operator separation would require an independent OS identity or broker and a separate design review.

## Priorities and delivery order

Effort is a rough estimate in focused developer days for both implementations, fixtures and documentation. It excludes waiting for user feedback and hardware. Re-estimate after the first two milestones. Each row can ship separately once its exit check passes.

| Order | Deliverable | Effort | Dependency | Exit check |
|---|---|---:|---|---|
| 1 | Read-only inbox, explanations and policy preview | 3–5 | v1 | Find all pending items across 100 tasks with zero history changes |
| 2 | Safe intake, pack validation and templates | 2–4 | Shared reason codes | A new operator can prepare a valid task without editing raw policy by hand |
| 3 | Stable event identities, retries and migration | 4–7 | Compatibility tests | Both CLIs migrate a copy, replay it and deduplicate a repeated submission |
| 4 | Evidence and acceptance linked to revisions | 4–6 | Stable IDs | A changed artifact automatically invalidates its older check in the review view |
| 5 | Reservation reconciliation and shared envelopes | 4–7 | Stable IDs and atomic storage decision | Concurrent child reservations never exceed their parent allocation |
| 6 | Portable handoffs and resumable work | 3–5 | Evidence links | A second operator can resume from three files and identify every unknown |
| 7 | Terminal dashboard and local search | 4–7 | Inbox and stable queries | A keyboard-only review can complete the synthetic scenario without command memorization |
| 8 | Skill evaluation, route comparisons and outcome review | 4–7 | Versioned evidence and metrics | Every recommendation links to a sample set, errors and costs |
| 9 | Recovery, portability and scale qualification | 3–6 | Continuous, final pass after 8 | A clean local restore reproduces decisions on both CLIs and passes device checks |

### 1. A review inbox that explains the numbers

Today `list` shows task totals and `show` drills into one task. The operator has to reconstruct why a request was held. Add three read-only commands over the same replayed state.

| Proposed command | Answer |
|---|---|
| `center inbox --needs approval,settlement --sort oldest` | Which requests need me, how long have they waited and what is the ceiling? |
| `center explain brief 4` | What was true at event 4, what is true now and what rule controls the difference? |
| `center preview brief briefing coding draft write brief.md 75` | Would this exact proposal pass, require review or fail, and how would the balance change? |

Compute a structured decision containing a stable code, matching grant sources, requested and available cents, review requirements and a safe next step. Examples include `tool_missing`, `skill_missing_permission`, `spend_missing`, `budget_exceeded` and `review_required`. Use the production evaluator for preview. Never save a preview as an approval. Preserve the v1 verdict and exit codes. Add `--json` for machine-readable output with exact decimal strings for large integer fields.

Use reads at a specific event to answer historical questions. A forbidden action should identify the missing grant without recommending blanket changes. A stale approval should show the intervening event. A corrupt task should appear as an error row while unrelated tasks remain visible. Mark totals incomplete and exit nonzero on partial data.

**First test fixture** — two 70¢ proposals against $1. The inbox initially shows $1 free with $1.40 requested. Approving the first leaves 30¢. Explain the second as 40¢ short. A preview must leave every task file byte-identical. Repeating the stale approval can never increase the held amount.

### 2. Faster intake and safer skill packs

- Add `init` with guided prompts, a noninteractive JSON path and a final review before task creation. Offer synthetic templates for a research brief, a bounded code review, a personal decision memo and a product experiment. Each template has a zero-cost path and explicit checks.
- Add `validate` and `pack diff`. Flag impossible tool/permission combinations, repeated identifiers, estimates above cap, missing routes, duplicate test labels, unreferenced outputs and a zero-cost pack requesting spend. Distinguish structural errors from warnings.
- Define pack version, intended audience, expected input types, named output checks, maximum expected cost and a local source note. Show exactly which capabilities a new version adds. Freeze the selected version when a task opens.
- Optionally import descriptive metadata from a user-selected skill file. Ignore scripts, remote resources and embedded permissions. Produce a draft with no grants. Require a local review before using it.
- A local editor schema can catch spelling and shape mistakes. Both parsers still reject duplicate keys in raw JSON before schema checks. Publish valid and invalid fixtures alongside each version.

**Exit test** — import a pack that requests write, publish and an executable command. No capability is enabled and nothing runs. Replacing the input pack never changes an already opened task.

### 3. Durable receipts, interrupted sessions and cross-version safety

Use explicit task, request, event and operation identities. Keep human-readable sequence numbers. A request records a snapshot of skill version, role, model label, tool, permission, target, ceiling, relevant constraints and revision. A decision includes its rationale and which rule was applied.

- A client-supplied operation ID plus identical payload returns the original receipt. Reusing it with different fields fails. Keep a replayable explanation of both successful and denied decisions.
- An edit supersedes the old request. Confirmation must bind to the current revision. Never silently retarget a pending review. For time-based expiry, record an explicit expiry transition or use the event's recorded decision time for replay. The current wall clock cannot rewrite prior decisions.
- Provide `doctor` to report unsupported versions, broken references, impossible balances, duplicate IDs and lingering holds. `doctor` is read-only. A repair writes a separate candidate, followed by a diff and human confirmation.
- Run `migrate --preview` on an isolated copy. Compare balances, pending and settled IDs, outcomes and all three packet sections. Preserve original bytes. Reject unknown versions and require explicit selection to use the migrated store.
- Test failure before sync, after sync, after rename and before returning a receipt. After a restart accept only the old or complete new record. Never retry blindly after an ambiguous commit.

**Version policy** — keep v1 supported. Add v2 only once both implementations pass the same migration corpus. Keep a documented downgrade path to the original backup. Clearly identify new v2-only changes that a rollback would lose.

### 4. Evidence that can answer “how do we know?”

Introduce a small set of explicit links. A source can support several claims. A claim can depend on several sources. A file revision can satisfy one criterion and fail another. An operator can disagree with existing evidence and append a correction without silently rewriting the original.

| Record | Minimum fields | Visible behavior |
|---|---|---|
| Source | ID, human title, origin, captured time, sensitivity | Opens a local description without fetching anything |
| Quote | Source ID, exact text, locator, optional surrounding words | Detects missing and ambiguous matches in supplied material |
| Artifact | ID, revision, description, local reference | Shows which tests apply to this revision |
| Check | Criterion ID, revision, result, method, output summary | Separates reported, locally checked, failed, stale and missing |
| Decision | Alternatives, reason, supporting evidence IDs, uncertainty | Explains the choice and what would reverse it |
| Correction | Earlier event ID and replacement reason | Leaves both entries inspectable |

Start with deterministic built-ins over explicitly supplied text or bounded local fixtures. Examples include exact quote presence, maximum word count, expected JSON fields, required headings and packet completeness. Keep test text inert. No shell strings, arbitrary plugins or remote retrieval. Treat all quoted or imported instructions as untrusted content.

Offer `verify --strict` for a readiness decision. Distinguish a reported shipment from verified acceptance. A failed or stale required check blocks the verified badge. Allow an explicit waiver with reason, permanent visibility and a separate status. A waiver can never override a permission or budget refusal.

**Exit tests** — duplicate quote twice, remove it, change the draft, revise the source and attach a conflicting report. Every case produces a distinct visible explanation. Two packs with identical display labels use independent criterion IDs.

### 5. Better cost control without a payment integration

Keep the v1 invariant that settled plus reserved never exceeds the cap. Make four values visible together, namely settled, reserved, pending demand and currently available. Requested demand is informational. A threshold warning never grants permission.

1. Add a reconciliation view with estimated maximum, approved amount, actual cost, unused balance, reason and receipt reference. A stale reservation prompts review. Never release it automatically because an external charge may still be pending.
2. Track operator minutes separately from model cost. Optionally record input/output tokens, local compute time and pricing version from manual entries. Treat local compute as a separate resource even when cash cost is zero.
3. Add advisory 50%, 80% and 100% signals with a plain-language calculation. Show a forecast only when there is a declared amount of remaining work, and show the assumptions. Keep forecasts out of authorization.
4. For fractional-cent usage, retain exact integer subunits as annotations. Round maximum authorization up to whole cents and reconcile using a documented rounding rule. Reject values that cannot be represented safely.
5. Add optional project-free envelopes for a week, experiment or group of tasks. Give child allocations explicit caps. Use one atomic ledger for the parent and children. A shared lock across multiple independent JSON file replacements cannot guarantee a crash-safe joint update.
6. If reported actual cost exceeds the ceiling, keep the authorization failure. Offer an incident entry recording the reported difference, freeze new paid decisions and require reconciliation. Never hide the overrun or retroactively authorize it.

**Exit tests** — zero budget, fractional-cent usage, duplicate settlement, cancellation, late receipt, overshoot incident, week boundary, partial refunds and competing tasks trying to consume the last cent. Totals must reconcile after interruption.

### 6. Handoffs a new operator can use

Keep exactly three files. Add explicit purpose and revision to every packet. Include a short “since last handoff” section based on the previously exported event number. An export should have a stable ordering and an optional deterministic comparison mode.

| File | Proposed contents |
|---|---|
| `SPEC.md` | Goal, constraints, exclusions, selected pack versions, routes, budget, scope changes and current next step |
| `EVIDENCE.md` | Claims with evidence IDs, source locators, decisions, costs, changed revisions, important contradictions and redaction markers |
| `ACCEPTANCE.md` | Per-criterion state, applicable revision, open approvals, holds, unresolved incidents, resume instructions and stop conditions |

Add operator-selectable private and shareable previews. For the shareable profile, omit raw quotes, paths, personal details and free-form feedback by default. Show the exact removed fields before export. Keep references only when they cannot reveal withheld content. A packet is a report. Reopening it must never import a grant or approval.

**Exit test** — give a fresh reviewer only the three files. Within two minutes they should be able to state the objective, cap, free balance, next permitted step, unresolved risk and evidence behind the last check. Seed distinctive synthetic private markers and verify none appear in a shareable packet.

### 7. A local interface for daily review

Start with a plain CLI projection that works over a terminal, then add a keyboard-driven view using that same output contract. A desktop interface can come later if operators struggle with reviewing large diffs or dense evidence. Avoid building separate UI logic for each language.

| View | Default question | Useful interaction |
|---|---|---|
| Inbox | What could block progress? | Filter by permission, age, task or amount and open the exact request |
| Task | What happened since I last looked? | Jump between decisions, pending work, failed checks and settled amounts |
| Evidence | Can I verify this conclusion? | Show a claim beside its supporting excerpt, contradiction and applicable revision |
| Costs | Which money is still tied up? | Group by task, pack, route or hold age and inspect the underlying events |
| Skills | What changed since the last version? | Compare permissions and test results side by side |
| Outcomes | Which work should I repeat or stop? | Compare similar tasks and open the raw sample set |

Make destructive or high-impact proposals visibly distinct with text and icons in addition to color. Show full target text on review, escape terminal controls, make long paths expandable, keep focus on the same item after refresh and never approve on Enter alone. A stale row must reload before confirmation. Provide a plain text and JSON alternative to every screen.

Start search with exact task ID, label, kind and literal text filters. Index only if measured query time justifies it. A local SQLite full-text index should be disposable and rebuildable from validated records. Exclude private evidence by default. Search snippets must never leak a redacted field.

**Exit tests** — 80-column terminal, color disabled, keyboard-only operation, long Unicode names and a changed balance while a review is open. A user can always identify the task, permission and maximum before confirming.

### 8. Evaluate skills and model choices with actual outcomes

Keep the four named roles. Add explicit reasons to each suggestion. A cheap route is useful only if it completes comparable work acceptably. Local-only tasks must never receive an external suggestion. Unknown or missing pricing stays unknown. Do not assume a missing price is zero.

- Define a versioned evaluation case with input, expected checks, forbidden actions, cost cap, allowed routes and tagged difficulty. Freeze the fixture before comparing variants. Keep a held-out split that the candidate cannot use to select its own examples.
- Begin with offline replay of synthetic decisions, packet generation and supplied outputs. Score deterministic criteria first. Use a human review queue for ambiguous examples. Any future model critique is clearly advisory and cannot grade its own acceptance.
- Compare variants on first-pass acceptance, eventual acceptance, human corrections, median and p95 elapsed time, settled cost per verified output, unresolved failures and budget stops. Show the numerator and denominator for every rate. Require zero unauthorized approvals even if a variant is faster.
- For outcome review, store append-only observations at shipment and optional 7-day and 30-day checkpoints. Separate revenue, direct cost, elapsed calendar time, active minutes, stars and qualitative feedback. Ask for a kill or park reason and a condition for revisiting.
- Display net hourly return as total net income divided by total measured active hours for a comparable cohort. Show measurement coverage and losses. Exclude unknown minutes from that calculation and disclose the count. Avoid averaging individual hourly rates, which overweights short tasks.
- Offer “repeat this workflow” to create a fresh task with proposed fields and tests. Strip old evidence, approvals, balances, private excerpts and outcomes. The operator explicitly confirms the new scope.

**Decision rule** — run the first comparison on 30 synthetic cases across research, coding and review. Require at least ten comparable observations before displaying route rankings. That threshold is a pilot rule, not statistical proof. Show ties and uncertainty. Promote a pack only after a person reviews failures and confirms the next version.

### 9. Storage, recovery and deployment choices

Retain JSON until a repeatable workload justifies a change. The current [measurements](full-comparison.md) show a small absolute difference between implementations. Neither a language rewrite nor a database migration is the first product priority.

| Question | Experiment | Proposed trigger for action |
|---|---|---|
| Is the global lock hurting the inbox? | Time 100 and 1,000 tasks while one writer appends | p95 above 250 ms for 100 tasks on the main machine in three runs |
| Is replay too costly? | Compare 2k, 10k and 50k mixed events and growing pending sets | p95 single-task view above 150 ms at 10k or peak RSS above 64 MiB |
| Is full-text search worth an index? | Run ten realistic queries over 10k evidence entries | Three or more take over 300 ms after warmup |
| Can shared budgets be safe in files? | Interrupt parent and child allocation at each write boundary | Any inconsistent restored balance requires a transactional design before shipping |
| Can the small machine run it? | Build natively on Linux ARM64 and repeat the same suite | Require parity and a bounded memory profile before recommending either binary there |

If triggered, prototype SQLite using one transaction for an event and its accounting effects. Keep explicit event versions, portable JSON export, foreign keys, uniqueness on operation IDs and exact money representation. SQLite signed integers cannot directly hold every v1 unsigned maximum. Test a decimal string plus checked application arithmetic or explicitly version a narrower range. Reject silent truncation. Keep database files local. A copy of a live database file by itself is an inadequate backup strategy.

Add an offline backup and restore drill independent of the storage choice. Pause writers or take a consistent snapshot, restore into a fresh directory, replay, compare balances and handoffs, then ask the operator to select the replacement. Never delete the original as part of restore. Define retention and export redaction separately. Redacting a packet leaves the original plaintext evidence in the store.

## Research behind the priorities

These references inform specific design choices. None is a required service or an instruction to connect Center to another product.

| Source and finding | Application to Center |
|---|---|
| [LangGraph interrupts](https://docs.langchain.com/oss/python/langgraph/interrupts) persist paused state and describe the consequences of rerunning work at resume. | Give each proposal an immutable identity, deduplicate retries and show the exact resume point. |
| [CloudEvents event identity](https://github.com/cloudevents/spec/blob/main/cloudevents/spec.md) pairs event source and ID for duplicate detection. | Use a stable local origin and operation ID, then compare payloads before acknowledging retries. |
| [Open Policy Agent decision logs](https://www.openpolicyagent.org/docs/management-decision-logs) expose decision identifiers and describe field masking. [Policy testing](https://www.openpolicyagent.org/docs/policy-testing) supports data-driven cases. | Record structured reasons and policy revision, run the same fixtures in both languages and make redactions visible. |
| [OWASP excessive agency](https://genai.owasp.org/llmrisk/llm062025-excessive-agency/) recommends approval for high-impact actions. [GitHub required reviewers](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments) demonstrates a separate self-review restriction. | Preserve human review. Keep the single-user trust limitation prominent until independent identities exist. |
| [Agent Skills specification](https://agentskills.io/specification) marks allowed-tool metadata experimental. [JSON Schema object constraints](https://json-schema.org/understanding-json-schema/reference/object) explain how to reject additional properties. | Import descriptive fields into an untrusted draft. Validate a closed schema and decide grants locally. |
| [W3C PROV](https://www.w3.org/TR/prov-dm/) distinguishes entities, activities and agents. [Web Annotation](https://www.w3.org/TR/annotation-model/) describes exact quotations with surrounding text. | Link revisions to the checks and people associated with them. Match ambiguous excerpts using surrounding words. |
| [AWS Budgets](https://docs.aws.amazon.com/cost-management/latest/userguide/budgets-managing-costs.html) distinguishes actual and forecast alerts. | Show both locally and preserve a separate reservation-based hard stop. |
| [Agents SDK tracing](https://openai.github.io/openai-agents-python/tracing/) documents sensitive model and tool content in traces. | Use minimal metadata and an explicit allowlist for anything that can leave a private packet. |
| [LangSmith dataset management](https://docs.langchain.com/langsmith/manage-datasets) describes versions, splits and filtered examples. [Promptfoo assertions](https://www.promptfoo.dev/docs/configuration/expected-outputs/) documents deterministic text comparisons. | Keep reproducible fixture versions, holdouts and deterministic pass rules without adding hosted evaluation. |
| [SQLite WAL](https://www.sqlite.org/wal.html) allows overlapping reads and writes while retaining one writer. [FTS5](https://www.sqlite.org/fts5.html) can return matching snippets. | Benchmark contention before changing storage. Use a rebuildable index only if search latency becomes a problem. |

## First implementation backlog

Each item below is small enough to review and revert on its own. Start with read-only code. Freeze outputs in shared fixtures before implementing the second language.

| Ticket | Scope | Done when |
|---|---|---|
| A1 | Define a versioned JSON read model for decisions, cents as strings, stable denial codes and request references | Golden fixtures cover all six permissions and positive-cost requests through the unsigned limit |
| A2 | Extract a side-effect-free explanation from the current decision inputs | The existing 16 tests on each binary still pass and no stored verdict changes |
| A3 | Add `explain ID EVENT` with original and current balances | Two concurrent proposals explain the exact shortfall after one approval |
| A4 | Add `preview` with the same role, permission and ceiling validation as `request` | Preview and a subsequent request at the same revision agree. Preview never rewrites task JSON |
| A5 | Add `inbox` with oldest-first ordering, task and kind filters and incomplete-store status | A corrupt file produces one error row and never suppresses valid pending work |
| A6 | Add holds by age, missing test counts and last decision summary | A stale hold remains reserved until manually settled |
| A7 | Add privacy-safe summaries and a plain-text printer | No quote, free-form feedback or target content appears in the default compact list |
| A8 | Exercise both CLIs on synthetic collections and race refreshes against updates | Both produce equivalent structured output, including ties and error cases |
| A9 | Pilot with five handoffs and measure how long an operator takes to resume | Capture review time, missed evidence, wrong-task selections and suggestions before deciding on a dashboard |

## What to postpone

- **A model runner or provider integration.** Route labels and imported outcomes are sufficient to learn whether routing matters. Any live model feature needs a separate scope decision.
- **An always-on daemon or remote dashboard.** It would expand the trust boundary before there is evidence that local commands are a bottleneck.
- **Autonomous workflows, bulk approvals and scheduled external actions.** They conflict with the operator-controlled design. A future reminder may be a local due date shown in the inbox.
- **Background indexing of personal files.** Require an explicit, bounded import. Keep search and retention visible and reversible.
- **Separate product features for each language.** Every policy change starts with fixtures and ends with a cross-language replay check. Reassess the cost of dual maintenance after two milestones. If it becomes too expensive, choose a primary writer explicitly and retain the other as a compatibility reader only after a deliberate decision.

The first release decision is whether the inbox reduces review effort without increasing mistakes. A useful pilot target is a median under 30 seconds to find the next blocked task and zero incorrect approvals across 20 seeded decisions. If it misses either goal, improve explanations and navigation before adding execution or infrastructure.
