# Blood and Rust results

**Blood remains the default.** On this machine Blood used less memory on short workflows and had the smaller executable. Rust was faster and used less peak memory on the 2,000-event export. The short workflow medians were close. Both implementations passed the same functional checks.

## Native Linux x86-64

29 December 2026. Native sources `706e4ba`, Intel Core i5-1135G7, WSL2 Linux, Blood 0.0.26 with Clang 20.1.2, Rust 1.98.1 and locked dependencies. The release files were **1,243,528 bytes for Blood** and **2,073,568 bytes for Rust**. These sizes exclude compilers and shared libraries. Both data files include source fingerprints, compiler versions and executable hashes.

| Workflow | Implementation | Median ms | p95 ms | Median peak KiB | Highest KiB | Saved JSON bytes |
|---|---|---:|---:|---:|---:|---:|
| 20 commands | Blood | 58.871 | 66.533 | 2,988 | 3,028 | 3,652 |
|  | Rust | 59.539 | 76.329 | 3,252 | 3,320 | 5,807 |
| 24 commands | Blood | 83.673 | 105.189 | 2,988 | 3,032 | 3,482 |
|  | Rust | 86.600 | 108.371 | 3,260 | 3,320 | 5,980 |
| 2,000-event history | Blood | 19.783 | 23.048 | 4,392 | 4,440 | 353,760 |
|  | Rust | 18.154 | 21.644 | 4,244 | 4,360 | 516,238 |

[Raw paired measurements](../comparison/results/upgraded.json) cover two warmups followed by 32 pairs per scenario. Execution order alternates. Blood finished first in 24, 24 and 8 pairs respectively. The [Linux helper](../comparison/measure.c) times the complete subprocess and reads child peak RSS. For each run the harness sums command durations and takes the maximum per-command peak. Setup, the harness, compilation and synthetic fixture generation are outside the timer. The screen output goes to a sink. Real file locking, serialization, sync and packet export are included. Blood saves compact JSON and Rust saves indented JSON. CPU scheduling and filesystem latency affect short processes.

1. **Lifecycle** opens a v2 task, records action decisions and legacy evidence, tests over-budget and forbidden proposals, settles a charge, reports shipment and exports three files.
2. **Review** creates a shared envelope and previews a proposal, retries an approval with the same ID, denies an overrun, records fractional usage, settles and attaches a receipt. It checks source, quote and artifact revisions, verifies strict readiness, observes a shipment, exports a shareable packet, backs up, restores and runs diagnostics.
3. **Long history** starts with the same v1 file, opens it, adds one decision and exports the packet. These 2,000 evidence entries differ from the mixed replay workload below.

## Shared budgets

The [grouped summary run](../comparison/results/groups.txt) uses fresh v2 tasks with one skill each, no history, and independent, half-grouped and fully grouped layouts. The columns below use one group containing every task. The old summary loop for 120 members did 14,400 sibling loads plus 120 outer loads. The new scan opened exactly 120 task files, including when grouped. In all 18 layouts each task was opened exactly once. This structural check is more reliable than comparing wall times from different host loads.

| Tasks | Engine | Median ms | Peak KiB | Task files opened | Sample lock wait ms |
|---:|---|---:|---:|---:|---:|
| 40 | Blood | 1.54 | 3,308 | 40 | 0.69 |
| 40 | Rust | 2.84 | 4,168 | 40 | 1.53 |
| 120 | Blood | 4.15 | 3,884 | 120 | 2.27 |
| 120 | Rust | 6.09 | 6,024 | 120 | 7.11 |
| 500 | Blood | 10.76 | 6,956 | 500 | 9.93 |
| 500 | Rust | 25.72 | 14,776 | 500 | 26.93 |

Run `timeout 180 python3 -B comparison/groups.py` after building both release binaries. On Linux the harness validates all effective balances, counts task opens with inotify in a separate run, then measures five fresh processes. It probes a waiting exclusive lock once during a separate summary and checks one real competing writer. Lock wait excludes process startup and the beginning of the read. It varies with scheduling. The timings exclude browser rendering and the dashboard cache.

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
- Sixteen deliberate interruptions per implementation cover the creation of a shared budget, both child enrollments and a reservation immediately before and after file and directory sync. A retry after reopening produced exactly one reservation. These are process crash tests.
- The [standalone policy matrix](comparison.md) matched on 6,144 inputs. Each production assessment passed 45,024 independent expectations. The evaluator also runs against [fixed expectations](../examples/preview.json). Agreement alone cannot detect a mistake common to both implementations.
- Cross-compiled ARM64 Linux executables passed the [emulated checks](../comparison/results/arm64-emulated.txt). Native ARM64 latency and memory remain unmeasured. The [synthetic route comparison](insights.md) and operator pilot exercise the measurement tools. No human review time or actual model quality is inferred.

## Repeat

```sh
timeout 600 bash comparison/check.sh --bench --results target/workflows.json
timeout 600 python3 -B comparison/qualify.py --device main > target/qualification-main.json
```

All local comparisons use synthetic data and have a $0 external spend cap. The [previous report](full-comparison.md) describes the historical v1 build.
