# Center under load

**The release build passed all four eight-worker rounds.** All 32 p95 checks cleared 500 ms on Linux x86-64 in Chrome 154. The largest driver p95 was 387.6 ms on Blood and 272.5 ms on Rust. The largest frame p95 was 104.1 ms on Blood and 94.2 ms on Rust. Two of the 800 release clicks exceeded 500 ms in the driver (579.2 and 678.3 ms, both Blood with Activity closed). No release frame measurement exceeded the limit.

With Activity open, pooled driver p95 fell from 236.0 to 189.8 ms on Blood and 176.0 to 170.6 ms on Rust. **Blood with Activity closed regressed from 170.2 to 233.7 ms.** Rust's frame p95 also rose in both modes. Treat these as measured results, with no assumption that all interactions got faster.

The paired e99402f baseline also cleared the p95 limit in every release round. The [previous run of e99402f](activity.md) passed two of four rounds. The current run had substantially less competing work outside the eight workers. Historical p95 values reflect both environment and code changes. The strongest evidence of software improvement comes from the separate unchanged refresh diagnostic. With Activity open, renderer CPU fell by 66% on Blood and 57% on Rust. A fresh summary still replaces the displayed data. An unchanged response keeps the same workspace object, while clock and notebook consumers keep refreshing.

## Earlier candidate

The [first candidate](../comparison/results/candidate-response.json) passed rounds one and four and missed rounds two and three. It kept the refresh change and removed the dedicated sticky Activity layer. With Activity open, pooled p95 rose from 573.1 to 678.6 ms for Blood and 694.1 to 794.9 ms for Rust. One-minute host load peaked at 35.43. The release restores that layer, reuses the sidebar controls on navigation and displays the questions for repeated-answer review. Its four new rounds used the same test, with one-minute load peaking at 12.46. This comparison cannot isolate the effect of the graphics layer. The release has yet to demonstrate the same result under extreme additional contention.

The software-only engineering score is **9.50/10 for the specified workload**. The [previous assessment](activity.md) was 9.45. Performance moves from 9.0 to 9.5 for passing the prespecified gate. The other nine equally weighted judgments remain at 9.5. The rating assumes one trusted local operator. It excludes native ARM64 performance, human usability and real model accuracy.

## All four rounds

Each row contains 200 warm clicks per build. All times are milliseconds. CPU is renderer thread time. The last two columns count interactions at or above the threshold.

| Engine and Activity | Driver median | Driver p95 | Frame p95 | CPU median | Driver ≥500 ms | Frame ≥500 ms |
|---|---:|---:|---:|---:|---:|---:|
| Blood closed | 127.1 → 128.85 | 170.2 → 233.7 | 68.7 → 80.3 | 28.9 → 29.05 | 0 → 2 | 0 → 0 |
| Blood open | 132.95 → 133.15 | 236 → 189.8 | 92.3 → 74 | 31.9 → 30.3 | 2 → 0 | 0 → 0 |
| Rust closed | 121.45 → 120.5 | 180.6 → 173.6 | 63.2 → 66.1 | 28.1 → 27.4 | 0 → 0 | 0 → 0 |
| Rust open | 126.15 → 124.95 | 176 → 170.6 | 65.4 → 75.1 | 29.25 → 29.25 | 0 → 0 | 0 → 0 |

## Round 1 · Pass

Minimum assigned CPU utilization was 99.85%. One-minute host load ranged from 4.68 to 12.46.

| Engine and Activity | Driver median | Driver p95 | Frame p95 | CPU median | Driver ≥500 ms | Frame ≥500 ms |
|---|---:|---:|---:|---:|---:|---:|
| Blood closed | 123.45 → 141.85 | 184.3 → 387.6 | 69.2 → 104.1 | 28.8 → 33.8 | 0 → 1 | 0 → 0 |
| Blood open | 172.55 → 137.2 | 394.3 → 189.1 | 137.8 → 76.4 | 42.15 → 33.25 | 2 → 0 | 0 → 0 |
| Rust closed | 123.55 → 124.35 | 157 → 234 | 57.2 → 79.2 | 27.25 → 28.3 | 0 → 0 | 0 → 0 |
| Rust open | 128.05 → 129.1 | 256.6 → 272.5 | 117.8 → 94.2 | 30.45 → 29.95 | 0 → 0 | 0 → 0 |

## Round 2 · Pass

Minimum assigned CPU utilization was 100%. One-minute host load ranged from 10.14 to 11.41.

| Engine and Activity | Driver median | Driver p95 | Frame p95 | CPU median | Driver ≥500 ms | Frame ≥500 ms |
|---|---:|---:|---:|---:|---:|---:|
| Blood closed | 129.6 → 125.85 | 157.2 → 147.4 | 60.8 → 66 | 29.6 → 27.95 | 0 → 0 | 0 → 0 |
| Blood open | 125.75 → 139.45 | 176.9 → 173.1 | 66.3 → 63.7 | 31.35 → 32 | 0 → 0 | 0 → 0 |
| Rust closed | 121.8 → 122.1 | 189.7 → 159.9 | 66.6 → 59.3 | 28.45 → 28.15 | 0 → 0 | 0 → 0 |
| Rust open | 126.9 → 131.7 | 161 → 169.6 | 63.6 → 64.8 | 29.5 → 30.3 | 0 → 0 | 0 → 0 |

## Round 3 · Pass

Minimum assigned CPU utilization was 100%. One-minute host load ranged from 10.04 to 10.86.

