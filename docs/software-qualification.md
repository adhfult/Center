# Center software qualification

29 December 2026 · supervised single-user Linux use · Blood and Rust · synthetic work only

The strongest improvement is the ability to tell two internally valid backups apart. A trusted checkpoint made before an incident lets an operator check the restored workspace against a separate record. The second improvement concerns model comparisons. Related or previously exposed cases can no longer support a recommendation in a new study when their relationship is recorded.

The [follow-up comparison](navigation.md) measures the same 500-task route with a fixed competing workload. This report records the earlier results.

## What changed

- **Recovery.** Save a [checkpoint](recovery.md#keep-an-independent-checkpoint) in Workspace settings. Keep it separately from the workspace and its backups. The comparison checks native histories and shared funding. It gives before and after amounts, including loss and holds. It cannot establish the origin of a file, uncover charges after capture or verify continuity from a longer history. Treat every difference as a reason to reconcile.
- **Experiments.** Freeze a [source map](insights.md) before collecting answers. The dashboard generates a blank template. Changing the cases clears the selected map and confirmation. Changing the map clears the confirmation. Without reviewed origins, results stay descriptive. Overlaps across development and holdout, prior exposure, number-only variants and transitive links all have negative controls. A synthetic positive control exercises the recommendation path. Origin labels can be wrong. Text heuristics can miss paraphrases or merge genuinely different questions.
- **Navigation.** Tab then Enter skips the sidebar. A change of page moves focus to the heading. Tab cycles inside an open mobile menu. Escape returns focus. Search announces separate results for tasks, pages and skills versus history. Checkpoint differences have their own pages and a short status announcement.
- **Large workspaces.** Task lists in Overview and differences in recovery use 24-row pages. Projects creates the contents of a disclosure when it opens. Activity reuses task choices between page changes. Unchanged background reads still check workspace inputs and return a short reply. Explicit refresh requests a full projection. Operational requests keep the same native revision, funding and balance checks.

## Release checks

Blood 0.0.26 and Clang 20 built the primary CLI. The independent Rust CLI used its locked dependencies. Neither native binary changed from 7590a80. Existing v1 and v2 task stores retain their formats. Earlier experiments remain readable.

- The native suite passed formatting, Clippy, Rust tests and both Bash demos. The policy matrix matched across 6,144 inputs. Both engines passed 45,024 independently expected production decisions each. Shared tests covered four writer orders, twelve lock races, 2,000-event histories and fourteen malformed histories per engine.
- The adapter passed 68 tests. Cross-engine checkpoint tests distinguish a rollback, missing task, same-revision replacement, changed shared commitments, concurrent edits, pending redo and damaged input. The kit check verifies an independent 37¢ settlement under a 60¢ cap, a denied 24¢ request and the correct generation of a restored store. Both orders passed. The two crossover exercises used synthetic decisions only.
- Chromium ran the thirteen-screen workflows at five widths in both themes with both engines, including importing a new case set and replacing a source map. The focused recovery test used 350 px. The keyboard rehearsal returned focus after 100 cancellations per engine, including 34 during loading on Blood and 39 on Rust. The automated axe-core 4.10.3 check ran 56 scans on the shared UI with Blood, covering thirteen pages and the recovery panel at 360 and 1,440 px in both themes. It reported no violations of the selected WCAG 2.0 and 2.1 A and AA rules. This does not certify accessibility.
- A separate 30-test run with the ARM64 CLI wrappers passed under QEMU. The host ran the adapter and experiment logic. Guest CLIs handled native evaluations, restores and summaries. Use `timeout 580 python3 -B dashboard/guest.py` after the [guest build](qualification.md#emulated-correctness) in the full source tree. This run supplies compatibility evidence only.
- Checks ran in bounded stages. The [ten historical rehearsals](../comparison/results/release.txt) belong to the previous release. The current results count only runs of the relevant checks for this upgrade. Development caught an obsolete interval assertion, an incorrect expected status for an earlier page launch and a missing accessible search announcement. These cases were fixed and rerun.

## Background refresh cost

[Recorded observations](../comparison/results/software.json) include the full server response and a conditional check against the same unchanged instance. The fixture uses maximum-length IDs on all added rows, duplicate goals and short histories. Each row uses 20 warm measurements, including file scans, coordination as applicable and JSON serialization. Timing excludes HTTP and browser work. Tests ran on a shared Linux x86-64 host. These times describe the two read paths. They do not rank the native engines.

| Tasks | Engine | Full bytes → unchanged | Median ms | p95 ms |
|---:|---|---:|---:|---:|
| 500 | Blood | 911,436 → 19 | 240.84 → 42.06 | 310.38 → 93.07 |
| 500 | Rust | 911,435 → 19 | 136.51 → 38.55 | 246.01 → 93.04 |
| 2,000 | Blood | 3,644,438 → 19 | 652.02 → 155.88 | 923.56 → 391.13 |
| 2,000 | Rust | 3,644,437 → 19 | 749.54 → 115.65 | 1,104.75 → 156.15 |

Both engines exported a 624,110-byte checkpoint at 2,000 tasks and matched it against the other engine without changing native files. A changed workspace still requires a full refresh. Cent amounts are serialized as strings for the browser, preserving unsigned 64-bit values. The 32 MiB store limit and 1 MiB checkpoint limit remain in force.

## Paired project navigation

The 500-task Projects page mounted 423 HTML and SVG elements in main, down from 591. The 7590a80 and current frontends alternated in ten blocks on the same server, browser tab and synthetic store per engine. The first version was reversed for Rust. Each block measured ten warm navigations per Activity state following a discarded warmup. This gives 50 observations per cell, 400 overall. The sample at position 48 is the nearest-rank p95.

Google Chrome 154.0.8037.57 used a 1,440 × 900 viewport. Playwright time includes locating and activating the Projects link from Overview and waiting for the 24th card to be visible. Chromium TaskDuration covers renderer tasks over this window. It excludes idle time and can include other renderer work. Other tests and workloads ran concurrently. Spot readings of one-minute host load ranged from about 14 to 24 during the paired run. The later Rust blocks experienced more host contention. Comparing native engine speed from this browser test would be misleading.

| Engine | Activity | Elapsed median ms | Elapsed p95 ms | Renderer median ms | Renderer p95 ms |
|---|---|---:|---:|---:|---:|
| Blood | Closed | 215.5 → 205 | 353 → 306 | 171 → 151 | 295 → 258 |
| Blood | Open | 251 → 221.5 | 460 → 489 | 200 → 172.5 | 404 → 397 |
| Rust | Closed | 312.5 → 271.5 | 601 → 555 | 227 → 210.5 | 514 → 464 |
| Rust | Open | 357.5 → 328 | 563 → 569 | 283 → 245 | 441 → 486 |

Medians improved across all four conditions. With Activity open, elapsed p95 increased on both engines. Both Rust conditions exceeded 500 ms under this load. Keep these results visible when deciding whether a busy host is appropriate.

### In-page timing

A second run on the current UI collected both timings on the same click. The driver timer starts before Playwright locates the link and stops when it can see card 24. The page timer starts at click dispatch, waits for a frame with all 24 cards mounted and a laid-out first card, then stops at the next animation frame. This approximates an opportunity to display the page. It does not capture input waiting before dispatch or physical screen refresh. The two timers have different start and stop points. Subtracting one from the other would not measure driver overhead.

Each row covers 50 clicks after one warmup, on the same size fixture under concurrent load. Keep both this run and the paired observations when evaluating the 500 ms target.

| Engine | Activity | Driver median / p95 ms | In-page median / p95 ms |
|---|---|---:|---:|
| Blood | Closed | 300 / 662 | 153 / 353 |
| Blood | Open | 440.5 / 817 | 206 / 404 |
| Rust | Closed | 622.5 / 1106 | 294.5 / 589 |
| Rust | Open | 647.5 / 1652 | 310.5 / 858 |

### Renderer thread diagnostic

A third run used the Chromium performance domain with the thread clock. Each condition has one warmup followed by 20 observations. The CPU counter is sampled just before and after the same driver operation. It measures time charged to the renderer main thread, including test work in that thread. It excludes most compositor work and time waiting to be scheduled. All values are medians in milliseconds. Script and layout can overlap. The gap between elapsed and CPU time also includes work outside this thread.

| Engine | Activity | Driver elapsed | Renderer thread CPU | Script | Layout | Style |
|---|---|---:|---:|---:|---:|---:|
| Blood | Closed | 642.3 | 130.8 | 33.2 | 10.9 | 8.3 |
| Blood | Open | 753.4 | 204.7 | 48.2 | 14.5 | 18.3 |
| Rust | Closed | 402.9 | 132.9 | 37.0 | 9.4 | 10.7 |
| Rust | Open | 1055.2 | 173.4 | 56.2 | 14.0 | 10.7 |

Thread CPU medians were 131–205 ms while elapsed medians were 403–1,055 ms. One-minute load averages reached about 30 on eight logical CPUs. The driver includes accessibility lookups and click readiness. Substantial time outside the renderer thread remains unexplained. The dashboard still missed the response target in multiple conditions. The readings do not isolate CPU scheduling, JavaScript, browser overhead or a native engine as the cause.

## Reproduce

Use a trusted checkout after installing the pinned dashboard development dependencies and building both CLIs. Each standalone comparison uses temporary records, costs $0 externally and has a ten-minute limit. The checks can be run as individual stages from `dashboard/check.sh` on slower hosts.

```sh
timeout 580 python3 -B dashboard/verify_kit.py
timeout 580 python3 -B dashboard/scale.py
timeout 580 node dashboard/accessibility.browser.mjs
timeout 580 node dashboard/assurance.browser.mjs --activation
timeout 580 env CENTER_ESC_TESTS=4 node dashboard/assurance.browser.mjs --thread-time
```

For the paired comparison, build revision 7590a80 in a separate trusted checkout. Copy only its compiled `dashboard/public/app.js` and `app.css` to `target/baseline-7590a80/` here. Check the file hashes in the observations, then run `timeout 580 env CENTER_ESC_TESTS=10 node dashboard/assurance.browser.mjs --profile --paired`. The test serves these assets only to the disposable browser session.

Physical ARM64 performance and human usability remain outside this assessment. The [field protocol](qualification.md#field-trial-checklist) stays available separately.
