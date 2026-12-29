#!/usr/bin/env bash
# Local Linux release check. Both native toolchains and a local Chrome are required.
set -euo pipefail
cd "$(dirname "$0")/.."
timeout 540 bash comparison/check.sh
timeout 90 npm run build --prefix dashboard
timeout 150 python3 -B -m unittest discover -s dashboard -p "test_*.py" -v
timeout 540 npm test --prefix dashboard