| Engine and Activity | Driver median | Driver p95 | Frame p95 | CPU median | Driver ≥500 ms | Frame ≥500 ms |
|---|---:|---:|---:|---:|---:|---:|
| Blood closed | 120.65 → 128.3 | 146.9 → 182.1 | 61.6 → 67.7 | 28.1 → 28.25 | 0 → 0 | 0 → 0 |
| Blood open | 125.65 → 124.95 | 172.7 → 153 | 70.9 → 61.7 | 30 → 29.05 | 0 → 0 | 0 → 0 |
| Rust closed | 126.3 → 117.5 | 225.7 → 150 | 71.8 → 61.3 | 29.45 → 27.95 | 0 → 0 | 0 → 0 |
| Rust open | 122.7 → 124.85 | 168.4 → 160.5 | 62.1 → 61.2 | 28.05 → 28.6 | 0 → 0 | 0 → 0 |

## Round 4 · Pass

Minimum assigned CPU utilization was 100%. One-minute host load ranged from 9.98 to 10.54.

| Engine and Activity | Driver median | Driver p95 | Frame p95 | CPU median | Driver ≥500 ms | Frame ≥500 ms |
|---|---:|---:|---:|---:|---:|---:|
| Blood closed | 134.25 → 122.95 | 184.3 → 278.6 | 83.8 → 72.5 | 30.7 → 28.8 | 0 → 1 | 0 → 0 |
| Blood open | 127.75 → 130.3 | 162.4 → 204.5 | 68 → 88.2 | 29.6 → 29.3 | 0 → 0 | 0 → 0 |
| Rust closed | 113.65 → 114.45 | 159.1 → 144.8 | 56.1 → 64.1 | 27.05 → 26.3 | 0 → 0 | 0 → 0 |
| Rust open | 127.65 → 119 | 166.2 → 143 | 63.1 → 55.7 | 29.5 → 28.1 | 0 → 0 | 0 → 0 |

## Unchanged refresh diagnostic

An independent check opens both landing pages, returns to Projects and dispatches a window focus event. It verifies the server returns only the unchanged marker and waits two animation frames. No synthetic CPU workers run during this diagnostic. The table shows median renderer thread CPU and scripting milliseconds over 20 observations per cell. The numbers include browser instrumentation.

| Engine | Activity | CPU median | Script median |
|---|---|---:|---:|
| Blood | Closed | 12.91 → 5.13 | 8.88 → 1.75 |
| Blood | Open | 14.03 → 4.72 | 9.65 → 1.46 |
| Rust | Closed | 10.97 → 5.14 | 6.90 → 1.75 |
| Rust | Open | 10.63 → 4.62 | 7.10 → 1.54 |

## Measurement and interpretation

The baseline is the [previous private release](activity.md) at e99402f. We kept its dashboard assets and verified their hashes against the earlier run. Each arrow goes from that build to the update in adjacent blocks of one browser session. The native CLI prepared the store and served workspace data through the local adapter. Warm Overview → Projects clicks run in the shared frontend. Do not use these numbers to rank native execution speed.

Four rounds alternate engine order and which frontend runs first for each engine. Each command pins Chrome, the driver, the adapter and eight ordinary-priority workers to the same four logical CPUs. Each condition has one warmup per block and ten retained observations. A round includes 50 measured clicks for each build, engine and Activity state. It uses 500 synthetic tasks, 24 visible cards and all 500 options when following a task. Chrome runs at 1,440 × 900 with reduced motion. External spend is $0, with a ten-minute ceiling on each comparison command.

The driver starts before Playwright activates the link by role and stops when card 24 is visible. Frame time starts inside the click handler and includes two animation frames surrounding the first layout of the 24 cards. It estimates a paint opportunity. The timers cover different work. Driver overhead, renderer work and time awaiting CPU can all affect the result. One-minute load is machine-wide and also includes jobs waiting on I/O.

The threshold is **strictly below 500 ms** at nearest-rank p95 on both timers, for each engine with Activity open and closed in every round. With 50 measurements, observation 48 decides. Every block must be at least 90% busy. Each engine must complete successfully. The [raw record](../comparison/results/response.json) retains every timed observation. Reuse of an engine log across rounds, different asset hashes, mixed browsers and mismatched CPU affinity invalidate the combined report. Run order and worker count depend on invoking the launcher as shown.

## Reproduce from a Linux checkout

Use the two release binaries, Node 24, pinned dashboard dependencies, local Chrome and Python 3. Build e99402f separately with its own dashboard lockfile. Put its app.js and app.css under `target/baseline-e99402f/`. Select four available logical CPUs and run each comparison alone.

```bash
set -e
npm run build --prefix dashboard
export CENTER_CPUS=1,3,5,7
for pair in first second; do
  for order in 1 2; do
    engines="blood rust"
    if [ "$order" = 2 ]; then engines="rust blood"; fi
    for engine in $engines; do
      CENTER_QUALIFY=1 CENTER_STRESS_ROUND="$order" \
        bash dashboard/navigation-load.sh "$engine" > "target/q$pair-$order-$engine.log"
    done
  done
done
python3 -B dashboard/navigation_report.py --qualify \
  target/q{first,second}-{1,2}-{blood,rust}.log > target/qualification.json
for engine in blood rust; do
  CENTER_MEASURE_REFRESH=1 timeout 580 taskset -c "$CENTER_CPUS" \
    node dashboard/navigation.browser.mjs "$engine" 0 4 > "target/refresh-$engine.log"
done
python3 -c 'import json; print(json.load(open("target/qualification.json"))["passed"])'
```

A valid report can describe a miss. Read the top-level `passed` field. The refresh logs are independent diagnostics and are stored in this release's raw record under `refresh`. Each refresh observation is a pair of renderer thread CPU and scripting time in milliseconds.
