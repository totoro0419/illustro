#!/usr/bin/env bash
# Run from a clean checkout. All preview substitutions stay in a temporary copy.
set -euo pipefail
commit=$(git rev-parse HEAD)
out="$PWD/dist/action-workspace-editor"
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
git archive "$commit" | tar -x -C "$stage"
cd "$stage"
npm ci --ignore-scripts --no-audit --no-fund
node scripts/r2-ui-overhaul/prepare-preview.mjs --action-workspace-editor
npm run brush:build
export VITE_COMMIT_SHA="$commit"
npm --workspace @illustro/editor exec -- vite build --base=/illustro/action-workspace-editor/
cd apps/editor/dist
grep -q 'illustro-preview-cache:illustro-action-workspace-editor:' sw.js
printf '{"sourceCommit":"%s","storageNamespace":"illustro-action-workspace-editor"}\n' "$commit" >release.json
mkdir -p "$(dirname "$out")"
rm -rf "$out"
cp -R . "$out"
