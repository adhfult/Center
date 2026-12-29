# Activity under load

This is the earlier 9.45 assessment. See the [subsequent four-round qualification](response.md) for the current build.

**The original Blood regression improved in the paired four-worker test. Center still misses its 500 ms target under heavier contention.** The previous [9.50 score](navigation.md) covers a narrower workload. Across all four heavy rounds the stricter software score is **9.45/10** with performance at 9.0 and the other nine areas at 9.5. These equally weighted judgments cover supervised local use. Physical ARM64 timing and human trials remain separate.

With Activity open and four workers, Blood's driver p95 fell **14.4%**, from 204.9 to 175.4 ms. Frame p95 fell from 88.5 to 62 ms. Median layout work fell from 4.45 to 2.90 ms and median renderer CPU from 56.75 to 48.55 ms. The earlier release recorded 228.7 ms on another run. The 204.9 ms paired result provides the more useful comparison because it used the same host session and adjacent blocks. Rust also improved with Activity open. Blood with Activity closed took 13.4 ms longer at frame p95.

**Two of four eight-worker rounds passed.** Both repeats passed after host load fell, with only 2.8 ms of headroom on Rust with Activity closed in round four. Blood's open-panel p95 improved in rounds two and three, rose 4.8 ms in round four and rose 978.6 ms in the first round. Pooling all four rounds, the median improved in every condition. The open-panel p95 worsened for both engines, from 776.1 to 1,131.5 ms for Blood and 574.4 to 665.1 ms for Rust. The Blood frame p95 also worsened. Scheduling and browser work both warrant investigation. The two timers do not isolate them.

All 2,000 timed actions from the five successful launcher pairs are included. The failed diagnostic is documented separately. The same assets ran throughout. One-minute host load varied from 15.65 to 48.85 in the heavy tests, so adjacent blocks can still see different amounts of contention. Even the baseline missed the driver target in several conditions. Treat the last two passes as evidence the build can meet the target on this machine, with limited headroom and no assurance under additional pressure.

Use the results as evidence about browser navigation. Neither a CLI speed ranking nor a guarantee on an arbitrary host follows from this test. The practical limit is a workspace competing with sustained CPU jobs. Keep those jobs off the interactive CPUs where possible. For a new optimization, measure input dispatch delay, browser rendering and time spent waiting for the scheduler separately. Repeat with the same paired gates. A lower layout time alone cannot qualify a release.

## [Original four-worker load](../comparison/results/activity-ordinary.json) · Pass

One worker per logical CPU, with a nice adjustment of +5. The arrows compare 5b29865 with the update in the same run. All timing columns are in milliseconds.

The assigned CPUs were at least 100.00% busy. One-minute host load ranged from 13.52 to 19.52.

| Engine | Activity | Driver p95 | Frame p95 | Median renderer CPU | Median layout |
|---|---|---:|---:|---:|---:|
| Blood | Closed | 192.1 → 181.4 | 67.1 → 80.5 | 44.85 → 46.35 | 2.9 → 2.8 |
| Blood | Open | 204.9 → 175.4 | 88.5 → 62 | 56.75 → 48.55 | 4.45 → 2.9 |
| Rust | Closed | 306.5 → 227.7 | 124.7 → 102.3 | 44.85 → 42.1 | 2.75 → 2.9 |
| Rust | Open | 233.6 → 217.5 | 98.2 → 87.3 | 47.55 → 46.9 | 3.6 → 2.75 |

## Eight workers on four CPUs

All four runs below used normal worker priority. The same browser checks, assets, number of tasks and timing boundaries apply throughout.

## All four heavy rounds combined

Each cell compares 200 warm clicks on 5b29865 with 200 on the updated build. Times are milliseconds. The last columns count clicks at or above the limit. Each round must pass on its own.

