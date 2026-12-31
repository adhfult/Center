#!/usr/bin/env bash
# Run in order. Each engine has its own time limit and refuses overwriting data.
set -euo pipefail
set -C
cd "$(dirname "$0")/.."
out=target/v034
if [[ ${1:-} == --repeat ]]; then out=$out/repeat; shift; fi
mkdir -p "$out"
export CENTER_BASELINE=v033 CENTER_WORKERS=8 CENTER_QUALIFY=1
for round in "$@"; do
  [[ $round =~ ^[1-4]$ ]] || { echo "Supply round numbers from 1 to 4" >&2; exit 2; }
  export CENTER_STRESS_ROUND=$((2-round%2))
  order=(blood rust)
  if [[ $CENTER_STRESS_ROUND == 2 ]]; then order=(rust blood); fi
  for engine in "${order[@]}"; do
    log="$out/nav-$round-$engine.log"
    bash dashboard/navigation-load.sh "$engine" > "$log.running"
    # A completed log also requires that all eight competing workers survived.
    [[ ! -e $log ]]
    mv "$log.running" "$log"
    echo "Completed round $round $engine"
  done
  python3 -B dashboard/navigation_report.py "$out/nav-$round-"{blood,rust}.log > "$out/round-$round.json"
done
if [[ $round == 4 ]]; then
  python3 -B dashboard/navigation_report.py --qualify "$out"/nav-{1,2,3,4}-{blood,rust}.log > "$out/navigation.json"
  python3 -c 'import json,sys; sys.exit(0 if json.load(open(sys.argv[1]))["passed"] else "Navigation exceeded the gate")' "$out/navigation.json"
fi
