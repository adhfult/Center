#!/usr/bin/env bash
# Linux only. Four logical CPUs, one low-priority competitor on each.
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
workers=()
cleanup() {
  for pid in "${workers[@]}"; do kill "$pid" 2>/dev/null || true; done
  wait || true
}
trap cleanup EXIT
trap 'exit 130' INT TERM
for core in "${cores[@]}"; do
  taskset -c "$core" nice -n 5 timeout 575 python3 -B -c 'while True: pass' &
  workers+=("$!")
done
timeout 565 taskset -c "$cpus" node dashboard/navigation.browser.mjs "$@"
for pid in "${workers[@]}"; do kill -0 "$pid"; done
