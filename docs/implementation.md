# Nine phase implementation record

Work follows the [approved roadmap](roadmap.md). Blood is the primary implementation. Rust remains a native, independent reader and writer with the same contract.

1. Freeze cross-language examples for the inbox, historical decision reasons and dry runs.
2. Provide reviewed draft intake, pack metadata and schemas.
3. Make v2 the default for new work, preserve v1 replay and migrate only into fresh copies. Use stable event receipts and conditional writes.
4. Attach verification and corrections to revisions.
5. Reconcile cost and compute shared limits under the store lock.
6. Add private and shareable packet previews and exports.
7. Expose these views in a keyboard interface and a plain text search.
8. Evaluate versioned synthetic cases, saved checkpoints and aggregate return.
9. Verify independent restore, fault handling, scale and device portability. Distinguish measured hardware results from pending physical trials.

Each comparison uses only synthetic, local data and costs $0. Bound individual test processes and cap each comparison at ten minutes.

## Delivery record

| Phase | Delivered behavior | Reproducible check |
|---|---|---|
| 1 | Read-only review queue, explanations, historical balances, permission and amount filters | [Preview expectations](../examples/preview.json), [two competing requests](../tests/workflows.py), [100 and 1,000 tasks](../comparison/qualify.py) |
| 2 | Guided drafts, four templates, JSON editor schemas, pack validation and comparison, inert imports | [Intake](intake.md) and [negative cases](../tests/intake.py) |
| 3 | V2 event receipts, idempotent replay, explicit expiry, revision checks, verified v1 migration to a copy | [Operator guide](operations.md), [interruption harness](../tests/interrupt.c) |
| 4 | Sources, quotes, revisions, claims, deterministic checks, corrections and waivers | [Proof guide](proof.md), [cross-language evidence checks](../tests/proof.py) |
| 5 | Forecasts, reported usage, incident handling, refunds, aging and shared budgets | [Accounting and competing child tests](../tests/workflows.py) |
| 6 | Private and shareable three-file handoffs, previews, change markers, deterministic output | [Handoff checks](../tests/proof.py), [five seeded resumptions](../comparison/pilot.py) |
| 7 | Keyboard desk, explicit high-impact warnings, stale refresh protection and literal local search | [Desk tests](../tests/workflows.py) and [operator pilot](qualification.md#later-human-trial) |
| 8 | Offline split evaluation, route advice, weighted outcomes, stop conditions and repeat drafts | [30 synthetic cases](insights.md) and [expected results](../tests/insights.py) |
| 9 | Locked backups, candidate restoration, replay checks, interruption tests, measured storage thresholds and device harness | [Results](results.md) and [qualification procedure](qualification.md) |

## Release decisions

Use Blood as the primary executable and keep the independent Rust implementation as a compatibility check. Both can operate a store without launching the other. Retain JSON and the single cooperative lock until repeated measurements justify a database. Keep proposals inert and restrict new integrations to separately approved work.

The operator pilot is prepared for a later human trial. The ARM64 binaries passed under emulation. Native ARM64 performance and memory qualification are deferred to the device run. Neither of those field results is counted as a pass. Implementation effort estimates in the [roadmap](roadmap.md) are historical.
