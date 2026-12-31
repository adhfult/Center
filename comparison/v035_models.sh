#!/usr/bin/env bash
# Paired local review. Both use the same CPU, four-way order and single-thread settings.
set -euo pipefail
set -C
cd "$(dirname "$0")/.."
out=target/v035
flags=()
if [[ ${CENTER_RETEST:-0} == 1 ]]; then out=target/v035b; flags=(--retest); fi
if [[ ${CENTER_RETEST:-0} == 2 ]]; then out=target/v035c; flags=(--final); fi
mkdir -p "$out"
if [[ $out == target/v035c && ${1:-} != --batch && ${3:-} != --blind ]]; then exit 2; fi
if [[ ${1:-} == --batch ]]; then
  engine=$2 version=$3 first=$4
  [[ $engine == blood || $engine == rust ]]
  [[ $version == v034 || $version == v035 || $version == known || ( $version == older && $out == target/v035b ) ]]
  [[ $first =~ ^[0369]$ ]]
  log=$out/$version-$engine-$first
  [[ ! -e $log.jsonl && ! -e $log.server ]]
  hashes=$(sha256sum "$LLAMA_SERVER" "$REVIEW_GGUF" | cut -d' ' -f1)
  expected=$(python3 -B -c 'import json; x=json.load(open("comparison/results/v034.json"))["inference_sha256"];print(x["server"]);print(x["gguf"])')
  [[ $hashes == "$expected" ]] || { echo 'Model or server mismatch' >&2; exit 1; }
  if [[ ! -e "$out/inference.sha256" ]]; then echo "$hashes" > "$out/inference.sha256"; fi
  [[ $hashes == "$(cat "$out/inference.sha256")" ]]
  timeout --kill-after=5s 415 "$LLAMA_SERVER" --model "$REVIEW_GGUF" --host 127.0.0.1 --port 18585 \
    --alias center-review --reasoning off -t 1 -tb 1 -c 4096 -ngl 0 -np 1 >"$log.server" 2>&1 &
  pid=$!
  cleanup() {
    kill "$pid" 2>/dev/null || true
    wait "$pid" || true
  }
  trap cleanup EXIT
  for i in {1..50}; do
    sleep 1
    kill -0 "$pid"
    if grep -q 'listening on' "$log.server"; then break; fi
  done
  grep -q 'listening on' "$log.server"
  timeout --kill-after=5s 355 python3 -B comparison/v035.py "${flags[@]}" collect "$engine" "$version" "$first" \
    --send-synthetic >"$log.jsonl"
  [[ $(wc -l <"$log.jsonl") == 3 ]]
  echo "$log completed"
  exit 0
fi
[[ $# -ge 3 && ( $3 == --known || $3 == --blind || ( $3 == --older && $out == target/v035b ) ) ]] || {
  echo "Usage: bash comparison/v035_models.sh /path/to/llama-server /path/to/model.gguf --known|--blind [0 3 6 9]" >&2
  exit 2
}
LLAMA_SERVER=$(realpath "$1")
REVIEW_GGUF=$(realpath "$2")
export LLAMA_SERVER REVIEW_GGUF
[[ -x $LLAMA_SERVER && -f $REVIEW_GGUF && -r target/baseline-v034/advisor.py ]]
mode=$3
shift 3
if (( $# == 0 )); then set -- 0 3 6 9; fi
for first in "$@"; do
  [[ $first =~ ^[0369]$ ]]
  engines=(blood rust)
  if [[ $first == 3 || $first == 9 ]]; then engines=(rust blood); fi
  for engine in "${engines[@]}"; do
    versions=(v034 v035)
    if [[ $engine == "${engines[1]}" ]]; then versions=(v035 v034); fi
    if [[ $mode == --known ]]; then versions=(known); fi
    if [[ $mode == --older ]]; then versions=(older); fi
    for version in "${versions[@]}"; do
      timeout --kill-after=5s 430 taskset -c 0,2,4,6 bash comparison/v035_models.sh --batch "$engine" "$version" "$first"
    done
  done
done
