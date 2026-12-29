# Blood and Rust results

**Blood remains the default.** Both implementations passed the same functional checks. The tables compare local builds on this host. They include process startup and filesystem waits. The dashboard is shared between the engines.

The browser and release rehearsal results below describe the earlier 7590a80 build. The [software qualification report](software-qualification.md) covers the revised dashboard, experiment protocol and recovery comparison. See the [subsequent controlled navigation comparison](navigation.md) for the latest dashboard. Native code and release binaries are unchanged.

## Native Linux x86-64

29 December 2026. Linux x86-64, Blood 0.0.26, Clang 20.1.2 and Rust 1.98.1 (48a229cea 2026-09-01). The release executables occupy **1,376,072 bytes for Blood** and **2,172,416 bytes for Rust**, excluding shared libraries. See the [raw paired measurements](../comparison/results/upgraded.json) for build fingerprints. The one-minute Linux load average was 4.22 before and 3.68 after the run. The main timings ran after browser and QEMU checks finished. The [busier run at the end of the rehearsal log](../comparison/results/release.txt) used the same binaries while browser tests were active. Its 20-command medians were 234.756 ms for Blood and 384.925 ms for Rust. Its 500-task grouped scan medians were 23.07 ms and 71.45 ms. These observations are sensitive to system load. They cannot establish a speed change relative to an older build.

| Workflow | Implementation | Median ms | p95 ms | Median peak KiB | Highest KiB | Saved task bytes |
|---|---|---:|---:|---:|---:|---:|
| 20 commands | Blood | 80.592 | 103.828 | 3,116 | 3,156 | 3,652 |
|  | Rust | 88.212 | 116.1 | 3,324 | 3,400 | 5,807 |
| 24 commands | Blood | 214.055 | 331.312 | 3,116 | 3,156 | 3,482 |
|  | Rust | 213.646 | 490.262 | 3,328 | 3,392 | 5,980 |
| 2,000-event history | Blood | 22.213 | 28.4 | 4,490 | 4,524 | 353,760 |
|  | Rust | 22.951 | 27.328 | 4,400 | 4,448 | 516,238 |

Each scenario ran twice to warm up and then 32 times per engine, alternating order. Time sums separate CLI invocations. The harness captures the reviewed fingerprint once outside timing and reuses it on retry. Peak RSS is the largest process in the workflow. Saved task bytes exclude the shared ledger and staging copies. These are local observations on an active development machine. Scheduling and filesystem sync latency vary substantially. Avoid extrapolating small timing differences to other devices.

1. **Lifecycle** opens a v2 task, records action decisions and legacy evidence, tests over-budget and forbidden proposals, settles a charge, reports shipment and exports three files.
2. **Review** creates a shared envelope and previews a proposal, retries an approval with the same ID, denies an overrun, records fractional usage, settles and attaches a receipt. It checks source, quote and artifact revisions, verifies strict readiness, observes a shipment, exports a shareable packet, backs up, restores and runs diagnostics.
3. **Long history** starts with the same v1 file, opens it, adds one decision and exports the packet. These 2,000 evidence entries differ from the mixed replay workload below.

## Shared budgets

The [grouped summary run](../comparison/results/groups.txt) includes independent, half-grouped and fully grouped tasks. Each task file opened once per summary in all 18 combinations. The following rows show full membership with one skill and empty histories.

| Tasks | Engine | Median ms | Peak KiB | Task files opened | Sample lock wait ms |
|---:|---|---:|---:|---:|---:|
| 40 | Blood | 1.82 | 3,436 | 40 | 0.83 |
| 120 | Blood | 4.17 | 4,048 | 120 | 3.39 |
| 500 | Blood | 14.87 | 7,340 | 500 | 12.11 |
| 40 | Rust | 2.74 | 4,172 | 40 | 1.64 |
| 120 | Rust | 5.93 | 6,040 | 120 | 5.11 |
| 500 | Rust | 42.42 | 14,768 | 500 | 46.12 |

Run `timeout 180 python3 -B comparison/groups.py` after building both release binaries. On Linux the harness validates all effective balances, counts task opens with inotify in a separate run, then measures five fresh processes. It probes a waiting exclusive lock once during a separate summary and checks one real competing writer. Lock wait excludes process startup and the beginning of the read. It varies with scheduling. The timings exclude browser rendering and the dashboard cache.

## Paid writes during reviews

The [write benchmark](../comparison/results/writes.txt) starts each pair with 40 tasks and 2,000 events on the target. It records a request for 1¢ and an approval with a balance and funding precondition. One warmup and 20 measured pairs per scenario. External cost was $0. The nearest-rank p95 comes from the 19th ordered sample.

