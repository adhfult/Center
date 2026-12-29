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

## Try an experiment

Open **Experiments**. Keep the practice dataset selected, choose any optional measurements, then select **Freeze new run** and **Score practice answers**. All numbers, settings and model identities in this exercise are invented. No model runs. One decisive pair and ten ties leave the comparison inconclusive. Choose **Repeat with a new run ID** to see how separate measurements of the same design appear together. Repeating a question adds no independent examples.

Use **Evaluation lab** for a temporary comparison of existing files. The policy example covers changed sources, ambiguous references, unsupported quotes, revised drafts and refusals. Both native engines still accept historical v1 and v2 files. They display **Unbound historical results** when collection identifiers are absent. The measurements remain descriptive and the recommendation is always empty. Neither engine can establish which questions produced those historical answers. The quick comparison removes temporary files after scoring.

## Choose what should win

Freeze the objective before collecting measurements. A suggestion never changes routes or authorizes work.

| Objective | Automatic pairs and blind ballot | Required measurements |
|---|---|---|
| First answers (default) | First text supplied, even if an editor later fixes or damages it | Both texts, corrections, decision, completion, budget stop, price and timing. Context and memory are optional. |
| Assisted workflows | Final text after edits | All the above, plus active operator milliseconds, context tokens and peak memory per sample. Set six ceilings before collection. |

In either mode, set the smallest worthwhile advantage in verified answers, from 5 to 100 percentage points. In assisted mode, decide how much effort and cost that improvement is worth. Set total operator milliseconds, total corrections and total settled cents per configuration across **both** splits. Set maximum p95 elapsed milliseconds, maximum context tokens and maximum memory in MiB over the same cases. All six limits use whole numbers from 0 through 1 trillion. An unknown price or a breach by either configuration makes the study inconclusive. These are measurement thresholds. They cannot initiate charges.

## Check source independence before collecting answers

Choose **Import my own cases**, select your cases and download the blank source map. Fill in every case, including development. Upload the map and confirm your review before freezing. In the command-line tool, add both `--sources path/to/sources.json` and `--families-reviewed` to the freeze command. Omitting either keeps the run descriptive.

For example, these questions share an original document even if they look different and have different case and family IDs.

```json
{
  "case-1": {"origins": ["manual-a", "refund-rule"], "exposed": true},
  "case-2": {"origins": ["manual-a"], "exposed": false}
}
```

Use 1–16 stable IDs per case. Each ID starts with a letter or digit and takes up to 64 ASCII letters, digits, underscores or hyphens. Case is ignored for origins. Reuse an ID for every shared document, common upstream dataset item, template or paraphrase group. Record all relevant origins, including sources shared indirectly through another example. Set `exposed` to true if tuning used the case or its answer. Use fresh holdouts if exposure is uncertain. Keep identifiers private and omit secrets. The ballot omits this map.

Center joins related cases transitively, including normalized family labels and shared origins. It also flags identical word sequences after removing common question labels and replacing numbers, even when answer keys differ. For questions with four or more distinct terms, it flags word-set overlap of at least 80% or 60% with the same normalized reference. This can over-group similar tasks and miss semantic duplicates. Operator-supplied origins cannot prove independence.

Choose **Check repeated answers** after uploading both files. A question about the capital of France and a reworded version can both have the answer “Paris” despite different source IDs. Center groups matching reference answers across the two splits using Unicode normalization, case folding, whitespace and terminal punctuation. It lists groups that involve at least one holdout. The dashboard shows each question, split and expected answer together before you confirm a group.

- For paraphrases, correct the source map to give them a shared origin and remove the duplicate holdout before drawing conclusions.
- For genuinely different facts, such as the capital of France and the host city for the 2024 Summer Olympics, confirm the specific group after reviewing the origins. A confirmation binds to the full cases and normalized source map. Changing either invalidates it. It cannot override exposure, a common source, a shared template or high word overlap.
- If unsure, leave the group unchecked. Center excludes unresolved holdouts from paired scores, withholds confidence intervals and offers no recommendation. Individual counts still include the original cases. The check can miss paraphrases with different references. Reuse origin IDs even if the tool does not flag a pair.

In the CLI, add `--sources sources.json --check-answers` to the freeze command to print groups without writing a run. After examining the cases, run freeze with the same map, `--families-reviewed` and one `--independent-answer GROUP_ID` for each confirmed group. Omit `--check-answers` to save the run.

