# Blood and Rust results

**Use Blood as the primary CLI and keep Rust compatible.** Blood had a smaller executable and a lower median on all three workflows in this run. The 2,000-event case split evenly on paired wins. Rust used less memory on that export and had a slightly lower review p95. These differences do not establish which implementation will be faster on a different system.

## Native Linux x86-64

Intel Core i5-1135G7, WSL2 Linux, Blood 0.0.26 with Clang 20.1.2, Rust 1.98.1 and locked dependencies. The unmodified release executables were **1,105,848 bytes for Blood** and **1,791,536 bytes for Rust**, a 38.3% reduction relative to Rust. This excludes compilers and shared libraries.

| Workflow | Implementation | Median ms | p95 ms | Median peak KiB | Highest KiB | Saved JSON bytes |
|---|---|---:|---:|---:|---:|---:|
| 20 commands | Blood | 83.748 | 107.779 | 2,868 | 2,900 | 3,652 |
| | Rust | 87.187 | 109.070 | 3,072 | 3,128 | 5,807 |
| 24 commands | Blood | 115.226 | 152.849 | 2,868 | 2,900 | 3,453 |
| | Rust | 120.483 | 150.448 | 3,072 | 3,132 | 5,947 |
| 2,000-event history | Blood | 20.887 | 32.709 | 4,212 | 4,276 | 353,760 |
| | Rust | 21.379 | 29.460 | 4,060 | 4,172 | 516,238 |

[Raw paired measurements](../comparison/results/v2.json) cover two warmups followed by 32 pairs per scenario. Execution order alternates. Blood finished first in 23, 19 and 16 pairs respectively. The [Linux helper](../comparison/measure.c) times the complete subprocess and reads child peak RSS. For each run the harness sums command durations and takes the maximum per-command peak. Setup, the harness, compilation and synthetic fixture generation are outside the timer. The screen output goes to a sink. Real file locking, serialization, sync and packet export are included. Blood saves compact JSON and Rust saves indented JSON. CPU scheduling and filesystem latency affect short processes.

1. **Lifecycle** opens a v2 task, records action decisions and legacy evidence, tests over-budget and forbidden proposals, settles a charge, reports shipment and exports three files.
2. **Review** creates a shared envelope and previews a proposal, retries an approval with the same ID, denies an overrun, records fractional usage, settles and attaches a receipt. It checks source, quote and artifact revisions, verifies strict readiness, observes a shipment, exports a shareable packet, backs up, restores and runs diagnostics.
3. **Long history** starts with the same v1 file, opens it, adds one decision and exports the packet. These 2,000 evidence entries differ from the mixed replay workload below.

## Scale and recovery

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
- Eight deliberate interruptions per implementation cover the creation of a parent allocation and a child reservation immediately before and after file and directory sync. A retry after reopening produced exactly one reservation. These are process crash tests.
- The [standalone policy matrix](comparison.md) matched on 6,144 inputs. The production evaluator also runs against [fixed expectations](../examples/preview.json). Agreement alone cannot detect a mistake common to both implementations.
- Cross-compiled ARM64 Linux executables passed the [emulated checks](../comparison/results/arm64-emulated.txt). Native ARM64 latency and memory remain unmeasured. The [synthetic route comparison](insights.md) and operator pilot exercise the measurement tools. No human review time or actual model quality is inferred.

## Repeat

```sh
timeout 600 bash comparison/check.sh --bench --results target/workflows.json
timeout 600 python3 -B comparison/qualify.py --device main > target/qualification-main.json
```

All local comparisons use synthetic data and have a $0 external spend cap. The [previous report](full-comparison.md) describes the historical v1 build.