| Scenario | Blood request p95 | Rust request p95 | Blood approval p95 | Rust approval p95 |
|---|---:|---:|---:|---:|
| Independent | 16.71 ms | 16.49 ms | 17.51 ms | 17.75 ms |
| Shared | 38.72 ms | 38.01 ms | 35.39 ms | 41.99 ms |
| Shared with review and backup | 230.57 ms | 242.51 ms | 231.8 ms | 238.68 ms |

The last case releases a lock with a summary and backup competing with each write. The backup preceded the writer in every measured pair in the main run. Every backup matched the exact task and ledger bytes from the same side of the decision and passed native replay. No write reached the dashboard's eight-second native timeout. The largest observed latency was 0.73 seconds. The single lock makes recovery understandable but costs time under contention. Repeat with `timeout 560 python3 -B comparison/writes.py` before increasing workload limits.

## Independent-task scale

| Native task | Blood | Rust |
|---|---:|---:|
| 100 tasks with writer, three inbox p95 values in ms | 7.37 / 8.28 / 6.36 | 11.43 / 10.58 / 17.97 |
| 1,000 tasks with writer, inbox p95 ms | 29.54 | 36.55 |
| Mixed 2k / 10k / 50k replay, p95 ms | 5.00 / 17.68 / 127.88 | 8.82 / 55.24 / 165.65 |
| Mixed 50k peak RSS KiB | 23,148 | 25,380 |
| Slowest of ten warmed 10k searches, ms | 24.83 | 28.53 |

The [qualification report](../comparison/results/qualification-main.json) did not flag any storage or indexing threshold on this host. See the [workloads and thresholds](qualification.md). Repeat on the intended system before making a hardware recommendation.

## Browser reliability

The [release rehearsal](../comparison/results/release.txt) passed ten consecutive times against the same binaries and assets. Each rehearsal ran parity, mixed races, malformed-history checks, 19 focused adapter tests and the browser exercise on both engines. Separately, all 57 adapter tests, both crossover fixture orders, the 13-page browser suite at five widths and both advisor flows passed. The full build and wide browser suite ran separately from the ten repetitions.

| Engine | Escape presses with focus restored | During loading | Warm median ms | Warm p95 ms |
|---|---:|---:|---:|---:|
| Blood | 100 | 31 | 137.0 | 547 |
| Rust | 100 | 30 | 129.0 | 580 |

Both warm p95 values exceeded the proposed 500 ms field target under mixed load. Profile navigation with and without the activity panel on the intended client before judging responsiveness.

The cancellation check sends Escape during loading, at the transition or after the wide details panel opens. Each case requires the dialog to close and return keyboard focus to its trigger. The browser check also exercises stale confirmation, a missing sibling, a disputed charge, confirmed excess, a credit, the recorded balance and accessible navigation names. It does not certify accessibility.

The project view mounts 24 of 500 cards on the first page and 20 on the last. The main panel contained 591 elements in the synthetic runs, down from 11,034 in the previous audit. Warm figures measure 50 link activations per engine through the first visible page using Playwright on an active x86-64 host, with the activity inspector open. Earlier runs waited for the 500th card. The two timings are not directly comparable. These figures include scheduling and exclude final paint. Native ARM64 and human measurements remain open.

## Correctness

- Each release passed the same 16 CLI tests. Shared Python tests cover intake, evidence, outcomes, retries, permissions, accounting, private exports and recovery. They exercise malformed grant forms, invalid Unicode, maximum unsigned amounts, zero budgets, stale approvals and snapshot truncation.
- Four writer orders produced equivalent outputs, parsed histories and packets on the comparison flows. Twelve mixed-language races passed. Each binary rejected all 14 malformed comparison histories. Separate tests exercise two tasks competing for one envelope.
- Thirty-two deliberate interruptions per implementation cover the creation of a shared budget, both child enrollments, confirmation of an excess charge and reservation writes around file and directory sync. Reopening and retrying preserved the original decision without doubling reservations or confirmed losses. Recovery itself was interrupted twice. These are process crash tests.
- The [standalone policy matrix](comparison.md) matched on 6,144 inputs. Each production assessment passed 45,024 independent expectations. The evaluator also runs against [fixed expectations](../examples/preview.json). Agreement alone cannot detect a mistake common to both implementations.
- Cross-compiled ARM64 Linux executables passed the [emulated checks](../comparison/results/arm64-emulated.txt). Native ARM64 latency and memory remain unmeasured. The [synthetic route comparison](insights.md) and operator pilot exercise the measurement tools. No human review time or actual model quality is inferred.

## Repeat

```sh
timeout 600 bash comparison/check.sh --bench --results target/workflows.json
timeout 600 python3 -B comparison/qualify.py --device main > target/qualification-main.json
```

All local comparisons use synthetic data and have a $0 external spend cap. The [previous report](full-comparison.md) describes the historical v1 build.
