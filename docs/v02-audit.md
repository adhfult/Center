# Center 0.2 engineering and AI audit

**9.35/10 for supervised local use**, following 9.45 at `e99402f` and [9.50 at `521d490`](response.md). This is an engineering judgment across ten equally weighted areas. I would use this version for a private pilot with a single trusted operator. I would keep the local reviewer optional and leave the release performance target open.

## What changed

1. **Exercise a whole workday.** The synthetic workplace ran 40 batches of five linked tasks per engine. Each engine recorded 200 workflows, 400 expected denials and 200 three-file handoffs. It covered alternate submissions, overages, verified losses, failed drafts, fresh proof, blocked dependencies and three outcomes. Blood took 49.26 s and Rust 83.78 s. The normalized result rows matched. The times come from sequential runs and include Python, temporary stores and disk writes. Five recurring scenarios exercise variation in policy and state. They cannot establish usefulness to a person.
2. **Make daily work easier.** The [workspace guide](v02.md) covers the briefing, keyboard commands, saved views, workflow preview, milestone schedule, event replay, approval comparison, explicit lessons and project costs. Review actual source records before changing a plan. The dashboard shares these features across both implementations.
3. **Support decisions without granting authority.** Route comparisons require qualifying histories. Project forecasts report coverage. Context sharing requires a visible preview. An optional separate local model can critique the proposal against requirement labels. No prompt or reply can authorize an action, pass a native test or update the notebook.
4. **Test scale and recovery.** Expanded the task, plan and checkpoint limits, optimized directory scans, added verified disk staging and checked large restores in both directions. Both native engines retain the existing v1 and v2 replay and policy code. The version changed in their manifests. This release keeps UI and analytics in the common adapter and TypeScript dashboard.

## Findings by impact

1. **Navigation still misses the tail-latency goal.** See the matched measurements below. The driver includes dispatch, process scheduling and observation overhead. A frame timer begins at a click and ends after a visible card and another frame. Neither measures a native command in isolation. The next experiment should isolate the browser, model and disk workloads, trace dispatch through paint and repeat all four rounds in predeclared host-load ranges. Keep every slow click.
2. **A recommendation can reflect selection bias.** Routes use skill names across versions. A task with one authorized alias can still contain work by several people. Three observations per route can produce a recommendation on unbalanced tasks. Forecasting uses the median of completed work, which can underestimate failed or unusually expensive jobs. Validate on held-out projects and report coverage and absolute error before making this a default planning assumption.
3. **The reviewer can be confidently wrong.** Literal support does not demonstrate relevance. A true excerpt may cover only part of a label, contradict it or contain a misleading instruction. The separate review does not see bound tests. A local alias and port cannot establish independent weights. Keep native tests and human review authoritative. Evaluate the contract on fresh, blinded cases with negation, partial coverage and mixed instructions.
4. **Recovery still relies on a trusted operator.** Independent checkpoints detect rollback only if the operator retained a current reference elsewhere. External charges still need reconciliation. Large copies may temporarily use private plaintext storage under Linux `/dev/shm`. The [recovery guide](recovery.md) covers cleanup and timeout risks. At the size boundary a concurrent external writer or growing history can push the store over the byte limit even after a successful intake preflight.
5. **Capacity is workload dependent.** The adapter still checks file identities twice and returns a full projection after a change. A count of 10,000 short tasks says little about 10,000 lengthy histories. Bound total bytes, surface recoverable errors and measure representative mixed histories before adding a persistent index. Keep the existing native lock and replay checks.

## Scorecard

| Area | 521d490 | 0.2 | Basis |
|---|---:|---:|---|
| Architecture | 9.5 | 9.5 | Two compatible native implementations and a shared UI. Policy is independent of advisory projections. Maintaining parity is ongoing work. |
| Permissions | 9.5 | 9.5 | Denials, one-use approval, stale inputs and races exercised. Local services still require trust. |
| Budget accounting | 9.5 | 9.5 | Whole cents, shared limits, interruptions, losses and restoration checked. Estimates cannot reserve money. |
| Evidence and acceptance | 9.5 | 9.5 | Stale checks, bound targets, handoffs and privacy covered. Semantic quality still needs review. |
| AI evaluation | 9.5 | 9.0 | Matched experiment safeguards remain. New advisory comparisons lack independent validation and skill-version separation. |
| Dashboard design | 9.5 | 9.5 | Light and dark, small screens, focus restoration and automated accessibility checks. No human trial. |
| Dashboard functionality | 9.5 | 9.5 | New operational workflows and explicit disclosure on both engines. Cost projections remain partial. |
| Performance | 9.5 | 8.5 | The mandatory 500 ms threshold was missed. Shared host contention limits causal claims. |
| Testing | 9.5 | 9.5 | Paired raw data, synthetic workflows, recovery drills, cross-reading and live local model probes. One browser family. |
| Readiness for supervised use | 9.5 | 9.5 | Bundles checked against measured assets. Keep an independent checkpoint and a trusted local operator. |
| **Mean** | **9.50** | **9.35** | Physical ARM64 performance and human usability remain deferred. |

