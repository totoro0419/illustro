#!/usr/bin/env bash
# Run in a disposable clean checkout only. All substitutions are build-only.
set -euo pipefail
git diff --quiet HEAD -- apps packages
export VITE_COMMIT_SHA=$(git rev-parse HEAD)
npm ci --no-audit --no-fund --ignore-scripts
node scripts/r2-ui-overhaul/prepare-preview.mjs --action-workspace-editor --unified-engine
npm run brush:build >/dev/null
npm --workspace @illustro/editor exec -- tsc --noEmit
npm --workspace @illustro/editor exec -- vite build --base=/illustro/unified-engine/
cd apps/editor/dist
grep -q 'illustro-preview-cache:illustro-unified-engine:' sw.js
printf '{"sourceCommit":"%s","storageNamespace":"illustro-unified-engine"}\n' "$VITE_COMMIT_SHA" > release.json
