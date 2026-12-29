#!/usr/bin/env bash
# Start with one paired round. Keep that pair for the four-round qualification.
set -euo pipefail
cd "$(dirname "$0")/.."
out=target/v022
mkdir -p "$out"
case ${1:-check} in
  baseline) python3 -B comparison/baseline.py ;;
  check)
    timeout 180 npm run build --prefix dashboard
    timeout 90 node dashboard/insight.test.mjs
    timeout 410 python3 -B -m unittest discover -s dashboard -p 'test_*.py'
    for suite in assurance.browser v02.browser accessibility.browser; do
      timeout 480 node "dashboard/$suite.mjs"
    done
    ;;
  changed)
    set -C
    for engine in blood rust; do
      timeout 550 python3 -uB dashboard/changed.py "$engine" --incremental >"$out/changed-$engine.log"
    done
    ;;
  navigation)
    set -C
    export CENTER_BASELINE=v021 CENTER_WORKERS=8 CENTER_QUALIFY=1 CENTER_STRESS_ROUND=1
    cut -d' ' -f1 /proc/loadavg >"$out/nav-start"
    for engine in blood rust; do
      bash dashboard/navigation-load.sh "$engine" >"$out/nav-$engine.log"
      echo "$engine complete"
    done
    python3 -B dashboard/navigation_report.py "$out/nav-"{blood,rust}.log >"$out/navigation.json"
    python3 -c 'import json,sys; r=json.load(open(sys.argv[1])); print("Paired round passed:",r["passed"]); sys.exit(int(not r["passed"]))' "$out/navigation.json"
    ;;
  repeat)
    set -C
    export CENTER_BASELINE=v021 CENTER_WORKERS=8 CENTER_QUALIFY=1
    logs=("$out"/nav-{blood,rust}.log)
    python3 -B dashboard/navigation_report.py "${logs[@]}" >/dev/null
    for pair in 2 3 4; do
      if [[ $pair == 3 && ${2:-} == --reverse-only ]]; then exit 0; fi
      export CENTER_STRESS_ROUND=$((2-pair%2))
      engines="rust blood"
      if [[ $CENTER_STRESS_ROUND == 1 ]]; then engines="blood rust"; fi
      for engine in $engines; do
        bash dashboard/navigation-load.sh "$engine" >"$out/nav-$pair-$engine.log"
        echo "Round $pair $engine complete"
      done
      logs+=("$out/nav-$pair-blood.log" "$out/nav-$pair-rust.log")
      python3 -B dashboard/navigation_report.py "$out/nav-$pair-"{blood,rust}.log >"$out/nav-$pair.json"
    done
    python3 -B dashboard/navigation_report.py --qualify "${logs[@]}" >"$out/qualification.json"
    python3 -c 'import json,sys; sys.exit(0 if json.load(open(sys.argv[1]))["passed"] else "At least one round missed the target.")' "$out/qualification.json"
    ;;
  review)
    set -C
    for engine in blood rust; do
      for first in 0 3; do
        timeout 355 python3 -B dashboard/review_holdout.py "$engine" --alias "${2:?local alias required}" \
          --port "${3:?loopback port required}" --send-synthetic --first "$first" --end "$((first+3))" \
          >"$out/fresh-$engine-$first.jsonl"
      done
    done
    ;;
  report) python3 -B comparison/v022_report.py ;;
  kits) bash comparison/v02.sh kits ;;
  *) echo 'Choose baseline, check, changed, navigation, repeat, review ALIAS PORT, report or kits.' >&2; exit 2 ;;
esac
