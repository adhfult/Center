#!/usr/bin/env bash
# Explicit local benchmark only. Nothing is downloaded. The model and server
# must already be available. No real task data goes through this script.
set -euo pipefail
set -C
cd "$(dirname "$0")/.."
out=target/v031
mkdir -p "$out"

if [[ ${1:-} == --batch ]]; then
  # A separate process group bounds both the server and the three requests.
  engine=$2 first=$3 build=$4
  [[ $engine == blood || $engine == rust ]]
  [[ $first == 0 || $first == 3 ]]
  [[ $build == current || $build == reference || $build == regression ]]
  port=18584
  log=$out/$engine-$first
  script=comparison/v031_reference.py
  extra=()
  if [[ $build == regression ]]; then
    log=$out/regression-$engine-$first
    if [[ $engine == rust ]]; then port=18585; fi
    script=dashboard/review_holdout.py
  elif [[ $build == reference ]]; then
    port=18585
    log=$out/v03-$engine-$first
    script=comparison/v031_reference.py
  else
    extra=(--initial)
  fi
  [[ ! -e $log.jsonl ]]
  timeout 420 "$LLAMA_SERVER" --model "$REVIEW_GGUF" --host 127.0.0.1 --port "$port" \
    --alias center-review --reasoning off -t 2 -tb 2 -c 4096 -ngl 0 -np 1 >"$log.server" 2>&1 &
  pid=$!
  cleanup() {
    kill "$pid" 2>/dev/null || true
    wait "$pid" || true
  }
  trap cleanup EXIT
  for i in {1..60}; do
    sleep 1
    kill -0 "$pid"
    if grep -q 'listening on' "$log.server"; then break; fi
  done
  grep -q 'listening on' "$log.server"
  timeout 355 python3 -B "$script" "$engine" "${extra[@]}" --alias center-review --port "$port" \
    --first "$first" --end "$((first+3))" --send-synthetic >"$log.jsonl"
  echo "$log completed"
  exit 0
fi

if [[ $# == 3 && $3 == --regression ]]; then
  export LLAMA_SERVER=$(realpath "$1") REVIEW_GGUF=$(realpath "$2")
  sha256sum "$LLAMA_SERVER" "$REVIEW_GGUF" | cut -d' ' -f1 | cmp - "$out/inference.sha256"
  for first in 0 3; do
    a=0,2 b=4,6
    if [[ $first == 3 ]]; then a=4,6 b=0,2; fi
    timeout 430 taskset -c "$a" bash comparison/v031_models.sh --batch blood "$first" regression &
    one=$!
    timeout 430 taskset -c "$b" bash comparison/v031_models.sh --batch rust "$first" regression &
    two=$!
    status=0
    wait "$one" || status=1
    wait "$two" || status=1
    if [[ $status == 1 ]]; then exit 1; fi
  done
  exit 0
fi
[[ $# == 2 ]] || { echo "Usage: bash comparison/v031_models.sh /path/to/llama-server /path/to/model.gguf" >&2; exit 2; }
LLAMA_SERVER=$(realpath "$1")
REVIEW_GGUF=$(realpath "$2")
export LLAMA_SERVER REVIEW_GGUF
[[ -x $LLAMA_SERVER && -f $REVIEW_GGUF && -r target/baseline-v03/advisor.py ]]
sha256sum "$LLAMA_SERVER" "$REVIEW_GGUF" | cut -d' ' -f1 > "$out/inference.sha256"
for engine in blood rust; do
  for first in 0 3; do
    old=0,2 new=4,6
    if [[ $first == 3 ]]; then old=4,6 new=0,2; fi
    timeout 430 taskset -c "$new" bash comparison/v031_models.sh --batch "$engine" "$first" current &
    a=$!
    timeout 430 taskset -c "$old" bash comparison/v031_models.sh --batch "$engine" "$first" reference &
    b=$!
    status=0
    wait "$a" || status=1
    wait "$b" || status=1
    if [[ $status == 1 ]]; then exit 1; fi
  done
done
