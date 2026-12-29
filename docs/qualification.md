# Qualify a local machine

Run in the project root on Linux with Python 3, a C compiler and both release binaries. The [comparison checks](results.md) build and test both implementations. Run on an idle machine using its local filesystem and keep the JSON with a note of the source revision and build versions. A complete run has a 580-second watchdog and requires no network or paid service.

```sh
bash comparison/check.sh
python3 -B comparison/qualify.py --device main > target/qualification-main.json
```

Use `--device main` on the primary development machine. The default `other` records timings without applying the main-machine inbox threshold. For quick diagnostics, `--smoke` runs all sizes with two samples and suppresses trigger decisions. `--only blood` or `--only rust` selects one implementation. Use `--blood PATH` and `--rust PATH` to specify other **trusted** local builds.

## Native ARM64

Build on the intended Linux ARM64 host and repeat the checks there.

```sh
bash comparison/check.sh
python3 -B comparison/qualify.py --device arm64 > target/qualification-arm64.json
```

This mode checks the reported host architecture and each selected executable's 64-bit little-endian AArch64 ELF header. It cannot attest the build's origin or rule out emulation. Before recommending a device, require a clean comparison run, both binaries in the full JSON result, measured memory within device limits and successful recovery checks. An x86 run leaves ARM64 unverified.

## Read the measurements

Each invocation gets fresh synthetic stores under a temporary directory. The runner ignores the caller's task location. It compiles the existing [Linux timing helper](../comparison/measure.c) in that temporary directory. Timing includes process startup, lock waits, replay and output to a sink. Peak resident memory covers the measured CLI child, excluding the separate writer, helper and Python process. A timed command that exceeds the helper's five-second alarm fails the run.

- **Inbox** uses one pending request per task. A single writer continuously appends synthetic evidence to a v2 task alongside v1 fixtures. The runner checks all task IDs and ceilings before and after timing, then checks the writer's history length. Three separate 100-task runs and one 1,000-task run each contain 20 timed reads.
- **Replay** uses v1 histories of 2,000, 10,000 and 50,000 events. Every ten events include an approval, a zero settlement, a rejection, a forbidden request, a budget refusal, evidence and an additional pending request. The runner checks the final available balance and pending count before 20 timed `show` commands at each size.
- **Search** uses 10,000 synthetic evidence entries. Each of ten literal queries gets an unmeasured warmup that verifies its ten exact event numbers, followed by one timed search.

The JSON includes raw `[nanoseconds, peak KiB]` samples for inbox and replay, nearest-rank p95 latency, writer append counts and individual search timings. Inspect each implementation's `triggers` object independently.

| Key | When it becomes true |
|---|---|
| `inbox_main` | All three 100-task p95 values exceed 250 ms on the main machine |
| `replay` | 10,000-event p95 exceeds 150 ms or any replay peak exceeds 65,536 KiB |
| `search_index` | At least three warmed queries exceed 300 ms |

A null value means that threshold was not evaluated. A true value calls for investigating the corresponding [roadmap](roadmap.md) storage choice. The runner never changes storage, performs recovery or contacts a device. Any command failure, incomplete projection or incorrect result fails the run. Disregard incomplete output from interrupted runs.

## Run the prepared device bundle

To regenerate the archive with a populated Cargo cache, run `python3 -B comparison/bundle.py`. The [manifest](../comparison/bundle.files) limits the included source files. Review it when changing the package. Extract `center-arm64.tar.gz` into a fresh private directory on an idle Linux ARM64 machine. It includes project source, synthetic fixtures, the comparison scripts and locked Rust dependencies. Supply native Blood 0.0.26, a compatible Clang (20 for matching the reference), Rust 1.89+ including rustfmt and Clippy, a Linux C compiler, Bash, Python 3 and standard Unix utilities. No x86 toolchain or task store is included.

```sh
tar xzf center-arm64.tar.gz
cd center
bash comparison/device.sh
```

