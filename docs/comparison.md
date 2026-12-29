# Production policy checks and historical comparisons

## Test the production decision paths

With both toolchains configured and Rust dependencies cached, run this from
the project root. The command uses synthetic data, costs $0 and times out
after five minutes.

```bash
timeout 300 python3 -B comparison/production.py
```

The [runner](../comparison/production.py) copies the current native sources
to a temporary directory under `target/`. It renames each copied CLI entry
point and appends a small [Blood](../comparison/production.blood.in) or
[Rust](../comparison/production.rs) test driver. The production assessment
functions stay intact. Builds use offline mode and separate output paths.
No operator store or installed release binary is changed.

Each driver replays a synthetic v2 task, sets the balance, shared limit,
incident and closure inputs, and calls the production `assess` function.
The runner compares **each engine separately** against a Python policy table.
It checks verdict and reason, action and spending grants, review requirements,
requested and available cents, shortfall and projected balance. Invalid
requests must return an error. Every ordinary decision must include guidance.
On a disagreement it reports the engine, row, input and both answers.

The 45,024 expectations per engine cover the following.

- **43,008 grant and cost cases** vary all six permissions, task and skill
  action grants, their separate spend grants, gates, prior approval,
  incident status, ceilings and balances of 0, 1, 100 and the u64 maximum,
  and skill limits of 0, 1, the maximum or absent. For the spend action,
  the action grant and spend grant are the same permission.
- **1,536 accounting cases** vary the shared cap, held and settled amounts,
  permission, ceiling, gate and approval.
- **384 closure and tool cases** vary task and skill tool availability,
  shipment, permission, approval and ceiling.
- **96 validation cases** test minimum estimates, unknown roles or skills,
  invalid tool IDs and empty targets.

These fixtures isolate assessment logic. Use the full CLI suite for event
replay, receipt validation, enrollment, storage integrity and competing
writers. The construction of state directly in the drivers makes these
checks unsuitable for measuring end-to-end latency.

## Historical policy-only comparison

The [complete two-CLI benchmark](full-comparison.md) supersedes this early experiment. These drivers measure only a predicate.

The original experiment compared the initial Rust CLI predicate with a Blood driver. Both languages now provide complete CLIs. Both produce a deterministic stream of verdicts. This gives a cross-check of the policy without requiring a second toolchain for normal use.

## Local results

Linux x86-64, Rust 1.98.1 and Blood 0.0.26 with Clang 20.1.2, both release builds. The comparison used local CPU only and incurred $0 in API charges.

| Matrix driver | Median launch through exit | Executable size |
|---|---:|---:|
| Rust | 3.486 ms | 462,208 bytes |
| Blood | 4.204 ms | 127,848 bytes |

Both returned exactly 1,536 matching decisions. The counts were 1,056 forbidden, 144 over budget, 152 pending and 184 allowed. The matrix combines six permissions, four independent booleans and four values each for the requested ceiling and remaining budget. The booleans are action granted, spend granted, task gate and approval. The cent values are 0, 1, 100 and the unsigned 64-bit maximum.

The runner warms each program once, then alternates order for 31 measured samples each. Timing includes process creation, computing the full matrix, collecting stdout and exit. OS scheduling and startup overhead matter at this scale. Binary sizes include the respective build defaults. The test covers the final decision predicate only. It excludes JSON, locking, routing and evidence handling. These results cannot establish which language would run a full command center faster.

Rust had the lower median here and already supplies the CLI's storage and concurrency primitives. Blood produced the smaller driver. The later full-CLI results cover the workflows that determine the product choice.

## Run the current matrix

The drivers now also vary the incident flag and pack maximum. The expanded 6,144 decisions matched with 4,992 forbidden, 168 over budget, 428 pending and 556 allowed. The CLI tests independently exercise real pack grants, receipts and reservations. The original timing above predates this expansion.

Install both compilers and a compatible Clang. Set `BLOOD_CC` to your Clang path if needed. From the project root, run the following with cached Rust dependencies.

```bash
cargo build --locked --offline --release --example matrix
(cd comparison && timeout 70 blood build --release --offline -o ../target/release/blood-matrix)
timeout 15 python3 -B comparison/compare.py
```

The comparison exits unsuccessfully on a disagreement, unexpected output length or missing verdict category. Agreement alone does not establish correctness. Run `cargo test --locked` for the independent expected outcomes and end-to-end state transitions.
