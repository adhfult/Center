# Historical v1 command center comparison

See [current measurements and correctness results](results.md). The following results are preserved for the original v1 binaries. Running the current comparison produces a separate v2 report.

**Blood recorded the lower median for both workflows and the smaller release binary.** Rust had lower peak memory on the long history and a lower p95 for the full lifecycle. Both passed the same 16 CLI tests and the cross-language tests below. For this machine, use Blood when footprint matters. Retain Rust as an independent compatibility check and as a build option on systems without Blood.

## Results on one Linux x86-64 host

| Measurement | Rust | Blood |
|---|---:|---:|
| Executable on disk, bytes | 1,162,936 | 651,960 |
| 20-command lifecycle, median | 99.773 ms | 90.774 ms |
| Lifecycle, p95 | 137.409 ms | 173.437 ms |
| Lifecycle, median peak RSS | 2,664 KiB | 2,448 KiB |
| Lifecycle, highest peak RSS | 2,700 KiB | 2,456 KiB |
| Lifecycle, saved task | 4,228 bytes | 2,658 bytes |
| 2,000-event workflow, median | 22.033 ms | 20.828 ms |
| Long history, p95 | 31.721 ms | 31.296 ms |
| Long history, median peak RSS | 3,552 KiB | 3,672 KiB |
| Long history, highest peak RSS | 3,604 KiB | 3,728 KiB |
| Long history after append | 516,238 bytes | 353,760 bytes |

Blood took 9.0% less median time for the lifecycle and 5.5% less for the long history. It finished first in 19/32 and 23/32 pairs respectively. The binary was 43.9% smaller. Peak RSS in the typical run fell by 216 KiB for the lifecycle and rose by 120 KiB for the large history. The larger JSON size in Rust reflects pretty printing. The workloads include each CLI's actual serialization choices.

[Raw per-command measurements](../comparison/results/full.json) include times in nanoseconds, process peak RSS in KiB, final task bytes and summary values. This is a local observation. No ARM, cold filesystem, provider, model inference, GUI or library deployment measurements were made.

## Workload and controls

- Tested on an Intel Core i5-1135G7, Linux x86-64. Rust 1.98.1, locked dependencies, Cargo release profile. Blood 0.0.26 with Clang 20.1.2 and its release profile. Binary sizes use the build outputs without additional stripping and exclude toolchains and shared libraries. Both use libc. Rust also loaded libgcc_s.
- The [runner](../comparison/full.py) executes two warmups and 32 measured pairs per scenario, alternating which binary goes first. Every run uses a fresh temporary local directory. The cap is 600 seconds per comparison and $0 in paid calls. No delegated agent or external service participates in the measured workflow.
- The lifecycle starts with `new`, selects a route, reads a fixture by policy, logs source and quote, requests and approves a write, checks two denials, settles, captures four evidence entries, records an outcome, runs `log`, `list` and `inspect` and exports the three-file handoff. Exactly 20 invocations leave 13 events. The CLI evaluates proposed tools only.
- The scale test begins with an identical, pre-generated 2,000-event JSON task. It opens the task, appends a decision and produces a full handoff. Its three-command runtime is independent of the 20-command scenario. Median individual command times were 3.87 / 12.72 / 5.45 ms for Rust and 3.93 / 11.80 / 5.33 ms for Blood.
- The [native measurement helper](../comparison/measure.c) launches one process per command, times fork through exit using a monotonic clock and reads Linux `wait4` peak resident memory. This avoids inheriting the much larger Python runner's memory measurement. Standard output goes to the null device. Rendering, locks, filesystem operations, durable task writes and packet creation are timed. Fixture creation, Python orchestration, compiling and reading results back for verification are outside the timer.
- A run's latency sums its command times. Its peak memory is the maximum RSS of any single CLI invocation. The median and nearest-rank p95 summarize runs. RSS includes resident shared pages and is neither heap allocation nor total machine memory. Scheduling, filesystem cache and sync latency introduce noise, particularly in the tail.

## Correctness gates

1. The same [16 integration tests](../tests/cli.rs) launch both release binaries. They assert expected decisions, budget boundaries through the maximum unsigned 64-bit value, one-time approvals, rejected settlements, private directories, malformed input handling, outcome changes and handoff behavior.
2. A complete lifecycle, a rejection and resume sequence, and a 2,000-event task each run four ways. Writers alternate Rust/Blood in both directions in addition to single-language runs. Both CLIs read each final history. The harness compares exit codes, normal output, parsed JSON and packet text, normalizing wall-clock timestamps. Errors can have different wording. `inspect` outputs equivalent JSON with different whitespace.
3. Twelve races pit one Rust approval against one Blood approval. Both must wait for a held lock. Exactly one 70¢ ceiling can be approved against $1. Both readers must show a 70¢ reservation and 30¢ free.
4. Both reject all 13 malformed histories in the corpus. The tests include duplicate grants spelled with escapes, invalid UTF-16, extra action fields, invalid permissions, fractional cents and altered verdicts. A separate manual run with two skill packs, combining marks and non-ASCII data produced identical packet bytes.
5. Both synthetic demos verify quote and word-count evidence. The original [predicate matrix](comparison.md) is a separate microbenchmark. Its Blood program is independent of the production Blood code. Its result cannot substitute for the CLI tests.

These checks cover the stated cases. They do not prove all possible JSON inputs equivalent or protect a store from a malicious local writer.

## What tuning changed

The [first run](../comparison/results/baseline.json) measured 166.478 / 156.524 ms for the lifecycle and 127.142 / 37.745 ms for the long history, Rust then Blood. Rust streamed JSON directly into a file. Buffering and explicitly flushing before sync reduced the observed 2,000-event append median from 117.02 to 12.72 ms. Blood initially flushed three staged Markdown files individually. Using atomic writes inside the temporary directory reduced the observed long-history export median from 20.39 to 5.33 ms. Task files still use durable replacement in both builds. Packet export promises an all-at-once directory rename, without power-loss durability.

Host load also changed between runs. Treat the before-and-after timings as diagnostic observations. The final head-to-head run uses alternating order under the same harness.

## Repeat

Have Cargo, Blood 0.0.26, a compatible Clang, Python 3, a C compiler and GNU timeout on Linux. Set `BLOOD_CC` if Clang is outside the normal search path. Run from the project root.

```bash
bash comparison/check.sh
bash comparison/check.sh --bench
```

The first command rebuilds, lints, tests both CLIs, runs both demos and verifies interoperability. The second repeats verification and replaces `comparison/results/full.json` with fresh measurements. For already built binaries, use `timeout 600 python3 -B comparison/full.py --bench`. The historical baseline stays separate.
