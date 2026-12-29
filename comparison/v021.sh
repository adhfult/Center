#!/usr/bin/env bash
# Each timed invocation is bounded independently. Keep unrelated jobs off the test CPUs.
set -euo pipefail
cd "$(dirname "$0")/.."
out=target/v021
mkdir -p "$out"
case ${1:-check} in
  baseline) python3 -B comparison/baseline.py ;;
  check)
    bash comparison/v02.sh check
    timeout 270 node dashboard/forecast_trial.mjs >"$out/forecast.json"
    ;;
  changed)
    for engine in blood rust; do
      timeout 550 python3 -uB dashboard/changed.py "$engine" >"$out/changed-$engine.log"
    done
    ;;
  compare)
    export CENTER_BASELINE=v02 CENTER_QUALIFY=1 CENTER_WORKERS=${2:-8}
    [[ $CENTER_WORKERS == 8 || $CENTER_WORKERS == 12 ]] || exit 2
    dest="$out/nav-$CENTER_WORKERS"
    if [[ "${3:-}" == quiet ]]; then
      [[ $CENTER_WORKERS == 8 ]] || exit 2
      dest="$dest-quiet"
      python3 -B - <<'LOAD_CHECK'
import os, time
until = time.monotonic()+100
while os.getloadavg()[0] > 12.46:
    if time.monotonic() >= until:
        raise SystemExit("Quiet starting window unavailable")
    time.sleep(3)
LOAD_CHECK
    fi
    mkdir "$dest"
    cut -d' ' -f1 /proc/loadavg >"$dest/start-load"
    logs=()
    for run in 1 2 3 4; do
      export CENTER_STRESS_ROUND=$((2-run%2))
      engines="blood rust"
      if [[ $CENTER_STRESS_ROUND == 2 ]]; then engines="rust blood"; fi
      for engine in $engines; do
        path="$dest/$run-$engine.log"
        bash dashboard/navigation-load.sh "$engine" >"$path"
        logs+=("$path")
        echo "Completed $path"
      done
      python3 -B dashboard/navigation_report.py "$dest/$run-"{blood,rust}.log >"$dest/$run.json"
      python3 -B - "$dest/$run.json" <<'PY'
import json,sys
r=json.load(open(sys.argv[1]))
print("Passed",r["passed"],"driver / frame p95",[(x["driver"][1],x["frame"][1]) for x in r["results"] if x["version"]=="current"])
PY
    done
    python3 -B dashboard/navigation_report.py --qualify "${logs[@]}" >"$dest/qualification.json"
    python3 -c 'import json,sys; sys.exit(0 if json.load(open(sys.argv[1]))["passed"] else "At least one round missed the target.")' "$dest/qualification.json"
    ;;
  kits) bash comparison/v02.sh kits ;;
  *) echo 'Choose baseline, check, changed, compare [8|12] [quiet] or kits.' >&2; exit 2;;
esac
