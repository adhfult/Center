#!/usr/bin/env bash
# A focused, repeatable gate against already-built binaries and UI. No retries.
set -euo pipefail
cd "$(dirname "$0")/.."
echo 'Local release rehearsal, external spend $0. Each pass is bounded to 580 seconds.'
case "${1:-1}" in
    --once)
        python3 -B comparison/full.py
        (cd dashboard && python3 -B -m unittest test_release test_support test_evaluation test_advisor.AdvisorTest.test_mixed_prohibitions)
        CENTER_ESC_TESTS=10 node dashboard/assurance.browser.mjs
        ;;
    [1-9]|10)
        files=(target/release/center target/release/center-blood dashboard/public/app.{js,css} dashboard/*.py dashboard/assurance.browser.mjs comparison/full.py)
        original=$(sha256sum "${files[@]}")
        printf '%s\n' "$original" | sha256sum
        for ((n=1; n<=${1:-1}; n++)); do
            timeout 580 bash comparison/release.sh --once
            if [[ $(sha256sum "${files[@]}") != "$original" ]]; then
                echo 'Release inputs changed during rehearsal. Start a new series.' >&2
                exit 1
            fi
            echo "Clean release rehearsal $n"
        done
        ;;
    *) echo 'Usage: bash comparison/release.sh [1..10]' >&2; exit 1;;
esac
