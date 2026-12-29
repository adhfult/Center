#!/usr/bin/env bash
# Run in a fresh source tree on a real Linux ARM64 host. No network or deploy.
set -euo pipefail
cd "$(dirname "$0")/.."
case "$(uname -sm)" in
    "Linux aarch64"|"Linux arm64") ;;
    *) echo "Native Linux ARM64 required. No performance report created." >&2; exit 1 ;;
esac
export CARGO_NET_OFFLINE=true CARGO_BUILD_JOBS=2 BLOOD_JOBS=2
unset CENTER_DIR CENTER_TEST_BIN CENTER_EMULATED_SHIM
mkdir -p target
dir=$(mktemp -d target/device.XXXXXXXX)
echo "Reports in $dir"
blood --version | tee "$dir/compiler.txt"
grep -q '0\.0\.26' "$dir/compiler.txt"
rustc -V >> "$dir/compiler.txt"
"${BLOOD_CC:-clang}" --version >> "$dir/compiler.txt"
timeout 595 bash comparison/check.sh --bench --results "$dir/workflows.json" > "$dir/check.log" 2>&1 || {
    tail -25 "$dir/check.log" >&2
    exit 1
}
timeout 595 python3 -B comparison/writes.py > "$dir/writes.txt"
timeout 595 python3 -B comparison/groups.py > "$dir/groups.txt"
timeout 595 python3 -B comparison/qualify.py --device arm64 > "$dir/scale.tmp"
mv "$dir/scale.tmp" "$dir/scale.json"
python3 - "$dir/scale.json" <<'PY'
import json,sys
data=json.load(open(sys.argv[1]))
if set(data["results"]) != {"rust","blood"} or data["device"]!="arm64":
    sys.exit("Incomplete native run")
for name, row in data["results"].items():
    print(name, row["triggers"])
    if any(row["triggers"].values()):
        sys.exit("Threshold exceeded. Inspect results before recommending this device.")
PY
