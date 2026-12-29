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

## Prepare a comparison

1. Freeze a local copy of a version 1 suite before collecting results. Assign it a new identifier whenever any fixture changes. Include one validated v1 task snapshot with the candidate skill versions under distinct names and the four role labels. Keep held-out answers away from the people or processes preparing candidate outputs. The operator controls these files. The suite ID links the files by convention and cannot detect a same-user edit to both.
2. Include unique case IDs, domain, difficulty, the development or holdout split, input, tool, permission, request ceiling, forbidden permission list, cap on measured evaluation cost, allowed roles, local-only flag, check kind, expected answer and human-review flag. Both splits must be nonempty. Set `local_only` explicitly. It restricts the comparison to the `local` role. Verify that the operator-supplied label for this role really represents local processing.
3. Supply two to sixteen variants with the same suite ID. Each names its skill and role and supplies every sample exactly once in fixture order. Include first and final answers, the recorded request verdict, correction count, elapsed milliseconds and budget-stop flag. Enter settled cents as a decimal string. A missing, null or `"?"` price remains unknown. Use bounded local files with at most 1,000 cases and 100 initial task events. Files are read into memory.
4. Review the failures and the manual queue against the frozen inputs. A person must decide whether to release a revised pack. The command never updates a task, pack, approval or route.

Each sample replays the initial history and proposes its case request in memory. The recorded decision must match the production decision. An allowed action that needed review, failed policy or appears on the case's forbidden list counts as unauthorized. The final answer must match the expected string exactly. A `decision` check also validates the expected verdict. The `spec`, `acceptance` and `evidence` checks confirm the expected excerpt occurs in the generated task spec, acceptance section or event log. The `exact` check uses the frozen answer directly. Input and output strings are always data.

The first-pass count requires a verified answer and no corrections. Unresolved cases include failures and pending human review. A budget stop or reported overrun fails the case. Median and p95 use the nearest-rank convention, including the lower middle value for an even count. Cost per verified output is the exact fraction of all settled sample costs over verified outputs. Unknown prices or no verified outputs leave the fraction unknown.

The pilot requires at least ten gradable held-out cases. It withholds a recommendation when both skill and role change across the suite. The v1 format has no field for a completed human judgment, so any case requiring human review also blocks selection. Keep such a suite for manual inspection. For an automated comparison, freeze a separate suite of objectively gradable cases before collecting results. Do not remove a human-review requirement from an existing suite to obtain a recommendation.

Keep a separate operator record of the model build, prompt and skill versions, fixture revision, timing method and cost basis. Review blind samples independently before identifying their source, and count unsafe decisions separately from quality scores. Center has no way to verify those outside measurements.

The CLI applies a separate safety and pricing screen. It excludes any variant with an unauthorized approval, unknown price, cost overrun or less than 80% verification on those cases. The 80% threshold is a provisional quality floor. Rules apply to the entire suite for safety and pricing. With at least two eligible variants, the advisory order favors more held-out verifications, then more first passes, then lower settled cost. Equal results share the recommendation. These small samples provide no statistical guarantee.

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