| Engine | Activity | Driver median | Driver p95 | Frame p95 | Driver ≥500 ms | Frame ≥500 ms |
|---|---|---:|---:|---:|---:|---:|
| Blood | Closed | 246.3 → 235.3 | 730.5 → 706 | 278.4 → 286.2 | 32 → 32 | 2 → 0 |
| Blood | Open | 255.5 → 243.7 | 776.1 → 1131.5 | 316.6 → 416.8 | 30 → 41 | 1 → 6 |
| Rust | Closed | 257.25 → 252.95 | 515.8 → 624.6 | 201.4 → 275.5 | 13 → 26 | 0 → 5 |
| Rust | Open | 269.3 → 261.15 | 574.4 → 665.1 | 203.5 → 235.9 | 19 → 21 | 1 → 1 |

## [Round 1](../comparison/results/activity-1.json) · Miss

The assigned CPUs were at least 99.53% busy. One-minute host load ranged from 25.78 to 48.85.

| Engine | Activity | Driver p95 | Frame p95 | Median renderer CPU | Median layout |
|---|---|---:|---:|---:|---:|
| Blood | Closed | 1150.2 → 883.9 | 413.5 → 399.7 | 67.4 → 69.1 | 3.75 → 3.45 |
| Blood | Open | 992.5 → 1971.1 | 369.7 → 602.5 | 68.9 → 89.65 | 5.25 → 3.45 |
| Rust | Closed | 588.4 → 1478.9 | 278.6 → 740.7 | 58.5 → 57.05 | 3.2 → 3.65 |
| Rust | Open | 721.7 → 830.3 | 303.7 → 346.7 | 64.45 → 63.3 | 4.7 → 3.45 |

## [Round 2](../comparison/results/activity-2.json) · Miss

The assigned CPUs were at least 95.74% busy. One-minute host load ranged from 17.41 to 25.29.

| Engine | Activity | Driver p95 | Frame p95 | Median renderer CPU | Median layout |
|---|---|---:|---:|---:|---:|
| Blood | Closed | 700.1 → 656.6 | 278.4 → 332.9 | 49.45 → 50 | 3.35 → 3 |
| Blood | Open | 873 → 705.7 | 349.4 → 276.3 | 61 → 56.1 | 4.45 → 3.2 |
| Rust | Closed | 523.4 → 624.6 | 210.4 → 275.5 | 54.4 → 53.65 | 3.35 → 3.35 |
| Rust | Open | 512.7 → 594.6 | 203.5 → 237.7 | 56.25 → 59.55 | 4.3 → 3.45 |

## [Round 3](../comparison/results/activity-repeat-1.json) · Pass

The assigned CPUs were at least 99.74% busy. One-minute host load ranged from 15.65 to 19.18.

| Engine | Activity | Driver p95 | Frame p95 | Median renderer CPU | Median layout |
|---|---|---:|---:|---:|---:|
| Blood | Closed | 328.4 → 292.2 | 146.3 → 117 | 39.1 → 41.45 | 2.75 → 2.7 |
| Blood | Open | 367.2 → 333.6 | 146.6 → 133.1 | 43.3 → 45.8 | 3.9 → 2.9 |
| Rust | Closed | 375.8 → 401.4 | 171.6 → 141 | 41.7 → 40.35 | 2.6 → 3.15 |
| Rust | Open | 528.9 → 274.8 | 183.1 → 114.3 | 50.65 → 42 | 3.8 → 2.75 |

## [Round 4](../comparison/results/activity-repeat-2.json) · Pass

The assigned CPUs were at least 99.55% busy. One-minute host load ranged from 18.13 to 25.42.

| Engine | Activity | Driver p95 | Frame p95 | Median renderer CPU | Median layout |
|---|---|---:|---:|---:|---:|
| Blood | Closed | 356.3 → 346.5 | 155 → 118.7 | 44.1 → 38.4 | 2.6 → 2.8 |
| Blood | Open | 333.9 → 338.7 | 123.4 → 140.7 | 45.15 → 40.15 | 3.55 → 2.6 |
| Rust | Closed | 350.5 → 497.2 | 154.9 → 191.3 | 46 → 45.85 | 3 → 2.7 |
| Rust | Open | 574.4 → 385.3 | 187.4 → 137.1 | 52.05 → 46.8 | 4.1 → 2.85 |

## What changed

