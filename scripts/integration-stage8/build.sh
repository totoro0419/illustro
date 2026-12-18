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
