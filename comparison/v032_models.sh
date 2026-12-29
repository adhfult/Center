#!/usr/bin/env bash
# Deliberately serialize the two engines and two versions. Use a fresh
# single-slot listener for each three-case batch. No network downloads.
set -euo pipefail
set -C
cd "$(dirname "$0")/.."
out=target/v032
mkdir -p "$out"
if [[ ${1:-} == --batch || ${1:-} == --replay ]]; then
  engine=$2 version=$3 first=$4
  [[ $engine == blood || $engine == rust ]]
  [[ $version == v031 || $version == v032 || $version == followup ]]
  [[ $first =~ ^[0369]$ ]]
  threads=4
  if [[ $version == followup ]]; then threads=1; fi
  log=$out/$version-$engine-$first
  if [[ $1 == --replay ]]; then
    log=$out/pressure-$engine
    threads=2
    if [[ $version == followup ]]; then
      log=$out/single-$engine
      threads=1
    fi
  fi
  [[ ! -e $log.jsonl ]]
  timeout --kill-after=5s 420 "$LLAMA_SERVER" --model "$REVIEW_GGUF" --host 127.0.0.1 --port 18584 \
    --alias center-review --reasoning off -t "$threads" -tb "$threads" -c 4096 -ngl 0 -np 1 >"$log.server" 2>&1 &
  pid=$!
  workers=()
  cleanup() {
    kill "$pid" "${workers[@]}" 2>/dev/null || true
    wait || true
  }
  trap cleanup EXIT
  for i in {1..60}; do
    sleep 1
    kill -0 "$pid"
    if grep -q 'listening on' "$log.server"; then break; fi
  done
  grep -q 'listening on' "$log.server"
  if [[ $1 == --replay ]]; then
    # Only the three 0.3.1 timeout positions. Keep them out of blind scoring.
    for cpu in 0 2 4 6 0 2 4 6; do
      taskset -c "$cpu" python3 -B -c '
import os, signal, sys
signal.alarm(340)
while os.getppid() == int(sys.argv[1]):
    for _ in range(50000):
        pass
' "$$" &
      workers+=("$!")
    done
    end=6
    if [[ $engine == rust ]]; then end=5; fi
    timeout --kill-after=5s 300 python3 -B comparison/v032_review.py "$engine" "$version" 0 \
      --port 18584 --send-synthetic --pressure >"$log.jsonl"
    [[ $(wc -l < "$log.jsonl") == $((end-4)) ]]
    for job in "${workers[@]}"; do kill -0 "$job"; done
    echo "$log completed"
    exit 0
  fi
  timeout --kill-after=5s 355 python3 -B comparison/v032_review.py "$engine" "$version" "$first" \
    --port 18584 --send-synthetic >"$log.jsonl"
  [[ $(wc -l < "$log.jsonl") == 3 ]]
  echo "$log completed"
  exit 0
fi
[[ $# -ge 2 ]] || { echo "Usage: bash comparison/v032_models.sh /path/to/llama-server /path/to/model.gguf [batch starts]" >&2; exit 2; }
LLAMA_SERVER=$(realpath "$1")
REVIEW_GGUF=$(realpath "$2")
export LLAMA_SERVER REVIEW_GGUF
shift 2
[[ -x $LLAMA_SERVER && -f $REVIEW_GGUF && -r target/baseline-v031-release/advisor.py ]]
if [[ -e "$out/inference.sha256" ]]; then
  sha256sum "$LLAMA_SERVER" "$REVIEW_GGUF" | cut -d' ' -f1 | cmp - "$out/inference.sha256"
else
  sha256sum "$LLAMA_SERVER" "$REVIEW_GGUF" | cut -d' ' -f1 > "$out/inference.sha256"
fi
if [[ ${1:-} == --followup ]]; then
  for engine in blood rust; do
    timeout --kill-after=5s 430 taskset -c 0,2,4,6 bash comparison/v032_models.sh --replay "$engine" followup 0
  done
  for first in 0 3 6 9; do
    for engine in blood rust; do
      timeout --kill-after=5s 430 taskset -c 0,2,4,6 bash comparison/v032_models.sh --batch "$engine" followup "$first"
    done
  done
  exit 0
fi
if [[ ${1:-} == --pressure ]]; then
  for engine in blood rust; do
    timeout --kill-after=5s 430 taskset -c 0,2,4,6 bash comparison/v032_models.sh --replay "$engine" v032 0
  done
  exit 0
fi
if [[ $# == 0 ]]; then set -- 0 3 6 9; fi
for first in "$@"; do
  [[ $first =~ ^[0369]$ ]]
  engines=(blood rust)
  if [[ $first == 3 || $first == 9 ]]; then engines=(rust blood); fi
  for engine in "${engines[@]}"; do
    versions=(v031 v032)
    if [[ $engine == "${engines[1]}" ]]; then versions=(v032 v031); fi
    for version in "${versions[@]}"; do
      timeout --kill-after=5s 430 taskset -c 0,2,4,6 bash comparison/v032_models.sh --batch "$engine" "$version" "$first"
    done
  done
done
