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
bash examples/demo.sh rust
for suite in intake proof insights workflows; do
    timeout 150 python3 -B "tests/$suite.py" target/release/center-blood target/release/center
done
for binary in target/release/center-blood target/release/center; do
    timeout 60 python3 -B comparison/pilot.py --smoke --binary "$binary"
done
cargo build --release --locked --offline --example matrix
(cd comparison && timeout 70 blood build --release --offline -o ../target/release/blood-matrix)
timeout 15 python3 -B comparison/compare.py
timeout 300 python3 -B comparison/production.py
timeout 600 python3 -B comparison/full.py "$@"
