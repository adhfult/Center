# Architecture

Center provides two independent single-user, synchronous CLIs written in Rust and Blood. Every invocation reads the same local task format. No database daemon, background worker, provider account or model runtime is required.

```text
Task JSON + skill packs  →  validated snapshot
                                  ↓
CLI command  →  locked task  →  replay history  →  evaluate one action
                                  ↓                       ↓
                         dashboard / packet     persist decision and snapshot
```

## Components

| Path | Responsibility |
|---|---|
| `src/main.rs` | Command parsing, exit status, event timestamps and reporting |
| `src/model.rs` | Versioned types, validation, grant intersection and task transitions |
| `src/lib.rs` | Side-effect-free decision function shared with the Rust comparison driver |
| `src/store.rs` | Exclusive file lock, snapshot reads and atomic replacement |
| `src/report.rs` | Queue, task details, event log, outcome calculations and Markdown |
| `blood/main.blood` | Blood argument parsing, exit status, locking and dispatch |
| `blood/model.blood` | Typed JSON, grants, approval checks, reservations and replay |
| `blood/store.blood` | Strict Unicode handling, private directories, atomic writes and packet staging |
| `blood/report.blood` | Dashboard, metrics, human-readable log and Markdown generation |
| `comparison/full.py` | Shared scenarios, mixed-language checks and measurement orchestration |
| `comparison/main.blood` | Historical standalone microbenchmark, independent of the production CLI |

Rust supports a native CLI with standard file locks. Serde decodes a strict JSON format, tempfile provides same-directory staging and anyhow adds context to command errors. Blood uses the compiler's standard library for JSON, filesystem operations, clocks and exact arithmetic. Neither CLI launches the other. Rust stores indented JSON and Blood writes compact JSON. Compare parsed values to avoid treating whitespace as a state change.

The advisory lock is the same `.lock` file in both builds. Blood opens the exact file and takes an exclusive whole-file lock. Both reject a symlink at the final state directory even with a trailing slash. New tasks check for collisions under lock. Rust also uses no-clobber installation. The store assumes no other writer bypasses that lock.

## State and ordering

Each task lives in `CENTER_DIR/ID.json`. Version 1 stores the original spec, skill packs and ordered events. An event number is its one-based position, unique within the task. Unix seconds supply context. The event order determines precedence even if the clock moves backward.

On every load the CLI validates the snapshot and replays events to rebuild pending requests, reservations, settled cost and the latest outcome. Replay recomputes policy decisions and checks stored verdicts. Changing policy semantics requires a new version or migration. The CLI exposes no history edit command.

A single advisory lock covers all tasks, including reads and exports. A writer creates a temporary file on the same filesystem, writes and syncs it, then installs the new version and syncs the directory on Unix. New tasks use no-clobber creation. A crash before replacement leaves the previous file available. Check `log` after an ambiguous write failure before retrying.

This trades throughput for simple, inspectable state. Replay and file replacement grow with task history. The dashboard reads every task. Revisit the design if long histories or concurrent writers make these operations slow.

## Request lifecycle

1. Validate task status, pack, role, tool name, target and cost floor. Find the intersection of the pack and task grants.
2. Evaluate permissions, then available funds, then approval requirements. The result is `Forbidden`, `OverBudget`, `Pending` or `Allowed`.
3. A pending request holds no funds. A reviewer may reject it or approve the exact recorded fields. Approval rechecks the same policy under the lock. An over-budget approval consumes the pending request and logs the denial. Submit a new request to try again.
4. A positive approved ceiling creates a reservation under the original request number. Settle it once with an actual cost from zero through the ceiling. Zero cancels an unused reservation. Free allowed requests need no settlement.
5. Only tasks with no pending requests or reservations can record an outcome. Parked tasks can resume. Their earlier metrics remain in the history.

The invariant is `settled + reserved ≤ budget`. Comparisons use the available balance before adding the ceiling. This avoids overflowing an unsigned sum, even at the largest representable budget. Rust uses signed 128-bit intermediates for hourly rates. Blood uses the standard library BigInt for the unsigned magnitude before restoring the sign. Both round half cents away from zero.

## Handoff

An export takes one locked snapshot and writes a temporary sibling directory. Renaming the directory makes the complete packet visible together. `SPEC.md` describes the task and available skills. `EVIDENCE.md` includes decisions, denials, costs, evidence and outcomes. `ACCEPTANCE.md` combines task criteria and skill test names with latest test references, open items and outstanding work. Identical test names share a result, so use distinct names for independent checks.
