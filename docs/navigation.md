# Large workspace performance

29 December 2026 · supervised local software · Linux x86-64 · 500 synthetic tasks

This report covers the earlier four-worker test. See the [eight-worker Activity comparison](activity.md) for the subsequent build and its limits.

**9.50/10 for supervised local software**, up from 9.45. Performance moves from 9.0 to 9.5 under the agreed warm-navigation target. The other nine equally weighted engineering judgments remain 9.5. The score excludes physical ARM64 performance and human usability. Both remain [separate field checks](qualification.md#field-trial-checklist).

On the release build, all four engine and Activity combinations cleared 500 ms at p95 on both timers. The slowest of the 200 measured release interactions was 447.6 ms. Median renderer scripting dropped from 14.75–17.1 ms to 4.4–5.2 ms. Median renderer CPU fell in every condition.

**One regression matters.** With Activity open on Blood, the release driver p95 rose from 202.1 to 228.7 ms against the paired baseline. In-page p95 fell from 96.6 to 84.5 ms. The preceding routing run had a different regression on Rust with Activity open, where driver p95 rose to 497.3 ms and two clicks exceeded 500 ms. The first candidate missed the driver target on Blood. All three runs are preserved below. The release run had less unrelated host contention. The paired baseline itself also cleared 500 ms in the release run. These results support the measured workload and leave uncertainty on severely oversubscribed hosts.

## Historical comparison

All columns show p95 in milliseconds. The first two are the [earlier paired driver results](software-qualification.md#paired-project-navigation). Background activity differed between runs. Use the last two driver columns for the direct comparison. Only the last column measures the in-page frame.

| Engine | Activity | 7590a80 | cda3173 | cda3173 under new load | Current | Current frame |
|---|---|---:|---:|---:|---:|---:|
| Blood | Closed | 353 | 306 | 305.7 | 141.9 | 53.1 |
| Blood | Open | 460 | 489 | 202.1 | 228.7 | 84.5 |
| Rust | Closed | 601 | 555 | 216.8 | 137.0 | 48.2 |
| Rust | Open | 563 | 569 | 252.5 | 196.0 | 66.7 |

## Paired run after the routing change

[Routing observations](../comparison/results/navigation-routing.json) include the original scroll behavior.

Minimum measured CPU use was 99.51%. One-minute host load ranged from 16.17 to 23.41. Values are median / p95 in milliseconds.

| Engine | Activity | Driver before | Driver after | Frame before | Frame after | Renderer CPU before | Renderer CPU after |
|---|---|---:|---:|---:|---:|---:|---:|
| Blood | Closed | 180.45 / 323.7 | 142.8 / 267.3 | 97.45 / 166.7 | 56.1 / 118.1 | 63.2 / 76.9 | 43.05 / 66.8 |
| Blood | Open | 213.8 / 473.2 | 196.1 / 332.3 | 113 / 264 | 73.3 / 150.6 | 77.25 / 114.1 | 53.65 / 86.8 |
| Rust | Closed | 202.35 / 368.5 | 174.65 / 349.2 | 101.2 / 219.2 | 61.35 / 142.3 | 68.7 / 133 | 51.1 / 110.8 |
| Rust | Open | 191.15 / 359.6 | 159.65 / 497.3 | 97 / 195.3 | 57.45 / 235.3 | 72.65 / 158.6 | 55.65 / 133 |

## Confirmation on the release build

The 497.3 ms result left only 2.7 ms of headroom. A [separate confirmation](../comparison/results/navigation.json) repeated the entire comparison after fixing scroll restoration. The scroll fix prevents Back from placing the focused heading offscreen. The release also gives project and page selectors enough space for their labels and arrows. Both sets are reported independently.

Minimum measured CPU use was 99.91%. One-minute host load ranged from 9.25 to 11.60. Values are median / p95 in milliseconds.

| Engine | Activity | Driver before | Driver after | Frame before | Frame after | Renderer CPU before | Renderer CPU after |
|---|---|---:|---:|---:|---:|---:|---:|
| Blood | Closed | 138.2 / 305.7 | 97.6 / 141.9 | 67.2 / 157.3 | 34.1 / 53.1 | 64.95 / 139.6 | 43.3 / 58 |
| Blood | Open | 128.6 / 202.1 | 118.05 / 228.7 | 67 / 96.6 | 44 / 84.5 | 66.4 / 105.9 | 57 / 90.8 |
| Rust | Closed | 128.7 / 216.8 | 96.85 / 137 | 62.6 / 106.1 | 30.8 / 48.2 | 62.25 / 100.9 | 39.1 / 52.7 |
| Rust | Open | 133.95 / 252.5 | 104.75 / 196 | 69.45 / 122.4 | 36.65 / 66.7 | 67.9 / 94.1 | 44.6 / 71 |

## First paired run

[First observations](../comparison/results/navigation-first.json) use the landing-view changes at 2c0543b. The final build also avoids the extra hash event and scroll work for cross-page clicks. All three runs alternate against the same cda3173 frontend. Since background work varied, differences between runs cannot be attributed solely to the routing change.

Minimum measured CPU use was 98.81%. One-minute host load ranged from 19.13 to 29.15. Values are median / p95 in milliseconds.

| Engine | Activity | Driver before | Driver after | Frame before | Frame after | Renderer CPU before | Renderer CPU after |
|---|---|---:|---:|---:|---:|---:|---:|
| Blood | Closed | 373.6 / 1173.6 | 290.2 / 771.4 | 175.15 / 687.9 | 118.25 / 258.1 | 104.4 / 205.3 | 61.75 / 111.5 |
| Blood | Open | 347.05 / 699.9 | 272.7 / 548.3 | 191.15 / 408.5 | 112.25 / 284.1 | 106.35 / 198.2 | 70.15 / 155.6 |
| Rust | Closed | 188.75 / 467.4 | 201.85 / 479.2 | 103.8 / 249.6 | 68.1 / 195.5 | 71 / 179.8 | 58.45 / 121.5 |
| Rust | Open | 215.6 / 403.3 | 186.85 / 399.4 | 110.5 / 207 | 72.75 / 186.5 | 78.7 / 119 | 60.5 / 117.9 |

## What changed

The old path mounted the landing view, recreated controls and formatted the chart's dates on each visit. A Chromium CPU sample of the old build showed focus, DOM insertion and removal, garbage collection and repeated date formatting. A first attempt that switched panels with ordinary display hiding still spent substantial time in layout and styling. On this shared host that short Blood diagnostic included a 1,354 ms driver sample. The next short run using layout containment still saw a 710 ms interaction. These development probes had different host loads and fewer observations. All three paired runs alternate build order and add a fixed competing workload.

- Ordinary sidebar clicks update the route immediately. A single history entry records each cross-page move. React focuses the new heading and resets scroll once. Same-page changes can still signal an approval tab with a fragment event. The URL, keyboard activation, modified links, browser history and heading focus are retained.
- In workspaces over 24 tasks, Overview and Projects reuse at most two visited views while switching between them. Only one contributes height. The inactive one is clipped, hidden from rendering and accessibility, and inert. Input changes and button or disclosure clicks discard that view on departure. Leaving the pair or blocking the workspace removes it. There is no stored page snapshot.
- The tradeoff is retaining two component trees during warm switches. Initial work still scales with the workspace. Derived alerts and the Activity inspector no longer rebuild just because the page changed. Context updates propagate through both views. A fresh task array replaces earlier summaries, including hidden rows. The two native executables, state protocol and decision checks are unchanged. The date formatter is shared across each chart series.
- Refresh remains available at 350 px. The main actions move below the heading where the old layout hid the refresh control.

## Measurement

Both executables load the same kind of temporary workspace. Two tasks share a budget, with an approval, incident, loss and credit on the first. Another 498 tasks have short histories. Once state is loaded, navigation is local to the shared browser application. This test cannot establish a faster native engine. Native throughput, cold launches, full refresh and real ARM64 performance are separate questions.

Google Chrome 154.0.8037.57 ran headless at 1,440 × 900 with reduced motion on Linux x86-64. The browser, driver and server shared logical CPUs 1, 3, 5 and 7. One continuous low-priority computation ran on each at nice +5. This fixes the added work and CPU affinity. Other activity on the host still varies. Busy percentage is the change in the selected CPUs' non-idle, non-I/O-wait ticks divided by total ticks. One-minute load averages cover the whole eight-thread host.

Each engine alternates ten blocks between the two frontends, starting with the old build on Blood and the new build on Rust. Each block tests Activity closed and then open following the same task. Each condition discards one warmup, then keeps ten observations. Each table cell has 50 samples. The p95 is sorted sample 48. The [raw record](../comparison/results/navigation.json) contains the hashes, block order, load and timings.

- **Driver** includes Playwright locating and clicking the Projects link by role from Overview, then waiting for the 24th card to be visible. The untimed reset checks the project cards are hidden because the updated UI can keep them mounted.
- **Frame** starts at the real click event. It waits for 24 cards with the first visible and laid out, then another animation frame. This estimates a paint opportunity and excludes time before dispatch. It cannot measure the physical screen.
- **Renderer CPU** uses Chromium's thread clock around the driver interaction. This includes test work in the renderer. Scripting, layout and style counters can overlap. Waiting for CPU time and most compositor work fall outside the thread clock.

## Regression checks

The native suite covered both demos, the 6,144-case policy matrix, 45,024 independent policy expectations per engine, four writer orders, 12 lock races and malformed histories. All 71 dashboard Python tests passed, including three controls on the timing gate. The testing pass also covered both engines' thirteen-screen workflows at five widths, checkpoint and advisor workflows, and 56 automated accessibility scans. The native code was unchanged throughout.

The focused 500-task browser regression visits the final page, verifies a disclosure, moves through history by keyboard and browser controls, and checks focus, scroll position and hidden controls. It refreshes after a task changes behind Overview, checks the new goal, corrupts a record, verifies both views disappear, then restores it. Both engines passed, including 100 dialog cancellations each after fixing scroll restoration. The final mobile spacing adjustment passed a further focused run with ten cancellations per engine. At 350 px both the project filter and page selector have space for their labels. Run `node dashboard/assurance.browser.mjs` to repeat the full focused check.

## Reproduce from source

Use the locked dashboard dependencies, a local Chrome, both release CLIs, Python 3, Node 24 and Linux taskset. Build the trusted cda3173 revision separately and copy its compiled app.js and app.css to target/baseline-cda3173/. The runner verifies both against [the saved hashes](../comparison/results/software.json) before serving either. Run the engines sequentially to keep them from competing with each other. The two commands below each cost $0 externally and stop within ten minutes. Choose four distinct available logical CPUs with CENTER_CPUS if necessary and use the same set for both.

```bash
npm run build --prefix dashboard
bash dashboard/navigation-load.sh blood > target/blood-navigation.jsonl
bash dashboard/navigation-load.sh rust > target/rust-navigation.jsonl
python3 -B dashboard/navigation_report.py target/{blood,rust}-navigation.jsonl > target/navigation.json
```

The report rejects missing, duplicate or malformed samples, inconsistent CPU sets and mismatched builds. It records a pass only for at least 90% CPU use in every measured block and p95 strictly below 500 ms on both timers for all four engine and Activity combinations. A slow machine can use non-overlapping block ranges, for example `blood 0 4` and `blood 4 10`, and pass all the logs to the same report command.
