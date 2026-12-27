#!/usr/bin/env bash
# From repo root, after npm ci. No source substitutions in the working copy.
set -euo pipefail
node scripts/adaptive-workspace/structure.mjs
npm run brush:build >/dev/null
(cd packages/core && ../../node_modules/.bin/vitest run --maxWorkers=2 src/{partialRaster,solidPatch,persistence}.test.ts)
node --test packages/brush-rt/test/{freehand-v2,work-switch-read,tile-history,shared-swatches,handoff-limits,history-navigation,immediate-history-visibility,pending-history,presentation-tiles,document-presentation,viewport-scene,atomic-document-groups,m10-transparent-handoff}.test.mjs
(
  cd apps/editor
  ../../node_modules/.bin/tsc --noEmit --noUnusedLocals
  ../../node_modules/.bin/vitest run --maxWorkers=2 \
    src/cpuDrawingHost.test.ts src/canvasView.test.ts src/layers/returnTarget.test.ts src/{catalogCompatibility,diagnostics,documentSetup,brushDefaults,workBrushSettings,strokeCommit,strokeHandoff,brushSurfaceHistory,partialHistoryRestore,historyNavigation,historyController,layerSelection,strokeGuide}.test.ts \
    src/{deferredInk,brushSurfaceLifecycle,artwork/canvasRuler,color/canvasSampler,ui/canvasShortcuts,ui/layerThumbnailList,layers/listState,selection/jobs,selection/editor,selection/tileCapture,selection/tileStroke,transform/sources}.test.ts \
    src/color/layerInks.test.ts src/selection/gesture.test.ts src/fill/localUnderpaint.test.ts src/wet/{live,diffusion}.test.ts src/layers/blend.test.ts src/export/compositeRegion.test.ts \
    src/color/{model,harmonyProof}.test.ts src/brushCatalog.test.ts src/wet/{preview,previewTiles}.test.ts \
    src/persistence/{protectionBatch,canvasViews,workGallery,projectionSchedule,navigationBarrier,layerStackRoundTrip,projectionDurability,legacyStrokeIntegrity,format}.test.ts \
    src/export/exchange.test.ts src/transform/{motionMesh,motionWindow,formalTiles,history,previewStage,quickGeometry,directTouch,sessionValidity,selectedMove,previewReplacement}.test.ts src/fill/{liveExactPreview,boundaries,ink,rasterInput,extension,lineIndex,pixels}.test.ts src/ui/{accessReasons,feedback}.test.ts
)