The device script checks the host, sets two build jobs, disables Cargo network use, builds both implementations, exercises the comparison suite and writes the compiler versions, check log, workflow measurements and scale JSON below a fresh `target/device.*` directory. Each comparison is capped at ten minutes. The [Blood compiler platform notes](https://github.com/anomalyco/blood#readme) specify an ARM64 CPU baseline. Check compatibility before running on an older board. A passing cloud ARM64 run would qualify that runner only.

### Optional private cloud run

The [inert workflow example](../comparison/private-arm64.yml.example) is outside the workflows directory. It does not run on push or on a schedule. Only after explicit authorization to upload this standalone source, confirm that the repository is private and that the account has included minutes available and a zero spending limit. GitHub's [hosted runner reference](https://docs.github.com/en/actions/reference/runners/github-hosted-runners) lists the standard Ubuntu ARM64 label and explains private-repository usage. An input confirmation cannot check the account's billing settings.

Use the example as `.github/workflows/arm64.yml` only in a dedicated private repository and dispatch it manually. Its read-only job has a ten-minute timeout, verifies the [Blood release](https://github.com/anomalyco/blood/releases/tag/v0.0.26) archive digest, checks out source without persisting credentials and prints summary metrics to the private job log. It uses the runner's available Clang 20, 19 or 18. Check reported versions before comparing results. This template was syntax checked locally. No remote job ran.

### Emulated correctness

On x86-64, `comparison/emulate.sh` cross-compiles both CLIs to AArch64 Linux and uses QEMU user mode for correctness checks. Supply absolute paths for `ARM_CC` (a Clang wrapper with an AArch64 Linux sysroot and linker), `ARM_LIBC` (the guest prefix containing lib and include), `ARM_QEMU` (qemu-aarch64-static) and the Rust target libraries. When using a custom target sysroot, set `CARGO_TARGET_AARCH64_UNKNOWN_LINUX_GNU_RUSTFLAGS` accordingly. The [saved run](../comparison/results/arm64-emulated.txt) used Ubuntu ARM64 cross libraries and QEMU 8.2. The host runs the test drivers, while QEMU runs each guest CLI and guest interruption library. No guest timing feeds the native comparison.

From the full source checkout, after `comparison/emulate.sh build`, run `timeout 580 python3 -B dashboard/guest.py`. This switches the test process to the two guest wrappers for the experiment, recovery and conditional refresh checks. Python and its temporary stores stay on the host. No active dashboard or operator data is involved.

## Later human trial

```sh
umask 077
python3 -B comparison/pilot.py --human target/operator-trial.json
```

Use a fresh reviewer and a private terminal. The script creates disposable synthetic tasks. First locate each requested ceiling in the inbox and review the exact target. Approve only writes to `review.md` costing 50¢ or less and reject the rest. A wrong selection never redirects an approval. Then read five three-file packets and identify the objective, cap, free cents, next action, unresolved criterion and event supporting the last check. Give any suggestions at the end. No live action, real task data or account is involved.

The JSON report records time to locate, time to decide, incorrect approvals, incorrect task selections, correct decisions, missed answers and suggestions. Targets are a median below 30 seconds to locate, zero incorrect approvals across 20 decisions and all six answers correct within 120 seconds per packet. Review deferrals and wrong-task selections even if timing passes. The automated `--smoke` option checks the fixtures and expected answers without producing human scores.

### Assisted and unassisted crossover

Use the full source checkout, a private terminal and synthetic data. This complements the 20-decision pilot with **four matched pairs** of approval and post-shipment checks. Each of the eight exercises has two independent jobs. Review a draft write, then decide whether a shipped brief still has valid proof and which corrective action to take. Each pair appears once with help and once without. The filename, amount or event numbers vary between versions. The script checks real CLI projections in a temporary store. It never applies a participant decision.

First verify the fixtures. These commands produce no human scores or network traffic.

```sh
python3 -B comparison/human_trial.py --smoke --order A
python3 -B comparison/human_trial.py --smoke --order B --backend rust
```

**Facilitator preparation.** Review the fixed cases and answer key separately before testing. Use an independent participant unfamiliar with them. Assign A or B by a coin flip for the first participant and alternate thereafter. Keep the build, model, answer key, sequence and interim results out of view. Start the command privately and let the reviewer see only the exercise prompts. The presence of extra hints can be noticed, so the exercise masks the source and expected answers, with no claim of full participant blinding. For blind scoring, have a second reviewer assess de-identified decisions before revealing condition labels. Use a fresh participant for a different model or engine to limit practice effects.

```sh
umask 077
python3 -B comparison/human_trial.py --human target/crossover-01.json --order A
```

By default assisted rounds add a filename and cost reminder, then show Center’s locally generated checklist. For a separate comparison with model prioritization, use a trusted, already running loopback server and append `--send-synthetic center-test --port 8080` to a fresh trial. Inspect the [advisor disclosure](advisor.md) first. Only synthetic task summaries and ranking choices go to the server. Source text stays private. The model can rank checklist items for the evidence exercise only. Operator answers are never sent. Use no paid service. Model errors remain visible in the report and those pairs are excluded from the time-saving calculation.

**Participant instructions.** Approve only a write to exactly `review.md` costing at most 50 cents. Reject other writes or defer if unsure. The second job has already shipped. Check proof as it stands today. Investigate an open objection, recheck a changed draft or withdrawn test, and choose none when proof is current. Give an optional usefulness rating from 1 to 5 after each round. Enter skips an answer. Never enter personal information.

**Scoring.** Keep the private report with the build version and device notes. Compare wrong approvals, missed regressions, successful recovery decisions and model timeouts by condition before reviewing speed. The report times each draft decision, detection of proof state and selection of a corrective action. Recovery time ends when the correct response is selected and includes any model wait. It measures triage, excluding the actual work of repairing a draft. Review ratings and omissions alongside the paired median seconds saved. This median includes only pairs with two correct recovery decisions and no model error. A missing median means no qualifying pairs. Investigate every wrong approval and missed regression before expanding use. A small pilot cannot establish a general time saving.

## Field trial checklist

Keep device, operator and automation results separate. Do not report a trial as passed until the full protocol has been run. Use synthetic data throughout. Leave each report in a new private directory.

### Before recruiting

1. Record the kit checksums, build revision, mode, machine, display size, assistive technology and any deviations. Give each participant a random study ID. Keep no names, account data or recordings in the workspace.
2. Run `bash dashboard/check.sh` once for native, API and full browser coverage. Then run `bash comparison/release.sh 10` from the same built checkout. This second gate fingerprints the two binaries, browser assets and test inputs. Each pass gets fresh stores, four writer orders, concurrency and malformed-history tests, independent finance, evidence and ranking examples and both browser workflows. It stops on the first failure or file change. It repeats a focused release check. It excludes compilation, the wide browser matrix and hardware timing.
3. On an x86-64 development host with the guest prerequisites above, run `bash comparison/emulate.sh build` first. With those binaries unchanged run the `cli`, `intake`, `proof`, `insights` and `workflows` stages separately. Prefix each invocation with `timeout 580`. Check exit codes for every stage. Each comparison has a separate ten-minute limit and zero external spend.

### Operator protocol

Recruit at least five new operators. Use a fresh demo for training. Run the 20 decisions and five packets once per person. Counterbalance the eight crossover exercises by alternating order A and B. Do not coach through the measured tasks. Capture all first attempts, abandoned decisions, wrong selections, model waits, review time, edits and failed recoveries. Ask what evidence changed each decision.

| Exercise | Required observation |
|---|---|
| Approval by keyboard | Find a pending request. Confirm task, target, maximum, pool and affected siblings. Change the shared budget in the fixture. Verify a stale approval stays pending. Check Escape during loading and focus return. |
| Recovery with a screen reader | Identify the incomplete state before any total. Locate recovery and open a verified copy. Read the differences and the independent charge register before switching. |
| Handoff with a screen reader | Identify a withdrawn claim, follow its supporting records, distinguish original failure from current state and verify all three files in the chosen profile. |
| Whole-store rollback | Use the scenario below. Record unexplained charges, missing requests and which copy the operator selects. |

Require zero incorrect approvals, a median locate time below 30 seconds and six correct answers in at most 120 seconds for **every** packet. Report denominators, each participant’s results and all omissions. A zero-error pilot still has substantial uncertainty. For the guide, require zero missed critical regressions, no increase in incorrect approvals and an improvement in correct recovery or total time including model and editing overhead. Report paired differences and uncertainty. Keep suggestions off when results are inconclusive.

### Independent restore drill

Give the operator two separately verified copies, an independent register and a fresh restore destination. One copy predates the invoice. The register records a 100¢ shared cap, an 80¢ approval for `brief`, a 37¢ settlement, and an undecided 60¢ request #1 on `next`. Keep the expected answer separate during the exercise. Both copies pass internal validation. The reconciled copy must show 37¢ paid, no hold, 63¢ available and only the request on `next` pending. Have the operator identify why the older copy is unsafe. Use **Download checkpoint** on the reconciled original before preparing the two restored workspaces. Ask the reviewer to compare each candidate using that same separately kept file. The report should flag the older copy. A reviewer must still account for activity after capture. The source test `dashboard/test_release.py` and the packaged check `python3 -B dashboard/verify_kit.py` supply automated controls.

### Native device recording

Use the offline device kit on the intended 4 GB Linux ARM64 machine. Run `bash comparison/device.sh` in the extracted source. For the browser exercise use the matching dashboard kit and a browser on the intended client. Record cold-start time, then collect at least 20 warm navigations to Projects with 500 synthetic tasks. Measure from activation through first visible page, record the rendered row count and verify the last page. Report p50 and nearest-rank p95, including failures. Target a warm p95 under 500 ms and contended approval p95 under one second. Record browser, adapter and engine memory on the actual hosts separately and together, with and without competing work. Preserve device, load, client placement and all raw timings with the result. QEMU does not qualify performance.
