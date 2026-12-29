# Blood and Rust results

**Blood remains the default.** On this machine Blood used less memory on short workflows and had the smaller executable. Rust was faster and used less peak memory on the 2,000-event export. The short workflow medians were close. Both implementations passed the same functional checks.

## Native Linux x86-64

29 December 2026. Intel Core i5-1135G7, WSL2 Linux, Blood 0.0.26 with Clang 20.1.2, Rust 1.98.1 and locked dependencies. The release binaries were **1,349,128 bytes for Blood** and **2,144,272 bytes for Rust**, excluding shared libraries. Use the source and executable fingerprints in the [raw paired measurements](../comparison/results/upgraded.json) to match builds.

| Workflow | Implementation | Median ms | p95 ms | Median peak KiB | Highest KiB | Saved task bytes |
|---|---|---:|---:|---:|---:|---:|
| 20 commands | Blood | 107.686 | 256.085 | 3,088 | 3,132 | 3,652 |
|  | Rust | 113.596 | 250.465 | 3,316 | 3,376 | 5,807 |
| 24 commands | Blood | 262.902 | 482.914 | 3,088 | 3,112 | 3,482 |
|  | Rust | 275.301 | 440.826 | 3,316 | 3,380 | 5,980 |
| 2,000-event history | Blood | 21.189 | 37.137 | 4,486 | 4,496 | 353,760 |
|  | Rust | 20.794 | 37.227 | 4,376 | 4,428 | 516,238 |

Each scenario ran twice to warm up and then 32 times per engine, alternating order. Time sums separate CLI invocations. Peak RSS is the largest process in the workflow. Saved task bytes exclude the shared ledger and staging copies. These are local observations on an active development machine. Scheduling and filesystem sync latency vary substantially. Avoid extrapolating small timing differences to other devices.

1. **Lifecycle** opens a v2 task, records action decisions and legacy evidence, tests over-budget and forbidden proposals, settles a charge, reports shipment and exports three files.
2. **Review** creates a shared envelope and previews a proposal, retries an approval with the same ID, denies an overrun, records fractional usage, settles and attaches a receipt. It checks source, quote and artifact revisions, verifies strict readiness, observes a shipment, exports a shareable packet, backs up, restores and runs diagnostics.
3. **Long history** starts with the same v1 file, opens it, adds one decision and exports the packet. These 2,000 evidence entries differ from the mixed replay workload below.

## Shared budgets

The [grouped summary run](../comparison/results/groups.txt) includes independent, half-grouped and fully grouped tasks. Each task file opened once per summary in all 18 combinations. The following rows show full membership with one skill and empty histories.

| Tasks | Engine | Median ms | Peak KiB | Task files opened | Sample lock wait ms |
|---:|---|---:|---:|---:|---:|
| 40 | Blood | 2.07 | 3,408 | 40 | 1.02 |
| 120 | Blood | 3.33 | 4,048 | 120 | 2.39 |
| 500 | Blood | 15.96 | 7,184 | 500 | 12.11 |
| 40 | Rust | 3.45 | 4,144 | 40 | 2.04 |
| 120 | Rust | 8.53 | 5,944 | 120 | 6.96 |
| 500 | Rust | 27.15 | 14,780 | 500 | 24.36 |

Run `timeout 180 python3 -B comparison/groups.py` after building both release binaries. On Linux the harness validates all effective balances, counts task opens with inotify in a separate run, then measures five fresh processes. It probes a waiting exclusive lock once during a separate summary and checks one real competing writer. Lock wait excludes process startup and the beginning of the read. It varies with scheduling. The timings exclude browser rendering and the dashboard cache.

## Paid writes during reviews

The [write benchmark](../comparison/results/writes.txt) starts each pair with 40 tasks and 2,000 events on the target. It records a request for 1¢ and an approval with a balance precondition. One warmup and 20 measured pairs per scenario. External cost was $0. The nearest-rank p95 comes from the 19th ordered sample.

| Scenario | Blood request p95 | Rust request p95 | Blood approval p95 | Rust approval p95 |
|---|---:|---:|---:|---:|
| Independent | 20.69 ms | 48.07 ms | 15.90 ms | 64.32 ms |
| Shared | 74.78 ms | 113.65 ms | 71.92 ms | 108.47 ms |
| Shared with review and backup | 599.67 ms | 779.59 ms | 571.76 ms | 661.85 ms |

The last case releases a lock with a summary and backup competing with each write. The writer sometimes acquired the lock before backup. Every backup matched the exact task and ledger bytes from the same side of the decision and passed native replay. No write reached the dashboard's eight-second native timeout. The largest observed latency was 1.33 seconds. The single lock makes recovery understandable but costs time under contention. Repeat with `timeout 560 python3 -B comparison/writes.py` before increasing workload limits.

## Earlier independent-task scale baseline

These older measurements predate the shared-budget changes. Use them as historical context.



| Native task | Blood | Rust |
|---|---:|---:|
| 100 tasks with writer, three inbox p95 values in ms | 8.15 / 11.72 / 8.88 | 7.48 / 6.16 / 6.45 |
| 1,000 tasks with writer, inbox p95 ms | 27.51 | 51.94 |
| Mixed 2k / 10k / 50k replay, p95 ms | 8.65 / 33.48 / 112.21 | 10.79 / 24.45 / 114.06 |
| Mixed 50k peak RSS KiB | 22,900 | 25,240 |
| Slowest of ten warmed 10k searches, ms | 25.39 | 25.49 |

The [raw qualification report](../comparison/results/qualification-main.json) shows no threshold crossing for either binary. Keep JSON for now. The [qualification guide](qualification.md) defines the workloads and trigger rules. Repeat on the intended system before making a hardware recommendation.

## Correctness

- Each release passed the same 16 CLI tests. Shared Python tests cover intake, evidence, outcomes, retries, permissions, accounting, private exports and recovery. They exercise malformed grant forms, invalid Unicode, maximum unsigned amounts, zero budgets, stale approvals and snapshot truncation.
- Four writer orders produced equivalent outputs, parsed histories and packets on the comparison flows. Twelve mixed-language races passed. Each binary rejected all 14 malformed comparison histories. Separate tests exercise two tasks competing for one envelope.
- Thirty-one deliberate interruptions per implementation cover the creation of a shared budget, both child enrollments and a reservation immediately before and after file and directory sync. A retry after reopening produced exactly one reservation. Recovery itself was interrupted twice. These are process crash tests.
- The [standalone policy matrix](comparison.md) matched on 6,144 inputs. Each production assessment passed 45,024 independent expectations. The evaluator also runs against [fixed expectations](../examples/preview.json). Agreement alone cannot detect a mistake common to both implementations.
- Cross-compiled ARM64 Linux executables passed the [emulated checks](../comparison/results/arm64-emulated.txt). Native ARM64 latency and memory remain unmeasured. The [synthetic route comparison](insights.md) and operator pilot exercise the measurement tools. No human review time or actual model quality is inferred.

## Repeat

```sh
timeout 600 bash comparison/check.sh --bench --results target/workflows.json
timeout 600 python3 -B comparison/qualify.py --device main > target/qualification-main.json
```

All local comparisons use synthetic data and have a $0 external spend cap. The [previous report](full-comparison.md) describes the historical v1 build.
