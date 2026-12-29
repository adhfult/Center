# Local command center implementation plan

1. Use one Rust binary for task intake, named skill packs, four routing roles and a local dashboard. Snapshot each configuration when the task opens.
2. Make each request pass one policy check. Bind decisions to an immutable request, check budget again at approval and reserve the full ceiling until settlement. Store decisions and evidence in a locked, replayable JSON history.
3. Render the three handoff files from one snapshot. Exercise the CLI with a synthetic run, concurrent approval tests and failure cases. Document security boundaries, operations and design.
4. Compare the permission and budget predicate with a separate Blood implementation using the same matrix. Keep both builds independent. Limit the comparison to local CPU time and zero paid calls.
