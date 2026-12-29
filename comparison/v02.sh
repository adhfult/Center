#!/usr/bin/env bash
# All comparisons are local, with a separate ceiling per invocation.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p target
case ${1:-check} in
  check)
    bash dashboard/check.sh
    timeout 90 node dashboard/insight.test.mjs
    timeout 570 node dashboard/v02.browser.mjs
    for engine in blood rust; do
      timeout 580 python3 -B dashboard/workplace.py "$engine" >"target/v02-work-$engine.json"
    done
    python3 -B - <<'PY'
import json
from pathlib import Path
a,b=[json.loads(Path(f"target/v02-work-{engine}.json").read_text()) for engine in ("blood","rust")]
if a.pop("results")!=b.pop("results") or a["tasks"]!=200 or a["denied"]!=400:
    raise SystemExit("Unexpected workflow result")
print(a,b)
PY
    ;;
  scale)
    timeout 580 python3 -uB dashboard/scale.py
    timeout 580 python3 -uB dashboard/scale.py --large
    for engine in blood rust; do
      timeout 580 python3 -uB dashboard/scale.py --large --recovery --writer "$engine"
    done
    CENTER_SOAK_CYCLES=100 timeout 580 node dashboard/v02.browser.mjs
    ;;
  compare)
    # Requires the archived app.js and app.css named in docs/v02.md.
    for pair in a b; do
      for order in 1 2; do
        engines="blood rust"
        if [ "$order" = 2 ]; then engines="rust blood"; fi
        for engine in $engines; do
          dest="target/v02-$pair-$order-$engine.log"
          CENTER_QUALIFY=1 CENTER_STRESS_ROUND="$order" bash dashboard/navigation-load.sh "$engine" >"$dest"
          echo "$dest complete"
        done
      done
    done
    python3 -B dashboard/navigation_report.py --qualify target/v02-{a,b}-{1,2}-{blood,rust}.log >target/v02-perf.json
    python3 -c 'import json,sys; sys.exit(0 if json.load(open("target/v02-perf.json"))["passed"] else "Performance target missed. See target/v02-perf.json.")'
    ;;
  dependencies)
    cargo metadata --locked --offline --format-version 1 --no-deps >/dev/null
    timeout 30 npm ls --prefix dashboard --all --offline >/dev/null
    timeout 60 gitleaks git . --redact --no-banner
    # Registry traffic is an explicit choice. No task or workspace data is sent.
    if [[ ${2:-} == --registry ]]; then
      timeout 60 npm audit --prefix dashboard --audit-level=moderate
    else
      echo 'Dependency tree checked offline. Use --registry for npm advisories.'
    fi
    ;;
  kits)
    timeout 100 python3 -B dashboard/verify_kit.py
    for arch in x86_64 arm64; do python3 -B dashboard/kit.py "$arch"; done
    python3 -B comparison/verify_assets.py
    ;;
  *) echo 'Choose check, scale, compare, dependencies [--registry] or kits.' >&2; exit 2;;
esac