The [previous release](navigation.md) recorded an Activity-open Blood regression of 202.1 to 228.7 ms in the Playwright p95, even though click-to-frame p95 fell from 96.6 to 84.5 ms. This was dashboard navigation after the task data loaded. The selected native CLI does the initial read and validates updates. React and the browser handle the switch between Overview and Projects.

Removing 499 inactive options in a short diagnostic did not improve latency reliably. Center keeps all 500 choices. The previous automatic grid sizing let main content shrink to its intrinsic width with the inspector open. In one 1,440 px profile this produced a 753 px main column despite 878 px of available space. The update uses the available width, contains layout within each column and lets the sticky desktop Activity panel repaint on its own layer. In the same profile, the inspector kept its 285 px width and 589 px height. Navigation links with unchanged state reuse their React output. No page slicing, test criteria, budget logic, approval checks or store formats changed.

## Protocol

- Chrome 154 on Linux x86-64, reduced motion, 1,440 × 900, 500 synthetic tasks with one settled dispute and credit. Open Activity follows the same task on both builds. The harness checks the 500 options, history action and selected ID. Every timed switch goes from Overview to Projects and waits for the 24th visible card.
- The [earlier benchmark](navigation.md) ran one low-priority worker per logical CPU. This test pins two normal-priority workers per CPU to the same four logical CPUs as Chrome, Playwright and the local adapter. This establishes sustained contention. It cannot control other processes, memory pressure or host scheduling.
- Each round exercises both native implementations. For each engine, ten blocks alternate between the trusted 5b29865 assets and the new build on the same temporary store. Each block measures Activity closed and open. Each condition has one warmup and ten retained observations. Rounds two and four reverse the engine and frontend order. After the first pair, the four-worker check ran as host load dropped. A second pair repeated the eight-worker test on the exact same assets, with the original order restored for round three. Each engine command has a ten-minute ceiling and costs $0 externally.
- Each round has 50 measurements per build, engine and Activity state. Nearest-rank p95 is observation 48. **Driver** starts before Playwright finds and activates the link. **Frame** starts at dispatch of the real click and measures until the second animation frame after the 24 cards appear with the first laid out. It approximates a paint opportunity. Both p95 values must stay below 500 ms in all four conditions in each round. A minimum of 90% CPU use is required for every block. Renderer thread time counts CPU used on that thread. It omits scheduling delays and much compositor work. The timers have different boundaries and their difference cannot be attributed to one cause.
- The first diagnostic launcher exited with status 127 after printing 200 Blood timings. A mid-run script edit broke the final worker check. [Those observations](../comparison/results/activity-diagnostic.json) are separate and never count toward qualification. The launcher now uses a forced cutoff, and the browser runner tears down its server and temporary workspace on error.

## Reproduce

Run in a source checkout with both release CLIs, pinned dashboard dependencies, Chrome, Node 24, Python 3 and Linux taskset. Build the 5b29865 dashboard separately using its lockfile. Place its generated app.js and app.css in target/baseline-5b29865. The runner checks their SHA-256 values against the [previous release record](../comparison/results/navigation.json). Use four distinct logical CPUs that are available to the current process. Run one engine at a time.

```bash
set -e
npm run build --prefix dashboard
export CENTER_CPUS=1,3,5,7
for engine in blood rust; do
  CENTER_COMPARE_ACTIVITY=1 bash dashboard/navigation-load.sh "$engine" > "target/ordinary-0-$engine.log"
done
python3 -B dashboard/navigation_report.py target/ordinary-0-{blood,rust}.log > target/ordinary.json
for phase in stress repeat; do
  for round in 1 2; do
    engines="blood rust"
    if [ "$round" = 2 ]; then engines="rust blood"; fi
    for engine in $engines; do
      CENTER_STRESS_ROUND="$round" bash dashboard/navigation-load.sh "$engine" > "target/$phase-$round-$engine.log"
    done
    python3 -B dashboard/navigation_report.py "target/$phase-$round-"{blood,rust}.log > "target/$phase-$round.json"
  done
done
```

Use only complete logs from commands that exited successfully. Inspect the `passed` field in every JSON report. A valid report can describe a failed target. When slower machines need split runs, keep the same round number and supply all non-overlapping block ranges to the report generator.
