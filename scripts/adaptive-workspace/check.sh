#!/usr/bin/env bash
# From repo root, after npm ci. No source substitutions in the working copy.
set -euo pipefail
node scripts/adaptive-workspace/structure.mjs
npm run brush:build >/dev/null
node --test packages/brush-rt/test/{handoff-limits,history-navigation,immediate-history-visibility,pending-history,presentation-tiles,document-presentation}.test.mjs
(
  cd apps/editor
  ../../node_modules/.bin/tsc --noEmit --noUnusedLocals
  ../../node_modules/.bin/vitest run --maxWorkers=2 \
    src/{catalogCompatibility,diagnostics,documentSetup,brushDefaults,workBrushSettings,strokeCommit,strokeHandoff,brushSurfaceHistory,partialHistoryRestore,historyNavigation,historyController,layerSelection,strokeGuide}.test.ts \
    src/{deferredInk,brushSurfaceLifecycle,artwork/canvasRuler,color/canvasSampler,ui/canvasShortcuts,ui/layerThumbnailList,layers/listState,selection/jobs,selection/editor,transform/sources}.test.ts \
    src/color/model.test.ts src/brushCatalog.test.ts src/wet/{preview,previewTiles}.test.ts \
    src/persistence/{protectionBatch,canvasViews,workGallery,projectionSchedule,navigationBarrier,layerStackRoundTrip,projectionDurability,legacyStrokeIntegrity,format}.test.ts \
    src/transform/{sessionValidity,selectedMove,previewReplacement}.test.ts src/fill/{liveExactPreview,boundaries}.test.ts src/ui/{accessReasons,feedback}.test.ts
)
