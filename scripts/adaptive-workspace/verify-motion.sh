#!/usr/bin/env bash
# Exercise the built editor with an empty profile and the previous published
# build on the same loopback origin layout. No live editor or user storage.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
src=scripts/adaptive-workspace
temp="$(mktemp -d)"
server=""
other=""
finish_check() {
  if [[ -n "$other" ]]; then kill "$other" 2>/dev/null || true; fi
  if [[ -n "$server" ]]; then kill "$server" 2>/dev/null || true; fi
  if [[ -n "$temp" && -d "$temp" ]]; then node -e "require('node:fs').rmSync(process.argv[1],{force:true,recursive:true})" "$temp"; fi
}
trap finish_check EXIT
export HANDOFF_CHROMIUM="${HANDOFF_CHROMIUM:-$(command -v google-chrome || command -v chromium)}"
"$HANDOFF_CHROMIUM" --version
if [[ -z "${RT_PLAYWRIGHT_PATH:-}" ]]; then
  npm install --prefix "$temp" --no-save --no-audit --no-fund --ignore-scripts --no-package-lock playwright-core@1.56.1
  export RT_PLAYWRIGHT_PATH="$temp/node_modules/playwright-core"
fi
web="$temp/web"
mkdir -p "$web/new/illustro" "$web/old/illustro"
ln -s "$PWD/apps/editor/dist" "$web/new/illustro/adaptive-workspace"
if [[ -n "${ADAPTIVE_COMPARE_SITE:-}" ]]; then
  git fetch --no-tags --depth=1 origin "$ADAPTIVE_COMPARE_SITE"
  git archive "$ADAPTIVE_COMPARE_SITE" adaptive-workspace | tar -x -C "$web/old/illustro"
  python3 -m http.server 8183 --bind 127.0.0.1 --directory "$web/old" >"$temp/old.log" 2>&1 &
  other=$!
fi
python3 -m http.server 8184 --bind 127.0.0.1 --directory "$web/new" >"$temp/server.log" 2>&1 &
server=$!
now=http://127.0.0.1:8184/illustro/adaptive-workspace/
before=http://127.0.0.1:8183/illustro/adaptive-workspace/
curl --retry-connrefused --retry 4 --retry-delay 1 --fail --silent "$now"release.json
node "$src/transform-frames.mjs" "$now"
node "$src/first-wet.mjs" "$now"
measure_history() {
  echo "motion-history $1"
  HISTORY_TIMINGS=1 REPEAT_FILL=1 node "$src/edit-latency.mjs" "$1" 3000 20
}
measure_motion() {
  echo "motion-run $1 $2"
  INPUT_HZ=120 node "$src/realtime-motion.mjs" "$1" "$2" 3000 20 180
}
if [[ -n "${ADAPTIVE_COMPARE_SITE:-}" ]]; then
  curl --fail --silent "$before"release.json
  measure_history "$before"
  measure_history "$now"
  for mode in affine mesh-grid rotate; do
    measure_motion "$before" "$mode"
    CHECK_TRANSFORM=1 measure_motion "$now" "$mode"
  done
  NO_SNAP=1 measure_motion "$before" rotate
  NO_SNAP=1 CHECK_TRANSFORM=1 measure_motion "$now" rotate
else
  CHECK_TRANSFORM=1 measure_motion "$now" mesh-grid
fi

# Pixel readback is deliberately outside the timing passes.
CHECK_PIXELS=1 REPEAT_FILL=1 node "$src/edit-latency.mjs" "$now" 3000 20
if [[ -n "${ADAPTIVE_COMPARE_SITE:-}" ]]; then
  PAINT_STACK=1 INPUT_HZ=120 node "$src/realtime-motion.mjs" "$before" affine 3000 20 120
fi
CHECK_TRANSFORM=1 PAINT_STACK=1 INPUT_HZ=120 node "$src/realtime-motion.mjs" "$now" affine 3000 20 120

CHECK_TRANSFORM=1 INPUT_HZ=120 node "$src/realtime-motion.mjs" "$now" projective 3000 20 120
