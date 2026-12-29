#!/usr/bin/env bash
# Fixed, synthetic scenario. No tool named in a request is invoked.
set -euo pipefail
cd "$(dirname "$0")/.."
case "${1:-blood}" in
    rust)
        cargo build --release --locked --bin center
        bin=target/release/center
        ;;
    blood)
        bin=target/release/center-blood
        if [[ ! -x "$bin" ]]; then bash blood/build.sh; fi
        ;;
    *) echo "usage: bash examples/demo.sh [rust|blood]" >&2; exit 1 ;;
esac
run=$(mktemp -d "${TMPDIR:-/tmp}/center-demo.XXXXXXXX")
export CENTER_DIR="$run/state"
echo "Demo directory $run"
printf '%s\n' 'I want one place to review a draft.' > "$run/interview.txt"
step() {
    local expected=$1 result=0
    shift
    "$bin" "$@" || result=$?
    if [[ $result -ne $expected ]]; then
        echo "Expected $expected, got $result" >&2
        exit 1
    fi
}
step 0 new examples/task.json examples/skill.json
step 0 request brief briefing local notes read interview.txt
step 0 evidence brief source interview.txt "Synthetic fixture, line 1"
quote="I want one place to review a draft."
step 0 evidence brief quote interview.txt "$quote"
step 2 request brief briefing coding draft write brief.md 75
step 0 approve brief 4 "One draft only, at most 75 cents"
step 3 request brief briefing coding draft write extra.md 26
step 3 request brief briefing local draft publish public-feed
printf '%s\n' 'Review the draft in one place.' > "$run/brief.md"
step 0 settle brief 4 42
step 0 evidence brief file brief.md "Created a six-word draft in the demo directory"
step 0 evidence brief decision scope "Keep distribution manual"
grep -Fxq -- "$quote" "$run/interview.txt"
step 0 evidence brief test_pass "quote matches notes" "Exact line match in interview.txt"
words=$(wc -w < "$run/brief.md")
[[ $words -lt 50 ]]
step 0 evidence brief test_pass "draft under 50 words" "wc counted $words words"
step 0 outcome brief shipped 250 30 3 "Synthetic handoff accepted locally"
step 0 handoff brief "$run/packet"
step 0 list
