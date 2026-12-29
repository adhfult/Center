#!/usr/bin/env bash
# Verify both production CLIs. Add --bench to replace the local measurement file.
set -euo pipefail
cd "$(dirname "$0")/.."
unset CENTER_TEST_BIN
cargo fmt --check
cargo clippy --locked --all-targets -- -D warnings
cargo test --locked
cargo build --locked --release
(cd blood && timeout 60 blood lint)
bash blood/build.sh
cargo test --locked --release --test cli
CENTER_TEST_BIN="$PWD/target/release/center-blood" cargo test --locked --release --test cli
bash examples/demo.sh
bash examples/demo.sh blood
timeout 600 python3 -B comparison/full.py "$@"
