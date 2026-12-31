#!/usr/bin/env bash
# Linux only. Existing comparison uses one low-priority worker per CPU.
# Stress rounds double the workers and run them at ordinary priority.
# All affinity and scheduling changes are confined to this process tree.
set -euo pipefail
cd "$(dirname "$0")/.."
cpus=${CENTER_CPUS:-1,3,5,7}
[[ $cpus =~ ^[0-9]+(,[0-9]+){3}$ ]] || exit 2
IFS=, read -r -a cores <<< "$cpus"
if [[ $(printf '%s\n' "${cores[@]}" | sort -nu | wc -l) != 4 ]]; then
  echo "Choose four distinct logical CPUs" >&2
  exit 2
fi
case ${CENTER_STRESS_ROUND:-0} in
  0) copies=1; priority=5 ;;
  1|2) copies=2; priority=0 ;;
  *) echo 'Expected round 0, 1 or 2' >&2; exit 2 ;;
esac
if [[ ${CENTER_BASELINE:-} == v02 || ${CENTER_BASELINE:-} == v021 || ${CENTER_BASELINE:-} == v022 || ${CENTER_BASELINE:-} == v03 || ${CENTER_BASELINE:-} == v031 || ${CENTER_BASELINE:-} == v032 || ${CENTER_BASELINE:-} == v033 || ${CENTER_BASELINE:-} == v034 ]]; then
  case ${CENTER_WORKERS:-8} in
    8) copies=2 ;;
    12) copies=3 ;;
    *) exit 2 ;;
  esac
fi
workers=()
cleanup() {
  for pid in "${workers[@]}"; do kill "$pid" 2>/dev/null || true; done
  wait || true
}
trap cleanup EXIT
trap 'exit 130' HUP
trap 'exit 130' INT TERM
for ((i=0; i<copies; i++)); do
  for core in "${cores[@]}"; do
    # Use a direct child so workers also exit when a terminal or session kills the launcher.
    taskset -c "$core" nice -n "$priority" python3 -B -c '
import os, signal, sys
signal.alarm(575)
launcher = int(sys.argv[1])
while os.getppid() == launcher:
    for _ in range(50000):
        pass
' "$$" &
    workers+=("$!")
  done
done
timeout --kill-after=5s 565 taskset -c "$cpus" node dashboard/navigation.browser.mjs "$@"
for pid in "${workers[@]}"; do kill -0 "$pid"; done