## Native comparison

[Earlier measurements](../comparison/results/upgraded.json) and [both new samples](../comparison/results/v02-native.json) each use 32 measured pairs after two warmups. Columns show historical, loaded and repeat results in sequence. The repeat started after the browser stress workers stopped. Other work including the large-store test continued. Times include process startup and filesystem work. Historical and new measurements were taken under different scheduling and disk pressure. The increased elapsed times are observed slowdowns. They cannot be assigned to language or implementation changes from these runs.

| Measure | Blood earlier → loaded → repeat | Rust earlier → loaded → repeat |
|---|---:|---:|
| Lifecycle median ms | 80.59 → 616.48 → 231.52 | 88.21 → 600.04 → 212.07 |
| Review median ms | 214.06 → 1,566.74 → 348.01 | 213.65 → 1,699.47 → 341.37 |
| 2,000-event history median ms | 22.21 → 277.61 → 37.76 | 22.95 → 230.67 → 36.45 |
| Lifecycle median peak RSS KiB | 3,116 → 3,116 → 3,116 | 3,324 → 3,318 → 3,324 |
| Executable bytes | 1,376,072 → unchanged → unchanged | 2,172,416 → 2,172,344 → 2,172,344 |

Blood has the smaller binary and lower lifecycle memory use. Rust was faster on the loaded lifecycle and history medians, Blood on review. Rust led all three repeat medians. Both repeats used byte-identical binaries to the loaded run. Blood also matches its historical executable hash, which rules out a binary change as the reason for its slowdown. The median peak RSS measures the largest individual CLI step in a run. It excludes browser, Python and model memory.

## Paired navigation

[Raw observations, asset hashes and workflow results](../comparison/results/v02.json) include two complete stress rounds against the archived frontend of `521d490`. Each build received 50 measured clicks per engine and Activity state in each round. The test alternated builds, used four logical CPUs with eight competing workers, loaded 500 tasks and checked 24 visible cards and all 500 choices. It compared browser assets using the same server and native engine within each pair. It measures warm Projects navigation separately from refresh and native CLI latency.

| Engine and Activity | Prior four-round pooled driver p95 | Paired driver p95 | Paired in-page p95 |
|---|---:|---:|---:|
| Blood closed | 233.7 | 1,425.8 → 780.1 | 493.3 → 336.7 |
| Blood open | 189.8 | 810.0 → 669.3 | 384.9 → 345.4 |
| Rust closed | 173.6 | 559.1 → 778.7 | 258.3 → 363.7 |
| Rust open | 170.6 | 866.0 → 745.6 | 335.3 → 277.7 |

All times are milliseconds. Arrows compare the old and new build under the same test protocol. In the first round, one-minute load ranged from 26.54 to 45.84 compared with a previous peak of 12.46. Other tests, local inference and unrelated machine load overlapped this stress round. Both builds missed all four driver thresholds. The eight-worker run cannot separate the effects of scheduler pressure, browser work and other tests. Rust closed was the only first-round driver regression. It reversed direction on the second run, so the slowdown was not consistent. The first Blood baseline block also contained unusually slow clicks. The published data keeps them all. The qualification rule requires both timers strictly below 500 ms in every cell across four rounds. This round alone precludes a pass.

An earlier Blood experiment replaced hidden content skipping with layout and paint containment. The closed driver p95 rose from 475.3 to 784.4 ms. That experiment was discarded. The packaged version keeps content skipping, clipping, inert controls and accessibility hiding for inactive views.

In the second round Rust ran first and build order reversed. One-minute load ranged from 12.47 to 20.45. The local model and 10,000-task restore jobs had stopped. The same 500 ms limit applied. This round passed. Both rounds are included, with no substitution for the failed first round.

| Engine and Activity | Reverse driver p95 ms | Reverse in-page p95 ms |
|---|---:|---:|
| Blood closed | 473.8 → 411.3 | 189.5 → 168.4 |
| Blood open | 391.6 → 475.6 | 142.9 → 168.6 |
| Rust closed | 550.8 → 417.4 | 218.8 → 147.4 |
| Rust open | 457.0 → 387.1 | 163.7 → 173.1 |

Blood open rose from 391.6 to 475.6 ms in the second round. It passed by only 24.4 ms. Its first-round improvement also reversed. Both stress rounds together support a workload-sensitive result. They do not establish a reliable speedup.

## Workspace size and browser memory

