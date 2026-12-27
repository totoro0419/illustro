#!/usr/bin/env bash
# Run in a disposable clean checkout only. All substitutions are build-only.
set -euo pipefail
git diff --quiet HEAD -- apps packages
export VITE_COMMIT_SHA=$(git rev-parse HEAD)
npm ci --no-audit --no-fund --ignore-scripts
node scripts/r2-ui-overhaul/prepare-preview.mjs --action-workspace-editor --adaptive-workspace
bash scripts/adaptive-workspace/check.sh
npm --workspace @illustro/editor exec -- vite build --base=/illustro/adaptive-workspace/
cd apps/editor/dist
grep -q 'illustro-preview-cache:illustro-adaptive-workspace:' sw.js
printf '{"sourceCommit":"%s","storageNamespace":"illustro-adaptive-workspace"}\n' "$VITE_COMMIT_SHA" > release.json

# Run on the isolated release runner before publishing any changed assets.
if [[ "${GITHUB_ACTIONS:-}" == true ]]; then
  cd ../../..
  ADAPTIVE_COMPARE_SITE=e1212b6ea8d77416c3e53937f5efbf0e8d3e485b bash scripts/adaptive-workspace/verify-motion.sh
fi
