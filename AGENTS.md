# Working on Center

- Keep the project standalone and local-first. The CLI records decisions and costs. Never make a task field, route, skill or evidence string executable.
- Preserve deny-by-default grants, per-request approvals, exact cent accounting and the lock across every read-modify-write operation. Review versioning before changing replay semantics.
- Use isolated temporary directories and synthetic data in tests. Avoid real task stores and credentials. Keep generated local state out of source control.
- Run `cargo fmt --check`, `cargo clippy --locked --all-targets -- -D warnings`, `cargo test --locked` and `bash examples/demo.sh`. For cross-language changes run `bash comparison/check.sh` with Blood 0.0.26 and Clang 20. Keep both full CLIs compatible. If the decision predicate changes, update and run the separate [policy matrix](docs/comparison.md).
- See [architecture](docs/architecture.md) and [security](docs/security.md) before modifying storage or permissions.