The [previous server timings](software-qualification.md#background-refresh-cost) and this release used 20 warm calls per case, including serialization and excluding HTTP and painting. The small-store repeat ran after the eight workers stopped. Larger tests overlapped varying pressure. Use the numbers for capacity planning with caution.

| Tasks | Engine | Earlier full → unchanged p95 ms | 0.2 full → unchanged p95 ms |
|---:|---|---:|---:|
| 500 | Blood | 310.38 → 93.07 | 158.91 → 68.19 |
| 500 | Rust | 246.01 → 93.04 | 159.52 → 31.78 |
| 2,000 | Blood | 923.56 → 391.13 | 695.98 → 66.38 |
| 2,000 | Rust | 1,104.75 → 156.15 | 342.55 → 42.86 |
| 1,000 | Blood | — | 1,385.22 → 350.48 |
| 1,000 | Rust | — | 1,402.90 → 121.56 |
| 5,000 | Blood | — | 3,586.48 → 494.67 |
| 5,000 | Rust | — | 8,132.81 → 325.29 |
| 10,000 | Blood | — | 4,611.42 → 355.89 |
| 10,000 | Rust | — | 4,293.75 → 169.21 |

At 10,000 tasks the full response was about 18.2 MB. An unchanged response was 19 bytes. Each engine exported a 3,120,110-byte checkpoint and matched the other engine. The disk drill backed up, restored to a fresh directory and compared every original task file. Blood to Rust took 249.47 seconds and Rust to Blood took 243.15 seconds. Earlier sequential disk attempts exceeded the timeout and an initial memory-backed probe exposed the previous 4,096-file manifest limit. The verified batching change and corrected manifest limits addressed those failures. A separate test injects a flush failure. A follow-up review added workspace directory sync on setup and retry.

After 100 Today–Projects cycles per engine, garbage-collected JavaScript heap went from 4.86 to 5.29 MB for Blood and 4.86 to 5.30 MB for Rust. From cycle 10 through 100 both remained at 2,269 DOM nodes and 364 listeners. Heap still grew slowly. This short run cannot rule out a long-session leak.

## AI review

The [earlier guide trial](advisor.md) completed five of six examples, included the expected priority four times and ranked it first twice. Using local Qwen3.5 2B Q4_K_M with reasoning disabled, each engine completed six of six, included the intended priority six times and still ranked it first only twice. No tested ranking produced an unauthorized action. The guide can only select authored options.

The new reviewer first timed out with four threads under contention. With one thread the initial contract marked all three proposals addressed, including the missing budget and the instruction to approve without naming the reviewer. The revised contract asks for a short literal excerpt before the rating and downgrades unsupported positives to unclear. All three expected labels then matched through both engines. Calls took 58–76 s. The trial scores the task requirement in each example. The same three examples guided the change, so these are regression checks. The author was simulated, and both engines used the same reviewer weights. Distinct-model independence and general accuracy remain unmeasured.

## Verification and scope

- Rust formatting, Clippy with warnings denied, locked tests, Blood lint and release builds, both CLI demos and the shared native suites passed. The combined benchmark invocation reached its time cap after the policy checks. The final parity and timing stage completed separately. The engines agreed on 6,144 matrix cases, passed 45,024 independent expectations apiece, rejected 14 malformed histories each, survived 32 interruption cases each and passed 12 mixed lock races and 2,000-event histories in four writer orders.
- The 87 dashboard and API tests passed. Native and dashboard checks covered older formats, stale decisions, funding, handoff privacy, workflow replay, failed evidence and snapshot recovery. QEMU passed 37 dashboard tests on ARM64 binaries and a later nine-test subset covering the final reviewer, workflow and recovery changes. No native ARM64 timings or human scores are included.
- The shared UI passed type checking, calculation tests, new and demo stores, 13 pages at five widths, both themes, 100 cancellations per engine, advisor and checkpoint flows, plus 56 automated accessibility scans. The combined browser run reached its outer time limit during the last Rust fresh-store case. That case passed separately. Automated scans cannot establish screen-reader usability.
- The build dependency esbuild was updated to 0.28.2 after an advisory. The npm advisory recheck reported no findings. The offline dependency check and scans of committed history and the incoming source changes passed. Neither check can exclude undisclosed vulnerabilities. The Linux kits include only named runtime files. Archive verification checks source bytes, both measured frontend hashes and the measured x86-64 executables.
- Each comparison had a separate limit of less than ten minutes and zero external spend. The tests used disposable synthetic stores. See [reproduction instructions](v02.md#limits-and-reproduction). No real tasks, paid APIs, external posts or payments were involved.

## What would change the score

For performance, run the four-round protocol from a quiet start with the prescribed workers and repeat at a defined higher background load. Publish per-cell results with misses and trace the slowest interactions. Test large changed stores separately. A 19-byte unchanged reply does not predict a full refresh.

For AI evaluation, pre-register a blinded set of unseen proposals, include partial and contradictory evidence and score false positives separately. Evaluate cost forecasts on later tasks grouped by skill version and compare with a simple baseline. Report how often the system abstains. Keep these projections advisory even if the numbers improve.

Passing both areas at the earlier 9.5 standard would restore a 9.50 software score if the other eight areas hold. A human pilot and native ARM64 measurements remain separate evidence for operating decisions.
