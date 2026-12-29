#!/usr/bin/env bash
# Start with one paired round. Keep that pair for the four-round qualification.
set -euo pipefail
cd "$(dirname "$0")/.."
out=target/v031
mkdir -p "$out"
case ${1:-check} in
  baseline) python3 -B comparison/baseline.py ;;
  check)
    bash dashboard/check.sh
    timeout 90 node dashboard/insight.test.mjs
    timeout 90 node dashboard/cost.test.mjs
    timeout 480 node dashboard/v02.browser.mjs
    timeout 260 node dashboard/forecast_trial.mjs >"$out/forecast.json"
    bash comparison/v031.sh workplace
    ;;
  workplace)
    for engine in blood rust; do
      timeout 575 python3 -B dashboard/workplace.py "$engine" >"$out/work-$engine.json"
    done
    python3 -B - <<'CHECK'
import json
from pathlib import Path
a, b = [json.loads(Path(f"target/v031/work-{e}.json").read_bytes()) for e in ("blood", "rust")]
if (a["results"] != b["results"] or len(a["results"]) != 200
        or any(r["tasks"] != 200 or r["denied"] != 400 for r in (a,b))):
    raise SystemExit("Unexpected workflow result")
print("Both engines match on 200 tasks and 400 denied actions.")
CHECK
    ;;
  recovery)
    for engine in blood rust; do
      timeout 575 python3 -B dashboard/scale.py --large --recovery --writer "$engine"
    done
    ;;
  changed|heavy|control)
    set -C
    for engine in blood rust; do
      timeout 550 python3 -uB dashboard/changed.py "$engine" --v03 >"$out/$1-$engine.log"
    done
    ;;
  navigation)
    set -C
    export CENTER_BASELINE=v03 CENTER_WORKERS=8 CENTER_QUALIFY=1 CENTER_STRESS_ROUND=1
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
    export CENTER_BASELINE=v03 CENTER_WORKERS=8 CENTER_QUALIFY=1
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
  review|reference|regression)
    set -C
    collector=comparison/v031_reference.py
    extra=(--initial)
    prefix=''
    if [[ $1 == reference ]]; then
      extra=()
      prefix=v03-
    elif [[ $1 == regression ]]; then
      collector=dashboard/review_holdout.py
      extra=()
      prefix=regression-
    fi
    for engine in blood rust; do
      for first in 0 3; do
        timeout 355 python3 -B "$collector" "$engine" "${extra[@]}" --alias "${2:?local alias required}" \
          --port "${3:?loopback port required}" --send-synthetic --first "$first" --end "$((first+3))" \
          >"$out/$prefix$engine-$first.jsonl"
      done
    done
    ;;
  probe)
    set -C
    for engine in blood rust; do
      timeout 160 python3 -B dashboard/review_holdout.py "$engine" --alias "${2:?local alias required}" \
        --port "${3:?loopback port required}" --carton-probe --send-synthetic >"$out/bounded-$engine.jsonl"
    done
    ;;
  report) python3 -B comparison/v031_report.py ;;
  kits) bash comparison/v02.sh kits ;;
  *) echo 'Choose baseline, check, workplace, recovery, changed, heavy, control, navigation, repeat, reference ALIAS PORT, review ALIAS PORT, regression ALIAS PORT, probe ALIAS PORT, report or kits.' >&2; exit 2 ;;
esac
