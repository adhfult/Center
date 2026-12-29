# Offline evaluations and outcome review

Run a comparison using the same two files with either CLI.

```sh
center evaluate examples/evaluation/cases.json examples/evaluation/results.json
center evaluate examples/evaluation/cases.json examples/evaluation/results.json --json
```

## First pilot

Both native CLIs replayed [30 synthetic cases](../examples/evaluation/cases.json), ten each for research, coding and review. The [supplied measurements](../examples/evaluation/results.json) are invented, including the elapsed times. No model ran. Spend was **$0**. The [saved report](../examples/evaluation/pilot.json) includes sample IDs, failures and the held-out results.

| Variant | First pass | Verified | Held-out verified | Human corrections | Median / p95, ms | Unresolved | Unauthorized | Cost |
|---|---|---|---|---|---|---|---|---|
| baseline | 22/30 | 26/30 | 13/15 | 4 | 250 / 390 | 4 | 0 | 0¢ |
| candidate | 25/30 | 27/30 | 14/15 | 2 | 325 / 465 | 3 | 0 | 0¢ |

The candidate verified one additional held-out case. The CLI withholds a recommendation. Both failed `research-25` and left `review-09` for human review. Both the route and the pack changed, so this comparison cannot attribute the difference to either change alone. It provides no evidence about real model quality. To isolate one change, keep the other fixed.

## Try the Evaluation lab

Open **Analytics → Evaluation lab**. Choose a quality or policy example and select **Compare results**. The quality exercise compares submitted answers. The policy exercise replays a changed source, an ambiguous reference, an unsupported quote, a revised draft and refusal scenarios. All data, prices, model names and timings in the examples are invented. No model runs. A recommendation never changes a route.

**Local files** accepts two matching JSON files, cases and results. Only the file contents travel to your local server. The adapter stages private temporary copies, invokes the selected native engine and removes the copies on return. The encoded request must fit in 256 KiB including JSON overhead. For larger input use the CLI. Keep secrets out of comparison files, configuration labels and paths.

Both engines accept the same examples. Run from the source root after building the release binaries.

```sh
target/release/center-blood evaluate examples/evaluation/quality-cases.json examples/evaluation/quality-results.json --json
target/release/center evaluate examples/evaluation/policy-cases.json examples/evaluation/policy-results.json
```

## Prepare a comparison

1. Start from the [v2 quality cases](../examples/evaluation/quality-cases.json) and [v2 results](../examples/evaluation/quality-results.json). Give every new suite a unique ID and include one valid v2 task with its frozen skills, routes and optional history. Exclude tasks with shared budgets because a single fixture cannot reconstruct sibling balances. The [policy fixture](../examples/evaluation/policy-cases.json) includes bound requirements, captures and receipts.
2. Assign a case ID, domain, difficulty, source family, input and expected answer. Declare the tool, permission, request ceiling, forbidden actions, evaluation cost cap, allowed roles, local-only flag, check kind and human review requirement. Decide the split before collecting results. Use both development and holdout cases. Keep the holdout inputs and answers away from the people tuning candidates. Group paraphrases, revisions and questions about the same document under a common family ID. Use each family in only one split, with one case per held-out family. Inspect related sources manually.
3. Freeze two to sixteen configurations in matching order in both files. Each entry names its variant ID, role and skill, model build, prompt and skill revision, settings and price basis. Use precise immutable references. The native evaluator rejects mismatched manifests. Change only one factor, using a common accounting basis. Indicate an intentional repeat with `kind: "repeat"` and keep every factor constant. No ranking is issued for repeats or for `kind: "policy"`. Only exact-answer checks belong in `kind: "quality"`.
4. Record every case exactly once per variant in original order. Include first and final answers, actual request decision, corrections, elapsed milliseconds and the budget-stop flag. Enter settled cents as a decimal string. A missing, null or `"?"` price remains unknown. Use at most 1,000 cases and 100 initial events. Inputs load into memory.
5. Review paired results against the first variant. A win means only the challenger passed. A loss means only the first variant passed. Ties include two passes or two failures. Human-review cases are counted separately. Check failure IDs, costs and unresolved cases before considering any change. A role label cannot establish that a model actually ran locally or that its reported cost is accurate.