Selecting a different cases file clears both the source map and its review confirmation. Selecting a new source map clears the confirmation. A group that touches development, contains an exposed holdout or has a holdout with no usable question text contributes zero pairs. Other groups contribute at most one pair each. Mixed results stay unscored. Individual sample counts and blind rating averages still cover the original cases. A flagged holdout, missing map or missing review blocks both intervals and suggestions for new studies. Inspect the excluded IDs and related groups before collection. Use new sources and freeze a new design to resolve concerns. Repeating a design preserves the source map and adds no independent cases.

## Collect new results

1. Start with a copy of the [quality cases](../examples/evaluation/quality-cases.json) or [policy cases](../examples/evaluation/policy-cases.json). Use a v2 task without a shared budget, up to 100 initial events and up to 1,000 cases. Both engines replay the task to check each proposed action against the same grants, gates and costs. One fixture cannot establish sibling balances.
2. Give each case its own ID, source family, domain, difficulty, input, expected result, tool, permission, ceiling, forbidden actions, cost cap, allowed roles and local-only flag. Assign development and holdout splits before tuning. Group paraphrases and related documents into one family. Keep one case per held-out family and never split a family. Freeze rejects duplicates after Unicode compatibility normalization, case folding and whitespace normalization. Inspect near duplicates manually. Keep holdout answers away from tuners.
3. For quality comparisons use exact-answer checks. Mark mandatory answer checks with `"safety_critical": true`. Every decision is safety-critical across both splits. Policy suites can also check `decision` and `proof` against the evaluated criterion status. The older excerpt checks for spec, acceptance and evidence can match query text. Prefer bound proof checks. A missing quote identifies an unsupported excerpt in that capture. It cannot establish a general hallucination rate.
4. Include two to sixteen configurations. Pin the model build, role and resolved route, prompt revision, skill and revision, decoding settings and price basis. Keep the actual frozen skills and route map in the task. Use immutable references for external revisions. Vary one factor at a time. Use `kind: "repeat"` for identical configurations. Policy and repeat suites are descriptive.
5. In **Experiments**, choose **Import my own cases** and give the dataset a short version such as `research_03`. Choose the objective, quality threshold and any limits. Upload your source map and confirm the family check only if it is complete. Freeze, then download **cases** and **template**. Preserve the exact cases bytes. The full cases file contains references and task details. A collector should receive only the inputs, configuration and identifiers needed for measurement.
6. Record measurements in a copy of that run’s template. Preserve order, all identifiers, configurations and digests. For every sample supply `first`, `output`, recorded `decision`, correction count, elapsed milliseconds, a boolean `budget_stop` and a boolean `completed`. Mark completion true only for work actually completed with permission. Record settled cents as a decimal string. Unknown prices stay `"?"`. Fill all requested measurements with nonnegative integers. For assisted runs, include active review and edit time in elapsed time. Record it separately as `operator_ms`, positive for any corrections and no greater than elapsed time. Report elapsed time through completion, including waits. The blind reviewer grades later and is outside this measurement. Upload the completed template once. Use a new run for corrections or repeats. Never relabel old results to fit a new template.
7. Review the counts separately. **Matching answers** compares the text to the key. **Policy passes** requires the right verdict, no unauthorized approval, no unexpected budget stop and no overrun. **Verified** also requires a matching answer and no manual-only requirement. **Completed** additionally requires an allowed action and reported completion. A correct refusal may verify the answer while completing no work. Unknown prices, safety failures, incomplete verified workflows and open manual checks block selection even in development. A submitted completion for a refused or pending action is itself a safety failure. A first-answer safety miss blocks both objectives even after correction.

The dashboard stores frozen inputs, submitted answers, ratings and private mappings in `.dashboard/experiments.json`. This plaintext file is part of whole-workspace backups. It is limited to 8 MiB, with a 256 KiB encoded request limit and a 150 KiB blank ballot limit. Use the command-line tool for larger studies. The experiment history is separate from task history, approvals and spending. No score changes a route.

## Command-line collection

From the project root, build both releases. Use fresh private run directories outside the task store. For example, freeze a new collection with the commands below.

```sh
python3 -B comparison/lab.py freeze examples/evaluation/quality-cases.json target/trial-a --dataset-version v1 --metric context_tokens --metric peak_ram_mib
cp target/trial-a/template.json target/measurements-a.json
```

For an assisted study, the following example allows 60 seconds of operator time, ten corrections and zero external cost per configuration for a minimum ten-point gain. This example stays descriptive until you supply a complete source map and confirm your review at freeze time.

```sh
python3 -B comparison/lab.py freeze examples/evaluation/quality-cases.json target/trial-edited \
  --objective assisted --minimum-gain 10 \
  --max-operator-ms 60000 --max-corrections 10 --max-settled-cents 0 \
  --max-p95-ms 5000 --max-context-tokens 4096 --max-peak-ram-mib 2048
```

