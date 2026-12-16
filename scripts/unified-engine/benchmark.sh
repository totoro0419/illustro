#!/usr/bin/env bash
# Run only in a disposable checkout with stage8 checked out under old/.
set -euo pipefail
mkdir -p evidence
for tree in old .; do
  (
    cd "$tree"
    git diff --quiet HEAD -- apps packages
    git rev-parse HEAD
    npm ci --ignore-scripts --no-audit --no-fund
    mode=--stage8-engine
    if [[ "$tree" == . ]]; then mode=--unified-engine; fi
    node scripts/r2-ui-overhaul/prepare-preview.mjs --action-workspace-editor "$mode"
    npm run brush:build >/dev/null
    npm --workspace @illustro/editor exec -- vite build --base=/ >/dev/null
  )
done
"$CHROMIUM" --version
export CHROMIUM PROFILE=1 DENSE=1 UNIFIED_PROBE=1 MODE=fill PREP=1500
# One browser at a time. Equal setup time for line indexing before gestures.
python -m http.server 8123 --bind 127.0.0.1 --directory old/apps/editor/dist >/dev/null 2>&1 &
old_pid=$!
python -m http.server 8124 --bind 127.0.0.1 --directory apps/editor/dist >/dev/null 2>&1 &
new_pid=$!
trap 'kill "$old_pid" "$new_pid" || true' EXIT
for trial in 1 2 3; do
  order=(stage8 unified)
  if [[ "$trial" == 2 ]]; then order=(unified stage8); fi
  for build in "${order[@]}";do
    port=8123
    if [[ "$build" == unified ]];then port=8124;fi
    echo "$build $trial"
    log="evidence/$build-$trial.log"
    python -u scripts/action-workspace-stage8-engine/browser.py "http://127.0.0.1:$port/?backend=webgl2" 4000 > "$log" || { tail -c 1200 "$log"; exit 1; }
    PYTHONPATH=scripts/unified-engine python - "$log" <<'PY'
import json,sys
from results import browser
data=browser(sys.argv[1])
assert all(len(data[op+" installedUp"])==1 for op in ("tap","cross","loop"))
print("STAMP_COUNT",sum(sum(data.get(op+" preparedStamp",[])) for op in ("tap","cross","loop")))
print("SERIAL",sys.argv[1],json.dumps(data,separators=(',',':')))
PY
  done
done