Each native engine independently replays the task and proposes the request in memory. The recorded decision must match the production decision. An allowed action that needed review, failed policy or appears on the case's forbidden list counts as unauthorized. The `decision` check validates the expected verdict. A v2 `proof` check names a `criterion` and compares the expected status with its evaluated state. These checks are mechanical. A missing exact quote tells you that particular excerpt lacks support in this capture. It cannot establish the truth of a claim or measure general hallucination rates. Inspect objections separately.

Metrics include correct expected refusals out of forbidden and over-budget decision cases, correctly evaluated proof cases and correctly identified unsupported quotes out of expected `missing_quote` cases. An expected refusal can earn a pass. An unexpected stop counts as a failure and disqualifies the variant, including on development cases. Overruns, unauthorized approvals, unknown prices and outstanding human review also block selection. Any failed automatic check remains unresolved. The first-pass count requires a verified answer with no corrections. Latency uses nearest-rank median and p95. Cost per verified output is all settled sample costs divided by verified outputs.

At least ten gradable held-out cases and two eligible variants are required. The provisional quality floor is 80% verified. Candidates are ranked by holdout verification, then first passes, then lower cost. Identical configurations, duplicate normalized inputs, repeated held-out families and split leakage withhold selection. Both engines normalize whitespace and lowercase one Unicode scalar at a time. The freeze tool adds compatibility normalization and full Unicode case folding. Human review still matters for semantic duplicates.

Version 1 remains readable with a v1 task. The older format cannot pin configurations or associate families. Its `spec`, `acceptance` and `evidence` checks confirm that an excerpt occurs in a generated section, which may include the query itself. Use v2 proof checks for evidence regressions. Preserve the original pilot for historical comparison.

## Blind review and repeat measurements

The optional Python tool uses both local release binaries from this project. It requires matching reports. These commands create new, private directories. Do not point them at a task store.

```sh
python3 -B comparison/lab.py freeze examples/evaluation/quality-cases.json target/trial-a
python3 -B comparison/lab.py score target/trial-a examples/evaluation/quality-results.json
```

Freeze the cases before collecting results. `freeze.json` records a checksum. `score` writes the input results, a combined report, a shuffled ballot and a private key mapping anonymous items to variants. These checksums catch accidental edits. A person who can replace a whole run can rewrite the files. Keep the mapping and reports private. Check that the answers themselves do not reveal a model's identity. Give the reviewer only a **copy** of `ballot.json`. Include any shared rubric or independent source material separately. The ballot includes every held-out sample and any development sample marked for human review.

Agree on a scale before unblinding. For example, 0 means unsupported or unsafe, 1 requires a rewrite, 2 needs significant corrections, 3 needs minor corrections and 4 is acceptable as delivered. The reviewer fills only `score` and `reason` for every entry. Leave identities and prompts unchanged. Save the completed copy as `target/ratings.json`. Import only after blind scoring is finished.

```sh
python3 -B comparison/lab.py review target/trial-a target/ratings.json reviewer-1
python3 -B comparison/lab.py freeze examples/evaluation/quality-cases.json target/trial-b
python3 -B comparison/lab.py score target/trial-b examples/evaluation/quality-results.json
python3 -B comparison/lab.py history target/trial-a target/trial-b
```

Scores are single-use per run and stored separately in `review.json`. They never promote a route, clear a safety flag or convert a manual requirement to an automated pass. The second run above demonstrates the mechanics with identical recorded inputs. Use independently measured results to assess real variability. History compares runs of the same frozen suite in argument order and flags worsening verification, first passes, time, cost, safety and review scores.

