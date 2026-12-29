# Engineering review follow-up

## What changed for existing work

Both engines now track obsolete checks by requirement and draft identity, or by the source behind a quote. The review’s ten-event test expects strict exit codes 0, 3, 3 and 3. A manual pass on a changed draft leaves the old result blocked. A conflicting recount identifies both records. Recheck any older handoff that relied on a superseded draft. No task history is rewritten.

New ratings use a five-star scale with 0 allowed. Older ratings remain in history and outliers are flagged. A synthetic model comparison with outstanding human review or simultaneous changes to skill and role no longer recommends a winner. No model, tool, publication or payment is triggered.

## Dashboard

- **Needs your attention** opens pending requests, held funds, overruns and evidence problems. The board and overview distinguish requests awaiting approval from work ready to close. Filters include low balances and cases where a request exceeds available funds.
- Decisions show the original request, current balance, later activity and expected financial effect. A final cost preview shows how much of a hold would be released. The native engine checks the actual revision and available funds at confirmation.
- The library shows changes before saving, supports copies and preserves skills without a maximum unless a limit is entered. The server compares current values while holding the configuration lock. Two editors cannot silently replace each other's changes.
- Evidence shows what the check tested, which version it covered and conflicting records. Rechecking a changed draft selects the current revision of that draft. A missing task pauses its handoff until the operator makes a new selection.
- Analytics follows each settlement, correction and refund back to the requesting skill. Results start at shipment. Compare week and month observations separately. The denominator for hourly returns is visible.
- The browser validates the handoff profile, revision, available funds and preview contents before downloading the three files. Keep private archives local.

## Read measurements

Linux x86-64, synthetic demo plus copies of the checkout task, 20 reads per condition. Run `python3 -B dashboard/measure.py`. Times include projection, cent conversion and JSON encoding. They exclude HTTP and rendering. Cold clears the adapter cache. Warm reuses an unchanged projection. The machine was shared with other tests. These numbers describe this run and do not establish a language ranking.

| Tasks | Engine | Cold median / p95 ms | Warm median / p95 ms | Response kB |
|---:|---|---:|---:|---:|
| 15 | Blood | 9.13 / 11.81 | 2.91 / 5.54 | 78 |
| 15 | Rust | 12.10 / 16.24 | 3.04 / 3.73 | 78 |
| 100 | Blood | 44.01 / 56.46 | 26.17 / 35.79 | 486 |
| 100 | Rust | 86.21 / 129.56 | 27.47 / 46.37 | 486 |
| 1,000 | Blood | 649.48 / 935.43 | 234.18 / 332.23 | 4,807 |
| 1,000 | Rust | 690.46 / 873.25 | 214.16 / 246.55 | 4,807 |

At 100 tasks the original adapter launched 301 commands cold and one warm. The new adapter launched one cold and zero warm at all sizes. A separate concurrent writer check observed the read lock and verified the extra event appeared only after the snapshot. At 1,000 tasks the intervals from observing contention to reader exit were about 120 ms for Blood and 527 ms for Rust. These single observations include process overhead and are not precise lock timings.

## Limits and validation

Run `bash dashboard/check.sh` for the combined release checks. The browser test covers five viewport widths, both themes, both engines, a stale reviewer, a temporary read failure, a missing handoff task, a two-skill refund and the conflicting draft sequence. The adapter tests include a shared-budget change, an incomplete store, private evidence omission, configuration conflicts and restoring a full workspace copy. The ARM64 CLI checks used QEMU. Native ARM64 performance and the timed human trial remain open.

A passing check assesses the selected method and supplied text. The operator still decides whether it actually tests the requirement. The [versioned test rules](proof.md#require-a-specific-test) now let the operator lock in specific checks at intake. The local process boundary remains single-user. Settings and the security guide describe that limitation. No untrusted worker integration was added.
