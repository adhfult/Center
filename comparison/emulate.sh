#!/usr/bin/env bash
# Optional Linux guest correctness run. Never used for native timings.
set -euo pipefail
cd "$(dirname "$0")/.."
: "${ARM_CC:?absolute path to a trusted Clang wrapper with ARM64 sysroot}"
: "${ARM_LIBC:?absolute path to the directory containing lib/ld-linux-aarch64.so.1}"
: "${ARM_QEMU:?absolute path to qemu-aarch64-static}"
export CARGO_TARGET_AARCH64_UNKNOWN_LINUX_GNU_LINKER="$ARM_CC"
out="$PWD/target/emulated"
mkdir -p "$out"
(cd blood && BLOOD_CC="$ARM_CC" timeout 130 blood build --offline --release \
    --target aarch64-unknown-linux-gnu -o "$out/center-blood")
timeout 160 cargo build --offline --locked --release --target aarch64-unknown-linux-gnu
"$ARM_CC" -isystem "$ARM_LIBC/include" -Wall -Werror -shared -fPIC tests/interrupt.c -o "$out/interrupt.so" -ldl
wrap() {
    readelf -h "$2" | grep -q AArch64
    # The tests supply a minimal environment. Pass guest-only variables via QEMU.
    {
        printf '#!/bin/bash\nset -eu\n'
        printf 'shim=%q\n' "$out/interrupt.so"
        printf 'opts=()\nif [[ -n ${CENTER_TEST_STOP:-} ]]; then opts=(-E "LD_PRELOAD=$shim"); fi\n'
        printf 'exec %q -L %q "${opts[@]}" %q "$@"\n' "$ARM_QEMU" "$ARM_LIBC" "$2"
    } > "$out/$1"
    chmod +x "$out/$1"
}
wrap blood "$out/center-blood"
wrap rust "$PWD/target/aarch64-unknown-linux-gnu/release/center"
for bin in "$out/blood" "$out/rust"; do
    CENTER_TEST_BIN="$bin" timeout 120 cargo test --locked --offline --release --test cli
    echo "Pilot $bin"
    timeout 120 python3 -B comparison/pilot.py --binary "$bin" --smoke
done
for suite in intake proof insights workflows; do
    echo "ARM64 $suite"
    CENTER_EMULATED_SHIM=1 timeout 260 python3 -B "tests/$suite.py" "$out/blood" "$out/rust"
done
echo 'Emulated ARM64 correctness checks passed. No native qualification or timing.'