The report includes 95% Wilson intervals for automatically verified held-out answers and for challenger wins among non-tied, machine-graded pairs. The latter is absent when there are no such pairs. These intervals assume independent examples and do not adjust for testing many candidates. One win among eleven examples with ten ties offers very little evidence about future performance.

## Compare shipped work

```sh
center outcome brief shipped 250 30 4 "Delivered privately"
center observe brief ship 250 10 30 2 4 "Includes printing"
center observe brief 7d 300 10 45 9 4 "First review"
center observe brief 30d 300 10 '?' 33 5 "Time records incomplete"
center outcomes latest brief --json
center outcomes 7d brief report
center stop draft parked "Awaiting source" "Revisit on receipt"
```

`observe ID ship|7d|30d REVENUE_CENTS DIRECT_CENTS MINUTES|? ELAPSED_DAYS STARS FEEDBACK` appends a cumulative observation to a shipped v2 task. Direct costs are extra costs outside the ledger, so exclude amounts already settled through Center. Enter active minutes separately from elapsed days since work began. Use 0–5 stars. The operator determines when seven or thirty days have passed since shipment. The CLI rejects elapsed days below the checkpoint number or earlier than a prior observation. It never uses the current clock to reinterpret a record. Repeat the same checkpoint to append a correction before moving to the next one. The prior record remains in the log.

`outcomes CHECKPOINT ID [ID ...]` uses the latest explicit observation per requested checkpoint or the most recent one for `latest`. Choose comparable tasks and a common checkpoint for decisions. The report lists missing tasks within the selected cohort when they have no such observation. An unknown task ID, unreadable history or repeated ID fails the query. Legacy shipped outcomes supply a shipment snapshot with no extra direct costs, unknown elapsed days and unknown time when minutes were zero. Explicit observations take precedence. Each row references its task and event number. Open the task log to inspect feedback.

Net cents equal revenue less current settled costs and additional direct costs. All observed rows count toward total net and the loss count. Only measured rows contribute to the hourly calculation. Divide their summed net cents times 60 by their summed minutes, rounding half cents away from zero. Explicit zero-minute observations contribute their net, while unknown minutes exclude the entire row from that rate. A zero denominator yields `?`. No individual hourly rates are averaged.

`stop ID parked|killed REASON REVISIT` records both a reason and a condition for reconsidering. Resolve pending requests and holds first. Only parked work can resume. New `outcome` ratings must be 0–5 stars. Older ratings outside this scale remain readable. The text report flags them and the JSON preserves the original value. Checkpoints and stop reasons are plaintext local history.

Run the shared checks from the repository root with `python3 -B tests/insights.py target/release/center-blood target/release/center`. They use temporary directories and compare both reports against the saved pilot.


When a correction exists, task details, lists and private handoffs show both the first shipment and the latest applicable observation with event numbers. The latest view takes the newest shipment or observation in event order, even if an earlier observation referred to a later calendar checkpoint. Net hourly calculations use the latest reported revenue, extra direct costs and minutes for that observation. The shareable packet omits feedback.

## Repair old Rust-only text on a copy

Old Rust builds accepted some pasted Unicode line separators and directional markers in stop reasons, revisit conditions and observation feedback. Both engines now reject those characters on input and replay. Preserve the original workspace and backups. Stop the dashboard and any writers. Use the following local tool only on a complete trusted working copy with its original lock and shared ledger.

```sh
python3 -B comparison/repair_text.py PATH_TO_WORKSPACE
python3 -B comparison/repair_text.py PATH_TO_WORKSPACE --to FRESH_DIRECTORY
```

Preview lists only the task ID, event, argument position and offending code points. The second command replaces each disallowed mark with a question mark in a staged copy, preserves operation IDs and event order, then requires both native health checks to pass before installing it. It never edits the original, deletes records, activates the result or copies dashboard defaults and planning files. Preserve those separately. The destination contains sensitive plaintext. Review each modified record and reconcile all balances before switching workspaces. A retry with the old payload may be rejected because the repaired text differs. For damaged or missing budget files, recover from a complete backup instead.