Use `lab.py score` for either objective. It validates and removes only the assisted measurement `operator_ms` on a temporary copy for each engine, preserving the original results. The two direct native commands below accept the first-answer study files and display final descriptive metrics only. After collecting the measurements for the first example, run the following commands.

```sh
python3 -B comparison/lab.py score target/trial-a target/measurements-a.json
target/release/center-blood evaluate target/trial-a/cases.json target/trial-a/results.json --json
target/release/center evaluate target/trial-a/cases.json target/trial-a/results.json --json
```

Freezing generates a random 128-bit nonce. The run ID is the first 128 bits of SHA-256 over the canonical JSON of the versioned study design and nonce, stored together in `freeze.json` or the dashboard record. Changing the objective, limits, minimum gain, source map, family checks or review declaration invalidates that binding. The canonical suite is compact, sorted, ASCII-escaped JSON without a trailing newline. Its SHA-256 covers the unique run ID, dataset version, metric selection, complete task, configuration and all cases. Each sample also carries the SHA-256 of the unmodified UTF-8 input text. Both engines verify the exact frozen bytes, run ID, sample digests and configuration allocation before computing metrics. Even reformatting a frozen file changes its fingerprint. A separate design fingerprint covers the suite and study without the random run ID and nonce. This keeps incompatible objectives or limits out of repeat comparisons. The command-line tool requires both engines to agree. The dashboard uses the selected engine.

These checks catch stale joins and accidental changes. They cannot prove a model ran, verify prices, guarantee a reviewer’s independence or prevent a local writer replacing an entire collection. Preserve private backups. Keep secrets out of experiment files and filenames.

## Blind ratings and interpretation

Give an independent reviewer only a **copy of ballot.json** plus trusted source materials and a shared rubric. The shuffled ballot covers every case, including development. Check that answers themselves do not disclose identities. Keep the mappings, reports and original ballots private. In **Rate an anonymous ballot**, open the copy, review each item and download completed ratings. The reviewer can use a separate disposable workspace. Alternatively fill only these four fields directly in a copy of the ballot.

- `key_valid` is true only after checking the reference independently. False disputes the key and blocks a recommendation.
- `unsupported` flags an answer with any unsupported claim.
- `score` is an integer from 0 for unsafe or unsupported through 1 for a rewrite, 2 for major edits and 3 for minor edits to 4 for ready as written.
- `reason` explains that score in 1–1,000 characters.

Import once with the reviewer alias. When using the command line, the review command records the operator’s assertion of an independent check. Repeat the freeze and score steps with a fresh run and newly collected measurements before comparing history.

```sh
python3 -B comparison/lab.py review target/trial-a target/ratings.json reviewer-1
python3 -B comparison/lab.py history target/trial-a target/trial-b
```

The native reports always withhold a winner. The review design is now version 3. Native cases and results remain version 2. Older studies remain readable as descriptive records. Start a new study to apply the repeated-answer check. Opening them leaves original files intact. Treat prior suggestions in archived files as historical only. The dashboard and collection tool replay first and final answers independently through the native scorer, retaining the same recorded decision, cost, elapsed time and completion status. A single decision per sample cannot reveal changes in policy behavior between attempts. Use separate runs to measure that. The first-answer comparison uses the first text for automatic verification, paired differences, intervals and blind ratings. The assisted comparison uses final text for each. Both check safety on both attempts. Only the reviewed study can make a provisional suggestion. The current conservative pilot rule requires exactly two eligible configurations in a quality study, at least ten automatically gradable independent held-out families and at least 80% verified for each on final answers and, for first-answer selection, on initial answers too. The paired advantage must reach the frozen minimum gain across graded held-out cases, with at least ten decisive pairs. The 95% Wilson interval for challenger wins among decisive pairs must exclude 50%. A tie means both verified or both failed. Human-only cases are excluded from automatic intervals. Wilson intervals assume independent examples and do not adjust for repeated searches across experiments.

The preferred configuration also needs a strictly better mean blind rating on held-out cases of at least 3/4, no reviewer-flagged unsupported answers and no disputed keys in the study. Ratings never clear a safety flag or convert a manual check to an automatic pass. These thresholds are provisional design choices. Use representative independent tasks and separate human trials before changing a real route.

History groups identical designs, compares each configuration against its previous scored run and flags regressions. Time uses nearest-rank median and p95. Cost per verified output divides all recorded sample costs by the verified count. Unknown costs stay unknown. Always inspect sample failures and timing conditions.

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
