#!/usr/bin/env bash
# From repo root, after npm ci. No source substitutions in the working copy.
set -euo pipefail
node scripts/adaptive-workspace/structure.mjs
npm run brush:build >/dev/null
(cd packages/core && ../../node_modules/.bin/vitest run --maxWorkers=2 src/{partialRaster,solidPatch,persistence,recoveryMemory,deformationSnapshot,layerDeformationDuplicate}.test.ts)
node --test packages/brush-rt/test/{freehand-v2,freehand-v3,work-switch-read,tile-history,opaque-uploads,partial-raster-restore,surface-style-patches,handoff-limits,history-navigation,immediate-history-visibility,pending-history,presentation-tiles,document-presentation,viewport-scene,atomic-document-groups,shared-swatches,m10-transparent-handoff}.test.mjs
(
  cd apps/editor
  ../../node_modules/.bin/tsc --noEmit --noUnusedLocals
  ../../node_modules/.bin/vitest run --maxWorkers=2 \
    src/cpuDrawingHost.test.ts src/canvasView.test.ts src/layers/returnTarget.test.ts src/{catalogCompatibility,diagnostics,documentSetup,brushDefaults,workBrushSettings,strokeCommit,strokeHandoff,brushSurfaceHistory,partialHistoryRestore,workThumbnail,historyNavigation,historyController,layerSelection,strokeGuide}.test.ts \
    src/{deferredInk,brushSurfaceLifecycle,artwork/canvasRuler,color/canvasSampler,ui/canvasShortcuts,ui/layerThumbnailList,layers/listState,selection/jobs,selection/tileCapture,selection/tileStroke,selection/quality,selection/brushPool,selection/editor,transform/sources}.test.ts \
    src/color/layerInks.test.ts src/selection/gesture.test.ts src/fill/localUnderpaint.test.ts src/wet/{live,diffusion,stream,paint}.test.ts src/artwork/{gradientDistance,pixelMask}.test.ts src/layers/rowOrder.test.ts src/layers/blend.test.ts src/export/{compositeRegion,basicExport}.test.ts src/effects/{rasterFilters,rasterTuning}.test.ts \
    src/color/{model,harmonyProof}.test.ts src/brushCatalog.test.ts src/wet/{preview,previewTiles}.test.ts \
    src/persistence/{recoveryJournal,recoveryStatus,resumeReader,recoveryRecords,storageQueue,transformTile,resolvedChanges,saveBoundary,protectionBatch,canvasViews,workGallery,previewRepairs,rebuildPreview,projectionSchedule,navigationBarrier,layerStackRoundTrip,projectionDurability,legacyStrokeIntegrity,format}.test.ts \
    src/transform/{handlePress,handleReplay,blockWarp,layoutRaster,mask,resample,formalTiles,history,motionMesh,motionCoverage,motionWindow,motionRegion,motionField,nativeSource,workerSession,shift,previewStage}.test.ts \
    src/export/exchange.test.ts src/transform/{quickGeometry,directTouch,sessionValidity,selectedMove,previewReplacement}.test.ts src/fill/{openBoundary,liveExactPreview,boundaries,ink,rasterInput,extension,lineIndex,pixels,liveWorker}.test.ts src/ui/{galleryImages,accessReasons,accentContrast,feedback,workEdits,workTransition}.test.ts src/brushUsage.test.ts
)
