#!/usr/bin/env bash
# Run in a disposable clean checkout only. All substitutions are build-only.
set -euo pipefail
git diff --quiet HEAD -- apps packages
export VITE_COMMIT_SHA=$(git rev-parse HEAD)
npm ci --no-audit --no-fund --ignore-scripts
node scripts/r2-ui-overhaul/prepare-preview.mjs --action-workspace-editor --integration-stage8
npm run brush:build >/dev/null
npm --workspace @illustro/editor exec -- tsc --noEmit
npm --workspace @illustro/editor exec -- vite build --base=/illustro/integration-stage8/
cd apps/editor/dist
grep -q 'illustro-preview-cache:illustro-integration-stage8:' sw.js
printf '{"sourceCommit":"%s","storageNamespace":"illustro-integration-stage8"}\n' "$VITE_COMMIT_SHA" > release.json

# Optional paired measurement on the same runner, before replacing the site.
if [[ "${GITHUB_ACTIONS:-}" == true ]] && git log -1 --format=%s | grep -Fq '[compare-gradient]'; then
  cd ../../..
  python -m pip install -q playwright psutil pillow
  python -m playwright install chromium --with-deps > /dev/null
  git fetch --depth=1 --filter=blob:none origin gh-pages
  root=$(mktemp -d)
  mkdir "$root/illustro"
  git archive FETCH_HEAD integration-stage8 | tar -x -C "$root/illustro"
  python -m http.server 8091 --bind 127.0.0.1 --directory "$root" >"$root/server.log" 2>&1 &
  pid=$!
  trap 'kill "$pid"' EXIT
  for variant in prior candidate; do
    if [[ $variant == candidate ]]; then
      rsync -a --delete apps/editor/dist/ "$root/illustro/integration-stage8/"
    fi
    cat "$root/illustro/integration-stage8/release.json"
    MODE=gradient DENSE=1 DISPLAY_HASH=1 python scripts/action-workspace-stage8-engine/browser.py http://127.0.0.1:8091/illustro/integration-stage8/ 4000 | tee "$root/$variant.log"
  done
  # Reject new history failures even if the prior build already has one.
  failures() { awk '/^gradient history mismatch/{print $4}' "$1" | sort -u; }
  test -z "$(comm -13 <(failures "$root/prior.log") <(failures "$root/candidate.log"))"
  MODE=fill ROUNDTRIP=1 python scripts/action-workspace-stage8-engine/browser.py http://127.0.0.1:8091/illustro/integration-stage8/ 768
fi
