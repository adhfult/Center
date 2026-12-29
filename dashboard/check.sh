#!/usr/bin/env bash
# Local Linux release check. Both native toolchains and a local Chrome are required.
set -euo pipefail
cd "$(dirname "$0")/.."
timeout 540 bash comparison/check.sh
timeout 90 npm run build --prefix dashboard
timeout 120 python3 -B dashboard/verify_kit.py
timeout 150 python3 -B -m unittest discover -s dashboard -p "test_*.py" -v
timeout 90 python3 -B comparison/human_trial.py --smoke --order A
timeout 90 python3 -B comparison/human_trial.py --smoke --order B --backend rust
for engine in blood rust; do
  for mode in demo new; do
    timeout 420 npm test --prefix dashboard -- "$engine" "$mode"
  done
done
timeout 90 node dashboard/advisor.browser.test.mjs
timeout 240 node dashboard/assurance.browser.mjs
timeout 120 node dashboard/checkpoint.browser.mjs
timeout 300 node dashboard/accessibility.browser.mjs
