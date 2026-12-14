#!/usr/bin/env bash
set -euo pipefail
# Build in an isolated copy so substitutions never reach the main application.
export VITE_COMMIT_SHA=$(git rev-parse HEAD)
root=$PWD
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
git archive HEAD | tar xf - -C "$stage"
cd "$stage"
npm ci --no-audit --no-fund --ignore-scripts
node scripts/r2-ui-overhaul/prepare-preview.mjs --action-workspace-editor --stage7
npm run brush:build
npm --workspace @illustro/editor exec -- tsc --noEmit
npm --workspace @illustro/editor exec -- vite build --base=/illustro/action-workspace-stage7/
cd apps/editor/dist
grep -q 'illustro-preview-cache:illustro-action-workspace-stage7:' sw.js
printf '{"sourceCommit":"%s","storageNamespace":"illustro-action-workspace-stage7"}\n' "$VITE_COMMIT_SHA" > release.json
out="$root/dist/illustro/action-workspace-stage7"
mkdir -p "$out"
cp -R . "$out/"
