import {primeDrawing} from './primeDrawing';
import {progressiveTransformPreviewSize} from './transform/previewQuality';
import {centers,snapshotInk,transformInk,linePixels} from './fill/trajectory';
import type {FillInk} from '@illustro/core';
import {isBoundary} from './fill/brushBoundary';
import {boundaries,retainBoundary} from './fill/boundaries';
import {rememberInk} from './fill/ink';
import {removePaper} from './fill/imageInk';
import {fillTiles} from './fill/tileHistory';
import {splitSource,joinSource} from './fill/sourceBlocks';
import {gradientRender} from './artwork/gradientRender';
import {pasteOver} from './selection/pasteOver';
import {transformTargetIsCurrent} from './transform/sessionValidity';
import {translateUi,uiLocale} from './ui/language';
import {previewLegacyMacro} from './ui/legacyMacroPreview';
import {decodeSavedPosition,describePosition,IMAGE_POSITION_SECTION} from './export/imagePosition';
import {artworkComparison} from './ui/artworkComparison';
import {installToolConfirmation,toolConfirmation} from './ui/toolConfirmation';
import {readPointerButtons} from './pointerPanBinding';
import {cropRestorePlan,mergeRetainedCrop} from './cropRetention';
import {installStrokeComparison,type StrokeComparison} from './ui/strokeComparison';
import {nativeBrushSensors} from './brushInput';
import {deleteExportProfile,readSavedExportProfile,saveExportProfile,readRasterPresets,removeRasterPreset,writeRasterPreset} from './export/rasterPresets';
import {installDeviceCapabilities} from './ui/deviceCapabilities';
import {recordInputInterruption} from './persistence/inputInterruption';
import {ICC_IMPORT_ACTION,ICC_LIMIT,ICC_ORIGINAL_SECTION,ICC_ASSIGNED_SECTION,ICC_ORIGINAL_TYPE,validIccBytes} from './export/iccMetadata';
import {installAdjustmentPanel} from './effects/adjustmentPanel';
import {convertExchangeColors,exchangeProfileComparison,exchangeFormat,importExchange} from './export/exchange';
import {createExchangeDocument} from './export/exchangeDocument';
import {installWetTools,wetModes} from './wet/panel';
import {createWetPatch,wetPatchTiles} from './wet/edit';
import {LivePaint} from './wet/live';

import {shouldShowPixelGrid} from './pixelGridVisibility';
import {accessibilityFeedback,installAccessibility} from './ui/accessibility';
import {applyPixelCell,pixelStroke} from './pixelStroke';
import {installTimeline} from './recording/timeline';
import {installWorkTime} from './recording/workTime';
import {installRasterEffects} from './effects/rasterPanel';
import {readEffectSteps,rasterEffects,type RasterEffect} from './effects/rasterSettings';
import {installPassiveTouchProbe} from './passiveTouchProbe';
import {installInputFreezeTrace} from './inputFreezeTrace';
import {HistoryNavigation,type HistoryDirection} from './historyNavigation';
import {getWork,namedSnapshot,type WorkEntry,listWorks as listLocalWorks,updateWorkCatalog as updateLocalCatalog} from './persistence/workLibrary';
import './style.css';
import './ui/shell.css';
import './ui/aurora.css';
import './ui/home.css';
import {installHomeShell,type HomeShell} from './ui/homeShell';
import {appChoose,appConfirm,appPrompt,showEditorDialog} from './ui/appDialogs';
import './color/color.css';
import './color/harmony.css';
import {ForegroundColor,rgb,hex,fromHex,rgbToHsv,hsvToRgb,DOCUMENT_PALETTE_SECTION,DOCUMENT_PALETTE_TYPE} from './color/model';
import {installColorPanel} from './color/panel';
import {installEyedropperSettings,sampleSourceLabel} from './color/eyedropperSettings';
import {getAsset,addAsset} from './assets/library';
import {installAssetPanel} from './assets/assetPanel';
import {readBrushMaterial,withBrushMaterial,type BrushMaterialKind} from './assets/brushMaterial';
import {installReferenceBoard,referenceUnavailableSection,type ReferenceBoardService} from './assets/referenceBoard';
import {copyReferenceBoard} from './assets/referenceBoardStore';
import {exportFonts,importFonts} from './artwork/fontAttachments';
import {installTextPanel} from './artwork/textPanel';
import {textFontAssetIds} from './artwork/textStyles';
import {installVectorPanel} from './artwork/vectorPanel';
import {installArtworkPresets} from './artwork/presets';
import {installRulerPanel} from './artwork/ruler';
import {installSymmetryPanel} from './artwork/symmetryPanel';
import {DEFAULT_SYMMETRY,normalizeSymmetry,SYMMETRY_SECTION,SYMMETRY_TYPE,type SymmetrySettings} from './strokeSymmetry';
import {installShapeGradientPanel} from './artwork/shapeGradient';
import {extractGradientMapCrop,installGradientMapPanel} from './artwork/gradientMap';
import {installStrokeCorrection} from './artwork/strokeCorrection';
import {layerMaskCoverage} from '@illustro/brush-rt';
import {runArtwork} from './artwork/run';
import {snapArtworkPathToGuide} from './artwork/guidedPath';
import {validatedBooleanSourceVisibility} from './artwork/booleanSourceVisibility';
import {saveArtworkSnapshot} from './artwork/saveSnapshot';
import {linkedBooleanUpdates} from './artwork/linkedBooleans';
import type {EditablePath,EditableArtwork} from '@illustro/core';
import {selectionAsLayerMask} from './artwork/selectionMask';
import {selectionCanCreateMask,explicitSaveStatus,maskApplyAllowed} from './artwork/c03UiGuards';
import type {ArtworkActions} from './artwork/tools';
import {fillLayerName,installFillPanel} from './fill/panel';
import {readFillReference} from './fill/reference';
import {installTransformPanel} from './transform/panel';
import {transformPreviewReplacementOpacity} from './transform/previewReplacement';
import {installLayoutPanel} from './transform/layoutPanel';
import {groupTransformPlan,composeGroupAffine,editableGroupTransform} from './transform/groupTransform';
import {layerEditingStates,layerEditingTargets} from './transform/layerEditingStates';
import {installImageLinkPanel} from './transform/imageLinkPanel';
import {chooseLinkedImage,decodeLinkedImage,placedImage,readLinkedFile,rememberImageHandle,forgetImageHandle,nextLinkedImageFileKey} from './assets/linkedImages';
import type {SnapMark} from './transform/layout';
import {runTransform} from './transform/run';
import {replayBrushPasses} from './selection/brush';
import {digestLayerMask,readSelectionMask,transformLinkedMask} from './transform/mask';
import {moveSelection} from './transform/affineDetails';
import {affineRun} from '@illustro/core';
import {cornerMode,initialTransform,meshMode,type Transform} from './transform/geometry';
import {alphaBounds} from './transform/quadrilateral';
import {boundsOfSelection,fullSelection,invertSelection,type CombineMode} from './selection/mask';
import type {LayerDeformation} from '@illustro/core';
import {ArtworkClipboard} from './selection/clipboard';
import {installClipboardPanel,type ClipboardUI} from './selection/clipboardPanel';
import {installSelectionWorkbench,type SelectionWorkbench} from './selection/panel';
import {installImageDropRouting} from './selection/dropImport';
import './ui/c06.css';
import './ui/c05.css';
import {shellMarkup} from './ui/shell';
import {icon} from './ui/icons';
import {sliderSize,syncBrushSize} from './ui/brushSizeControl';
import {LayerThumbnailList} from './ui/layerThumbnailList';
import {bindLayerReorder} from './ui/layerReorder';
import {installShellUi} from './ui/shellBehavior';
import {wetPresets} from './wet/presets';
import {installBrushCatalogView} from './ui/brushCatalogView';
import {installEditSessions,hasDraftPreview,cancelDraftPreview} from './ui/editSession';
import {installWorkspaceControls} from './ui/workspaceControls';
import {installCommandPalette} from './ui/commandPalette';
import {installSimpleMacros,type SimpleMacroService} from './ui/simpleMacros';
import {moveRecordedBrush} from './ui/macroArtwork';
import {installWorkspaceProfiles} from './ui/workspaceProfiles';
import {installFloatingPanels} from './ui/floatingPanels';
import {DEFAULT_FINGER_DRAWING,installInputDeviceProfiles,readPointerRoles} from './ui/inputDeviceProfiles';
import {readPressureRange} from './ui/inputDiagnostics';
import {installEditorHelp} from './ui/help';
import {installGestureShortcuts} from './ui/gestureShortcuts';
import {installToolbarSettings} from './ui/toolbarSettings';
import {installShortcutSettings} from './ui/shortcutSettings';
import {installFocusMode} from './ui/focusMode';
import './ui/c04.css';
import './ui/workspaceProfiles.css';
import './ui/floatingPanels.css';
import {EditorController,type EditorHistoryChange} from './controller';
import {BrushSurface} from './brushSurface';
import {layerBlendNames,openLayerBlendDialog} from './ui/layerBlendDialog';
import {createHistoryComparison,historyThumbnail,historyComparisonPreview} from './ui/artworkHistoryView';
import {layerListSignature} from './ui/layerListSignature';
import {drawMaskPreview,paintPixelMask,type MaskStrokePoint} from './layerMaskEditing';
import {restoreHistoryPixels} from './historyBrush';
import {penEraserInput} from './stylusButtons';
import {parseSavedCanvasView,seamlessBounds,type Point} from './canvasView';
import {DEFAULT_GUIDE_SETTINGS,normalizeGuideSettings,type GuideSettings} from './strokeGuide';
import {BrushPresetLibrary} from './brushPresets';
import {readWorkBrushSettings,saveWorkBrushSettings,readLocalWorkBrushState,saveLocalWorkBrushState,encodeWorkBrushState,decodeWorkBrushState,WORK_BRUSH_SECTION,WORK_BRUSH_TYPE,type WorkBrushState} from './workBrushSettings';
import {standardBrushes} from './brushStarterPresets';
import {installBrushDynamicsEditor} from './brushDynamicsEditor';
import {filterBrushCatalog,type BrushCatalogGroup} from './brushCatalog';
import {preloadSample} from './ui/brushGallery';
import {BrushUsage} from './brushUsage';
import {installBrushAdvancedEditor} from './brushAdvancedEditor';
import {sameEditableBrush} from './brushEditorModel';
import './ui/brushEditor.css';
import {referenceBrushes,cursorState,compilePreset,layerMaskTile,TILE,type FoundationPreset,type StrokeRecord} from '@illustro/brush-rt';
import {changeCanvasBounds,cropCanvas,shiftedForAnchor,resizeImagePixels,resizeImageRegion,type ImageResample} from './canvasGeometry';
import {captureExport,captureExportLayers,compositeLayer,encodePng,exportImage,exportFileName,renderFrozenArtwork,renderFrozenArtworkTiledPreview,type FrozenExport,type ImageFormat,type ImageExportOptions,type ImageExportResult} from './export/basicExport';
import {ExternalFileConflict,PersistenceCoordinator,type Candidate,type PersistenceState} from './persistence/coordinator';
import {createPortableDocument,openPortableDocument,type PortableOpenResult} from './persistence/portable';
import {convertLegacyStrokeFile,isLegacyStrokeFile,legacySourcePreview} from './persistence/openLegacy';
import {fingerprintRenderedPixels,sameRenderedPixels,type VisualFingerprint} from './persistence/visualIntegrity';
import {storeCreationTemplate,resolveDocumentDimensions,type TemplateContent} from './documentSetup';
import {CoreDocument,validateLayerMask,LAYER_BLEND_MODES,LAYER_COLOR_TAGS,type LayerBlendMode,parseLayerColorTag,validateEditableArtwork,moveEditableArtwork,transformLayerMask,type LayerColorTag,type LayerComp,type LayerGroup,type RevisionId,type SemanticOperation,type LayerMask,type LayerImageLink,type LayerId} from '@illustro/core';

const perfMode=new URLSearchParams(location.search).has('perf')||location.pathname.includes('/qa/perf-canvas/')||location.pathname.includes('/qa/perf-stroke-handoff/')||location.pathname.includes('/qa/perf-undo/')||location.pathname.includes('/qa/perf-mobile4000/')||location.pathname.includes('/qa/perf-thin-stroke4000/');
const qaPath=location.pathname.replace(/\/+$/,'');
const m09Mode=new URLSearchParams(location.search).has('m09')||qaPath.endsWith('/qa/m09')||qaPath.endsWith('/qa/m09/index.html');
const m08Mode=m09Mode||new URLSearchParams(location.search).has('m08')||qaPath.endsWith('/qa/m08')||qaPath.endsWith('/qa/m08/index.html');
const qaMode=new URLSearchParams(location.search).get('qa')==='1'||qaPath.endsWith('/qa/m05')||qaPath.endsWith('/qa/m05/index.html')||qaPath.endsWith('/qa/m06')||qaPath.endsWith('/qa/m06/index.html')||qaPath.endsWith('/qa/m07')||qaPath.endsWith('/qa/m07/index.html')||m08Mode;
const qaStartedAt=new Date().toISOString();
// Focused startup timings, accessible in ?perf=1 without a busy-loop profiler.
// They distinguish the real editing-ready state from merely displaying white.
function measureCanvasStage(stage:string,started:number){
 if(perfMode)performance.measure('illustro-canvas:'+stage,{start:started,end:performance.now()});
}
const app=document.querySelector<HTMLDivElement>('#app')!;
app.innerHTML=shellMarkup(qaMode,qaMode?(m09Mode?qaM09Markup():m08Mode?qaM08Markup():qaMarkup()):'');
let studioRefresh:(()=>void)|undefined;
const contextBar=document.createElement('div');
contextBar.id='c04ContextBar';contextBar.setAttribute('role','group');contextBar.setAttribute('aria-label','今の操作対象');
for(const [id,label] of [['c04ContextTool','ブラシ'],['c04ContextLayer','描画先'],['c04ContextReference','採色元'],['c04ContextSelection','選択なし']] as const){
  const button=document.createElement('button');button.id=id;button.type='button';button.textContent=label;button.disabled=true;contextBar.append(button);
}
const contextPending=document.createElement('output');contextPending.id='c04ContextPending';contextPending.setAttribute('role','status');
contextBar.append(contextPending);
const contextStrip=document.querySelector('.canvas-view-strip');
const phoneContext=matchMedia('(max-width: 570px)');
function placeContextBar(){
  const mobile=!qaMode&&phoneContext.matches;
  contextBar.classList.toggle('phone-tool-context',mobile);
  (mobile?app:contextStrip)?.append(contextBar);
}
const refreshPhoneConfirmation=installToolConfirmation(contextBar,app,()=>{
  if(!phoneContext.matches||app.inert)return null;
  const geometry=document.getElementById('geometryDialog');
  if(geometry instanceof HTMLDialogElement&&geometry.open)return geometry;
  const content=byId('documentBoxBody');
  const panel=content.dataset.activeToolPanel;
  const selected=panel?content.querySelector('details[open][data-tool-panel="'+panel+'"]'):null;
  if(selected)return selected;
  const candidates=[...app.querySelectorAll('details[open]')].filter(item=>
    item.getClientRects().length&&item.querySelector('[data-tool-confirm]')&&
    !item.querySelector('details[open] [data-tool-confirm]'));
  const focused=document.activeElement;
  return candidates.find(item=>focused&&item.contains(focused))??candidates.at(-1)??null;
});
function updatePhoneKeyboardInset(){
  const viewport=window.visualViewport;
  const inset=phoneContext.matches&&viewport&&viewport.scale===1?
    Math.max(0,document.documentElement.clientHeight-viewport.height-Math.max(0,viewport.offsetTop)):0;
  document.documentElement.style.setProperty('--phone-keyboard-inset',Math.round(inset)+'px');
}
window.visualViewport?.addEventListener('resize',updatePhoneKeyboardInset);
window.visualViewport?.addEventListener('scroll',updatePhoneKeyboardInset);
phoneContext.addEventListener('change',()=>{placeContextBar();refreshPhoneConfirmation();updatePhoneKeyboardInset();});
placeContextBar();
// Read-only TouchEvent/PointerEvent logger in opt-in QA builds. No gesture changes.
installPassiveTouchProbe();
// Opt-in physical-device trace; registers capture before editor input handlers.
const inputFreezeTrace=installInputFreezeTrace();
// In M08 the GPU canvas is the entire interaction viewport, not a fixed paper rectangle.
if(m08Mode)document.body.classList.add('m08-canvas-viewport');
if(m08Mode||!qaMode)document.body.classList.add('canvas-viewport');

const byId=<T extends HTMLElement>(id:string)=>document.getElementById(id) as T;
let controller=EditorController.restored(new CoreDocument({width:512,height:384,name:'新しい作品',dpi:72}));
const foreground=new ForegroundColor();
const brushPresets=new BrushPresetLibrary();
let areaContext:(()=>boolean)|undefined;
const brushUsage=new BrushUsage();
let paintedBrushes:string[]=[];
function previousPaint(){
 return paintedBrushes.find(id=>id!==(currentWet()||surface?.brushId)&&(surface?.brushes.some(b=>b.id===id)||wetPresets.some(b=>b.id===id)));
}
function showPrevious(){
 const button=document.getElementById('previousBrush');if(!button)return;
 const id=previousPaint();button.hidden=!id;
 const preset=surface?.brushes.find(b=>b.id===id)??wetPresets.find(b=>b.id===id);
 if(!id||!preset||button.dataset.id===id)return;
 button.dataset.id=id;button.ariaLabel=button.title='前のブラシ '+preset.name;
 const canvas=document.createElement('canvas');canvas.width=116;canvas.height=36;canvas.ariaHidden='true';
 const row=[...document.querySelectorAll<HTMLElement>('[data-brush-id]')].find(el=>el.dataset.brushId===id);
 preloadSample(canvas,id,()=>{},()=>{
   const src=row?.querySelector('canvas');
   if(src)canvas.getContext('2d')?.drawImage(src,0,0,116,36);else canvas.hidden=true;
 });
 button.replaceChildren(canvas);const text=document.createElement('span');text.textContent=preset.name;button.append(text);
}
function painted(id:string){
 if(paintedBrushes[0]===id)return;
 paintedBrushes=[id,...paintedBrushes.filter(x=>x!==id)].slice(0,2);
 requestAnimationFrame(showPrevious);
}
let builtInBrushes:FoundationPreset[]=[];
let sharedBrushCatalog:{source:readonly FoundationPreset[];version:number;items:readonly FoundationPreset[]}|undefined;
const workBrushDrafts=new Map<string,Map<string,FoundationPreset>>();
let brushDrafts=new Map<string,FoundationPreset>();
const latestWorkBrushStates=new Map<string,WorkBrushState>();
let embeddedWorkBrush:FoundationPreset|null=null;
let brushStateTimer:number|undefined;
const pendingBrushStateWrites=new Set<string>();
function flushBrushStateWrites(){
 if(brushStateTimer!==undefined)window.clearTimeout(brushStateTimer);brushStateTimer=undefined;
 for(const id of pendingBrushStateWrites){const state=latestWorkBrushStates.get(id);if(state)saveLocalWorkBrushState(brushPresets.storage,id,state);}
 pendingBrushStateWrites.clear();
}
window.addEventListener('pagehide',flushBrushStateWrites);
let temporaryEraserReturn:string|null=null;
let temporaryEraserRestoreRequested=false;
let advancedBrushEditor:ReturnType<typeof installBrushAdvancedEditor>|null=null;
let dynamicsEditor:ReturnType<typeof installBrushDynamicsEditor>|null=null;
let eyedropperOriginal=foreground.current;
let historyNavigation:HistoryNavigation|undefined;
type HistoryAdmission={change:EditorHistoryChange;selected:LayerId;previewError?:Error};
const admittedHistoryChanges:HistoryAdmission[]=[];
const historyInputs:Array<{at:number;eventAt:number;button:string;direction:string;phase:string;pointerType:string;disabled:boolean;reason?:string}>=[];
function traceHistoryInput(button:HTMLButtonElement,direction:HistoryDirection,phase:string,event:Event,reason?:string){if(!perfMode)return;historyInputs.push({at:performance.now(),eventAt:event.timeStamp,button:button.id,direction,phase,pointerType:(event as PointerEvent).pointerType??'keyboard',disabled:button.disabled,...(reason?{reason}:{})});if(historyInputs.length>1200)historyInputs.shift();}

let pressureRange=readPressureRange();
let strokeComparisonListener:StrokeComparison|null=null;
const inputPreferences={finger:DEFAULT_FINGER_DRAWING,palmGuard:true,penBarrelErase:false,rotationSnap:true,brushCursorEnabled:false,eraserSizeLink:false,paintBehind:false};
try{
  const saved=JSON.parse(localStorage.getItem('illustro.input-preferences.v1')??'null');
  for(const key of Object.keys(inputPreferences) as (keyof typeof inputPreferences)[])
    if(typeof saved?.[key]==='boolean')inputPreferences[key]=saved[key];
}catch{/* Defaults remain available if preferences cannot be read. */}
let devicePressureSensitivity=0.5;
try{const raw=localStorage.getItem('illustro.device-pressure-midpoint.v1');if(raw!==null){const saved=Number(raw);if(Number.isFinite(saved)&&saved>=0&&saved<=1)devicePressureSensitivity=saved;}}catch{}
let commonStabilization=0.25;
try{const raw=localStorage.getItem('illustro.common-stabilization.v1');if(raw!==null){const saved=Number(raw);if(Number.isFinite(saved)&&saved>=0&&saved<=1)commonStabilization=saved;}}catch{}
let guidePreferences:GuideSettings=DEFAULT_GUIDE_SETTINGS;
try{
 const saved=JSON.parse(localStorage.getItem('illustro.guide-settings.v1')??'null') as Partial<GuideSettings>|null;
 if(saved&&typeof saved==='object')guidePreferences=normalizeGuideSettings(saved);
}catch{/* Drawing remains usable when preferences are unavailable. */}
let symmetrySettings:SymmetrySettings=DEFAULT_SYMMETRY;
let rulerPanel:ReturnType<typeof installRulerPanel>|undefined;
let strokeCorrection:ReturnType<typeof installStrokeCorrection>|undefined;
let symmetryPanel:ReturnType<typeof installSymmetryPanel>|undefined;
let c05ReferenceBoard:ReferenceBoardService|undefined;
let c06ClipboardUI:ClipboardUI|undefined;
let c06Selection:SelectionWorkbench|undefined;
let timeline:ReturnType<typeof installTimeline>|undefined;
let activeMacroService:SimpleMacroService|null=null;
let fillPanel:ReturnType<typeof installFillPanel>|undefined;
let transformPanel:ReturnType<typeof installTransformPanel>|undefined;
let activeCanvasTool='',canvasToolRequest=0;
const contextToolLabels:Record<string,string>={selection:'選択',transform:'変形',move:'移動',shapes:'図形',rulers:'定規',pixels:'1pxドットペン'};
let geometryBusy=false;
let wetResult:{doc:CoreDocument;layer:LayerId;head:RevisionId}|null=null;
function reuseWet(doc:CoreDocument,layer:LayerId){
 return wetResult?.doc===doc&&wetResult.layer===layer&&wetResult.head===doc.head;
}
let wetTools:ReturnType<typeof installWetTools>|undefined;
let imageLinkPanel:ReturnType<typeof installImageLinkPanel>|undefined;
let surface:BrushSurface|null=null,historyPending=false,undoCount=0,redoCount=0,blockedHistoryGhostClicks=0,selectedTool:'brush'|'eraser'|'eyedropper'='brush',lastDrawingTool:'brush'|'eraser'='brush',lastBrushPresetId='foundation-g-pen',lastEraserPresetId='foundation-hard-eraser',documentReady=false,lastQueuedRevision:string|null=null,recoveryCandidates:readonly Candidate[]=[];
const CHECKPOINT_OPERATION_INTERVAL=12,CHECKPOINT_IDLE_MS=800;
let projectionCheckpointTimer:number|null=null,projectionCheckpointBusy=false,checkpointOpsSinceLast=0,checkpointNeedsFullSeed=true,lastCheckpointAt:number|null=null;
let checkpointRevision:RevisionId|undefined;
let checkpointOperations:SemanticOperation[]=[];let checkpointCancelled=0;const checkpointErrors:Array<{at:string;message:string}>=[];let qaRefreshTimer:number|null=null;
function scheduleQaRefresh(){if(qaRefreshTimer!==null)return;qaRefreshTimer=window.setTimeout(()=>{qaRefreshTimer=null;updateQa();},250);}
let persistenceState:PersistenceState|null=null;
let lastExport:(Omit<ImageExportResult,'blob'>&{downloadBytes:number})|null=null,exportError:string|null=null,exportBusy=false,exportCount=0;
let lastStorageNotice='';
const persistence=new PersistenceCoordinator(state=>{
  persistenceState=state;surface?.setProtectionQueueLength(state.queueLength);updatePersistenceDisplay();
  if(state.storageError&&typeof homeUi!=='undefined')showStorageError(new Error(state.storageError));
  else if(lastStorageNotice&&!state.protectionPending&&!state.queueLength){
    if(byId('status').textContent===lastStorageNotice)byId('status').textContent='自動保存済み';
    if(document.getElementById('ihNotice')?.textContent===lastStorageNotice)homeUi?.notify('');
    lastStorageNotice='';
  }
  updateQa();
});
let homeUi:HomeShell|null=null;let works:WorkEntry[]=[],lastWorkId:string|null=null,workSwitchBusy=false,librarySaving=false;
// A fresh blank document never contains pixels to replay. Existing works
// still restore their saved contents before drawing is enabled.
type BlankWarmup={
  controller:EditorController;
  drawing:BrushSurface;
  selectedLayerId:LayerId;
  whiteSurfaceKey:string|null;
  background:'transparent'|'white';
  ready:Promise<boolean>;
  cancelled:boolean;
  completed:boolean;
  started:number;
};
let initialBlankWarmup:BlankWarmup|null=null;
let documentActivationPending=false;
// Keep the original editable raster background and the top drawing layer in the
// Core document. Only the initial GPU upload differs from normal saved-work replay.
function newBlankDocument(width:number,height:number,name:string,background:'transparent'|'white',dpi=72,author='',description='',emptyDrawingLayer=false,content?:TemplateContent){
  // White is a logical base color, not 4*width*height initial raster bytes.
  // The upper transparent drawing layer is immediately usable. Native saves
  // carry the white-base metadata, and image export composites it on demand.
  const document=new CoreDocument({width,height,name:name.trim()||'新しい作品',dpi,author,description,emptyDrawingLayer,creationBackground:background,...(content?.guides?{artworkGuides:content.guides}:{}),...(background==='white'?{blankBackground:'white' as const}:{})});
  const first=document.root.rootLayerIds[0]!;
  if(background!=='white')return {document,selected:first,whiteSurfaceKey:null};
  const whiteSurfaceKey=document.root.getLayer(first).surface.descriptor.surfaceId;
  const selected=document.addRasterLayerAbove(first).layerId;
  // The initial pair of layers is already in the autosave base. Start its
  // journal in a fresh writer epoch so the first subsequent edit is packet 1.
  const snapshot=document.capturePersistenceSnapshot();
  const ready=CoreDocument.restore({snapshot,blockPayloads:document.persistenceBlockPayloads(snapshot)});
  return {document:ready,selected,whiteSurfaceKey};
}
// Prepares the ACTUAL drawing host in the hidden editor, not an unrelated
// temporary GPU context whose shaders would need to be compiled a second time.
function reportBlankWarmup(state:string,detail='',background:'transparent'|'white'='transparent'){
  if(perfMode)(window as unknown as {__illustroWarmup:unknown}).__illustroWarmup={state,detail,background,at:performance.now()};
}
function beginBlankWarmup(width=512,height=384,name='新しい作品',background:'transparent'|'white'='transparent',dpi=72,author='',description=''){
  const title=name.trim()||'新しい作品';
  if(qaMode||documentReady||documentActivationPending||byId<HTMLButtonElement>('new').disabled||
      !Number.isSafeInteger(width)||!Number.isSafeInteger(height)||width<1||height<1||width>8192||height>8192)return;
  // Production starts with a document-independent device. No throwaway
  // controller or listener set needs to finish before a different size opens.
  const requested=new URLSearchParams(location.search).get('backend');
  if(!requested||requested==='auto'){
    primeDrawing();
    if(surface&&!builtInBrushes.length){
      builtInBrushes=standardBrushes(referenceBrushes);
      surface.setBrushes(currentBrushCatalog());
      if(surface.brushes.some(p=>p.id==='foundation-g-pen'))surface.selectById('foundation-g-pen');
      refreshBrushOptions();
    }
    return;
  }
  // Input edits (including a partial width or title) must not recompile
  // pipelines. Use the exact draft if possible or only its device at submit.
  if(initialBlankWarmup&&!initialBlankWarmup.cancelled)return;
  const idle=surface,initial=controller.document.root;
  const reuseIdle=background==='transparent'&&!!idle&&initial.width===width&&initial.height===height&&initial.name===title&&initial.metadata.dpi===dpi&&(initial.metadata.author??'')===author&&(initial.metadata.description??'')===description&&controller.document.operationsTo().length===0;
  if(!reuseIdle)idle?.destroy();
  const blank=reuseIdle?{document:controller.document,selected:controller.selectedLayerId,whiteSurfaceKey:null}:newBlankDocument(width,height,title,background,dpi,author,description);
  const draft=reuseIdle?controller:EditorController.restored(blank.document,blank.selected);
  const drawing=reuseIdle?idle!:makeSurface(null,draft);
  surface=drawing;
  reportBlankWarmup('started',width+'x'+height,background);
  const entry:BlankWarmup={controller:draft,drawing,selectedLayerId:blank.selected,whiteSurfaceKey:blank.whiteSurfaceKey,background,cancelled:false,completed:false,started:performance.now(),ready:Promise.resolve(false)};
  initialBlankWarmup=entry;
  entry.ready=drawing.initialize(true).then(async()=>{
    if(entry.cancelled){drawing.destroy();return false;}
    // Build the hidden catalog once while the new-work form is open.
    // This does not select a work, write preferences or accept input.
    if(surface===drawing&&!documentReady&&!documentActivationPending){
      if(!builtInBrushes.length)builtInBrushes=standardBrushes(drawing.brushes);
      drawing.setBrushes(currentBrushCatalog());
      if(drawing.brushes.some(p=>p.id==='foundation-g-pen'))drawing.selectById('foundation-g-pen');
      refreshBrushOptions();
    }
    entry.completed=true;
    measureCanvasStage('home-gpu-prewarm',entry.started);
    reportBlankWarmup('ready',width+'x'+height,entry.background);
    return true;
  }).catch(error=>{
    if(!entry.cancelled){
      reportBlankWarmup('failed',error instanceof Error?error.stack??error.message:String(error),entry.background);
      console.warn('Optional canvas prewarm unavailable:',error);
    }
    drawing.destroy();
    if(initialBlankWarmup===entry)initialBlankWarmup=null;
    if(surface===drawing)surface=null;
    return false;
  });
}
function discardBlankWarmup(reuseDevice=false){
  const entry=initialBlankWarmup;
  if(!entry)return;
  initialBlankWarmup=null;
  entry.cancelled=true;
  // A host still initializing is disposed as soon as worker initialization
  // returns, so an interrupted Home warmup cannot leak pointer listeners.
  entry.drawing.destroy(reuseDevice&&entry.completed);
  if(surface===entry.drawing)surface=null;
}
function matchedBlankWarmup(width:number,height:number,name:string,background:'transparent'|'white',dpi=72,author='',description=''){
  const ready=initialBlankWarmup;
  const root=ready?.controller.document.root;
  return !qaMode&&!documentReady&&ready&&!ready.cancelled&&surface===ready.drawing&&
    root?.width===width&&root.height===height&&root.name===(name.trim()||'新しい作品')&&ready.background===background&&root.metadata.dpi===dpi&&(root.metadata.author??'')===author&&(root.metadata.description??'')===description?ready:null;
}
let thumbnailTimer:number|null=null,thumbnailInProgress=false,thumbnailRetryCount=0;
let thumbnailRepairTimer:number|null=null,thumbnailRepairRunning=false;const thumbnailRepairSkipped=new Set<string>();

document.body.dataset.appMode=qaMode?'qa':'production';if(!qaMode){const retry=document.createElement('button');retry.type='button';retry.hidden=true;retry.textContent='保存を再試行';retry.id='retryWorkSave';retry.onclick=()=>{void persistence.retry().then(()=>{byId('status').textContent='アプリ内に保存しました。';updatePersistenceDisplay();}).catch(showStorageError);};const rescue=document.createElement('button');rescue.type='button';rescue.id='rescueWorkSave';rescue.textContent='作品ファイルに救出';rescue.hidden=true;rescue.onclick=()=>{void saveWork(true,true);};byId('saveState').after(retry,rescue);}
const historyButtons=()=>[byId<HTMLButtonElement>('undo'),byId<HTMLButtonElement>('redo'),byId<HTMLButtonElement>('compactUndo'),byId<HTMLButtonElement>('compactRedo')];

const layerTagNames:Record<LayerColorTag,string>={
  red:'赤',orange:'オレンジ',yellow:'黄',green:'緑',blue:'青',purple:'紫',
};
for(const selectId of ['layerTagFilter','selectedLayerTag']){
  const field=byId<HTMLSelectElement>(selectId);
  for(const tag of LAYER_COLOR_TAGS)field.add(new Option(layerTagNames[tag],tag));
}

function changeLayer(label:string, change:(tx:ReturnType<CoreDocument['begin']>)=>boolean){
  if(!documentReady||!surface)return;
  if(surface.busy||historyPending||geometryBusy){
    byId('status').textContent='今の操作が終わってからレイヤーを変更してください。';
    renderLayers();
    return;
  }
  try{
    stopLayerCompComparison();
    const previousOrder=controller.document.root.rootLayerIds;
    const tx=controller.document.begin(label);
    if(!change(tx)){tx.cancel();return;}
    controller.lastPersistenceHandoff=tx.commit().persistence;
    controller.reconcileSelection(previousOrder);
    queueLatestCommit();
    surface.discardRedoProjection();
    surface.syncLayerStack();
    byId('status').textContent=label;
  }catch(error){
    byId('status').textContent='レイヤーを変更できませんでした。'+(error instanceof Error?error.message:'');
  }
  renderLayers();
  updateHistoryButtons();
  updateQa();
}

// Both the inline list editor and the detailed field use one safe commit path.
let layerRenameGeneration=0;
async function renameLayerSafely(id:LayerId,name:string):Promise<boolean>{
  const artwork=controller.document,request=++layerRenameGeneration;
  if(!name.trim()||!artwork.root.hasLayer(id)){
    byId('status').textContent='名前を変更するレイヤーが見つからないか、名前が空です。';
    return false;
  }
  const startAt=performance.now();
  while(artwork===controller.document&&artwork.root.hasLayer(id)&&
    (surface?.busy||historyPending||geometryBusy)){
    if(request!==layerRenameGeneration)return false;
    if(performance.now()-startAt>8000){
      byId('status').textContent='レイヤー名をまだ保存できません。描画処理が終わってから再度確定してください。';
      return false;
    }
    byId('status').textContent='描画処理が終わるとレイヤー名を変更します。';
    await new Promise<void>(resolve=>setTimeout(resolve,50));
  }
  if(request!==layerRenameGeneration||artwork!==controller.document||!artwork.root.hasLayer(id))return false;
  changeLayer('レイヤー名を変更しました。',tx=>tx.renameLayer(id,name));
  return artwork.root.getLayer(id).name===name;
}

let layerBatchDocument:CoreDocument|null=null;
let layerBatchMode=false;
let layerBatchAnchor:LayerId|null=null;
const layerBatchIds=new Set<LayerId>();
const collapsedLayerGroups=new Set<LayerId>();

function selectLayerForBatch(id:LayerId,visibleRows:readonly {id:LayerId}[],extend:boolean){
  const anchor=visibleRows.findIndex(layer=>layer.id===layerBatchAnchor);
  const current=visibleRows.findIndex(layer=>layer.id===id);
  if(extend&&anchor>=0&&current>=0){
    for(const layer of visibleRows.slice(Math.min(anchor,current),Math.max(anchor,current)+1))layerBatchIds.add(layer.id);
  }else{
    if(layerBatchIds.has(id))layerBatchIds.delete(id);
    else layerBatchIds.add(id);
    layerBatchAnchor=id;
  }
  renderLayers();
  byId('layerPageList').querySelector<HTMLButtonElement>(`[data-layer-id="${id}"]`)?.focus();
}

function changeLayerBatch(label:string,apply:(tx:ReturnType<CoreDocument['begin']>,id:LayerId)=>boolean){
  if(layerBatchDocument!==controller.document)return;
  changeLayer(label,tx=>{
    let changed=false;
    for(const id of layerBatchIds){
      if(controller.document.root.hasLayer(id))changed=apply(tx,id)||changed;
    }
    return changed;
  });
}


let opacityPreview:{document:CoreDocument;layerId:LayerId;surface:BrushSurface}|null=null;
let opacityPreviewFrame=0;

function clearLayerOpacityPreview(){
  cancelAnimationFrame(opacityPreviewFrame);
  opacityPreviewFrame=0;
  opacityPreview?.surface.setLayerOpacityPreview();
  opacityPreview=null;
}

async function createLayerFromPixels(mode:'duplicate'|'copy'|'merge',ids:ReadonlySet<LayerId>){
  const drawing=surface,document=controller.document,root=document.root;
  if(!drawing?.canChangeGeometry||!documentReady||geometryBusy||historyPending||!ids.size)return;
  const sourceOrder=root.rootLayerIds.filter(id=>ids.has(id));
  if(sourceOrder.length!==ids.size)return;
  if(mode==='merge'){
    if(ids.size<2)return;
    if(sourceOrder.some(id=>root.isLayerLocked(id))){
      byId('status').textContent='結合するレイヤーのロックを解除してください。';
      return;
    }
  }
  geometryBusy=true;
  drawing.setInputBarrier(true);
  const label=mode==='duplicate'?'レイヤーを複製':mode==='copy'?'統合コピーを作成':'レイヤーを結合';
  byId('status').textContent=label+'しています。';
  try{
    // Drain pending strokes before taking a merge snapshot so one Undo
    // reverses this atomic merge rather than consuming an older reservation.
    await drawing.settleStrokes();
    await historyNavigation?.barrier();
    if(surface!==drawing||controller.document!==document)throw Error('結合する作品が変わりました。');
    const head=document.head;
    const captureIds=new Set(ids);
    if(mode!=='duplicate')for(const id of ids){
      const clip=root.clippingSource(id);
      if(clip&&root.isLayerVisible(clip.id))captureIds.add(clip.id);
    }
    const snapshots=await drawing.captureDocumentLayers(captureIds);
    if(surface!==drawing||controller.document!==document||document.head!==head)throw new Error('作品が変わったため操作を取り消しました。');
    const reference=mode==='copy'?root.rootLayerIds.at(-1)!:mode==='merge'?(sourceOrder.findLast(id=>root.isLayerVisible(id))??sourceOrder.at(-1)!):sourceOrder.at(-1)!;
    let pixels:Uint8Array|Uint8ClampedArray;
    let mergedInk:FillInk|null=null;
    if(mode==='duplicate'){
      pixels=snapshots.get(reference)!;
      const original=root.getLayer(reference);
      const ink=await linePixels(document,original,pixels,head);
      mergedInk=snapshotInk(ink,pixels,root.width,root.height,centers(document,original,ink,head),original.fillInk);
    }else{
      const combined=new Uint8ClampedArray(root.width*root.height*4);
      const lines=new Uint8ClampedArray(combined.length),paths=new Set<number>();
      for(const id of sourceOrder){
        const clip=root.clippingSource(id);
        if(!root.isLayerVisible(id)||(clip&&!root.isLayerVisible(clip.id)))continue;
        const item=root.getLayer(id);
        compositeLayer(combined,snapshots.get(id)!,item.opacity,clip?{pixels:snapshots.get(clip.id)!,opacity:clip.opacity,mask:clip.vectorMask??null}:undefined,{width:root.width,mask:item.vectorMask??null,blend:item.blend??null});
        if(item.baseColor||item.fillInk?.excluded)continue;
        const ink=await linePixels(document,item,snapshots.get(id)!,head);
        for(const point of centers(document,item,ink,head))paths.add(point);
        compositeLayer(lines,ink,item.opacity,clip?{pixels:snapshots.get(clip.id)!,opacity:clip.opacity,mask:clip.vectorMask??null}:undefined,{width:root.width,mask:item.vectorMask??null,blend:item.blend??null});
      }
      mergedInk=snapshotInk(lines,combined,root.width,root.height,[...paths]);
      pixels=combined;
    }
    if(document.head!==head||controller.document!==document)throw Error('結合中に作品が変わりました。');
    const tx=document.begin(label);
    const id=mode==='merge'
      ?tx.replaceRasterLayers(ids,reference,pixels as Uint8ClampedArray,'結合レイヤー')
      :tx.addRasterSnapshotAbove(reference,pixels,mode==='copy'?'統合コピー':root.getLayer(reference).name.slice(0,4070)+' のコピー',mode==='duplicate',mode==='duplicate');
    if(mergedInk)tx.setFillInk(id,mergedInk);
    controller.lastPersistenceHandoff=tx.commit().persistence;
    controller.selectLayer(id);
    drawing.discardRedoProjection();
    queueLatestCommit();
    checkpointNeedsFullSeed=true;
    await drawing.restoreDocumentProjection();
    byId('status').textContent=label+'しました。';
  }catch(error){
    byId('status').textContent=label+'できませんでした。'+(error instanceof Error?error.message:'');
  }finally{
    geometryBusy=false;
    if(surface===drawing)drawing.setInputBarrier(false);
    renderLayers();updateHistoryButtons();updateQa();
  }
}

function visibleLayerIds(){
  const root=controller.document.root;
  return new Set(root.rootLayerIds.filter(id=>root.isLayerVisible(id)&&!root.getLayer(id).implicitRaster&&root.getLayer(id).opacity>0));
}

type MaskEditMode='pixels'|'path'|'points';
let historyBrush:HistoryBrushSession|null=null;
let maskEditing:{drawing:BrushSurface;artwork:CoreDocument;id:LayerId;mode:MaskEditMode;reveal:boolean}|null=null;
let thumbnailState:{mask:LayerMask;width:number;height:number}|null=null;
let maskInspection:{drawing:BrushSurface;artwork:CoreDocument;id:LayerId;mode:'red'|'grayscale';mask:LayerMask;width:number;height:number}|null=null;
function stopMaskInspection(){
  maskInspection?.drawing.setMaskInspection();
  maskInspection=null;
}
function inspectSelectedMask(mode:'red'|'grayscale'){
  const drawing=surface,artwork=controller.document,layer=controller.selectedLayer,mask=layer.vectorMask;
  if(!drawing||!mask||drawing.busy)return;
  stopMaskEditing();
  const {width,height}=artwork.root;
  maskInspection={drawing,artwork,id:layer.id,mode,mask,width,height};
  drawing.setMaskInspection(mask,mode);
  shellUi.setLayerPage(false);
  updateVectorMaskControls();
}

function stopMaskEditing(){
  if(!maskEditing)return;
  maskEditing.drawing.setCanvasEditGesture(null);
  maskEditing=null;
}
function updateVectorMaskControls(){
  const layer=controller.selectedLayer,mask=layer.vectorMask,root=controller.document.root;
  const disabled=!documentReady||layer.implicitRaster||layer.baseColor==='white'||root.isLayerContentLocked(layer.id);
  if(maskEditing&&(disabled||maskEditing.id!==layer.id||maskEditing.artwork!==controller.document||
    maskEditing.drawing!==surface||(maskEditing.mode==='pixels'&&mask?.shape!=='pixels')||(maskEditing.mode==='points'&&mask?.shape!=='path')))stopMaskEditing();
  if(maskInspection){
    if(!mask||maskInspection.id!==layer.id||maskInspection.artwork!==controller.document||maskInspection.drawing!==surface){
      stopMaskInspection();
    }else if(maskInspection.mask!==mask||maskInspection.width!==root.width||maskInspection.height!==root.height){
      maskInspection={...maskInspection,mask,width:root.width,height:root.height};
      maskInspection.drawing.setMaskInspection(mask,maskInspection.mode);
    }
  }
  byId('maskInspectionBar').hidden=!maskInspection;
  byId<HTMLButtonElement>('maskInspectOnly').disabled=!mask;
  byId<HTMLButtonElement>('maskInspectRed').disabled=!mask;
  byId<HTMLButtonElement>('vectorMaskFromSelection').disabled=disabled||!surface||!selectionCanCreateMask(
    byId<HTMLSelectElement>('vectorMaskShape').value,surface.selectedRectangle,c06Selection?.active()??null,root.width,root.height
  );
  byId<HTMLButtonElement>('pixelMaskAdd').disabled=disabled;
  byId<HTMLButtonElement>('maskPathEdit').disabled=disabled;
  byId<HTMLButtonElement>('maskPointEdit').disabled=disabled||mask?.shape!=='path';
  byId('pixelMaskAdd').textContent=mask?.shape==='pixels'?'マスクを塗る':'塗って隠すマスクを追加';
  for(const id of ['vectorMaskEnabled','maskLinked','vectorMaskInverted','vectorMaskDensity','vectorMaskRemove','vectorMaskApply']){
    (byId(id) as HTMLInputElement|HTMLButtonElement).disabled=disabled||!mask;
  }
  byId<HTMLButtonElement>('vectorMaskApply').disabled=!maskApplyAllowed({
    editable:!disabled,maskEnabled:!!mask?.enabled,geometryReady:!!surface?.canChangeGeometry,geometryBusy,historyPending,
  });
  byId<HTMLInputElement>('vectorMaskEnabled').checked=mask?.enabled??false;
  byId<HTMLInputElement>('maskLinked').checked=mask?.linked??true;
  byId<HTMLInputElement>('vectorMaskInverted').checked=mask?.inverted??false;
  byId<HTMLInputElement>('vectorMaskDensity').value=String(Math.round((mask?.density??1)*100));
  const thumbnail=byId<HTMLButtonElement>('maskThumbnail');
  thumbnail.hidden=!mask;
  thumbnail.disabled=disabled;
  thumbnail.setAttribute('aria-pressed',String(!!maskEditing));
  if(mask&&(thumbnailState?.mask!==mask||thumbnailState.width!==root.width||thumbnailState.height!==root.height)){
    drawMaskPreview(byId<HTMLCanvasElement>('maskThumbnailImage'),mask,root.width,root.height,'grayscale');
    thumbnailState={mask,width:root.width,height:root.height};
  }
  const shape=mask?.shape;
  const name=shape==='ellipse'?'楕円':shape==='rectangle'?'長方形':shape==='path'?'手描きの輪郭':'ブラシで塗る';
  byId('vectorMaskStatus').textContent=mask?name+'マスク'+(mask.enabled?'':'（無効）'):'マスクを追加すると元の絵を残したまま一部を隠せます。';
  byId('maskEditingBar').hidden=!maskEditing;
  if(maskEditing){
    const pixels=maskEditing.mode==='pixels',reveal=maskEditing.reveal;
    byId('maskEditingTarget').textContent='編集中 '+layer.name+' のマスク'+(maskEditing.mode==='points'?'（点の移動）':'');
    byId('maskPaintHide').hidden=!pixels;
    byId('maskPaintReveal').hidden=!pixels;
    byId('maskPaintHide').setAttribute('aria-pressed',String(!reveal));
    byId('maskPaintReveal').setAttribute('aria-pressed',String(reveal));
  }
}
function modifyVectorMask(patch:Partial<Pick<LayerMask,'enabled'|'inverted'|'density'|'linked'>>){
  const layer=controller.selectedLayer,mask=layer.vectorMask;
  if(mask)changeLayer('マスクを変更しました。',tx=>tx.setVectorLayerMask(layer.id,{...mask,...patch}));
}
async function startMaskEditing(mode:MaskEditMode,reveal=false){
  const drawing=surface,artwork=controller.document,layer=controller.selectedLayer;
  if(!drawing||drawing.busy||geometryBusy||historyPending||artwork.root.isLayerContentLocked(layer.id))return;
  if(!artwork.root.isLayerVisible(layer.id)){
    byId('status').textContent='レイヤーを表示するとマスクを編集できます。';return;
  }
  let mask=layer.vectorMask;
  if(mode==='pixels'&&mask?.shape!=='pixels'){
    changeLayer('ピクセルマスクを追加しました。',tx=>tx.setVectorLayerMask(layer.id,{
      shape:'pixels',x:0,y:0,scaleX:1,scaleY:1,tiles:{},enabled:true,inverted:false,density:1,linked:true,
    }));
    mask=controller.selectedLayer.vectorMask;
    if(mask?.shape!=='pixels')return;
  }
  stopHistoryBrush();
  stopLayerCompComparison();
  cancelLayerPick?.();
  drawing.setSelectionMode(false);
  if(drawing.inspectedLayer)drawing.setSoloLayer(null);
  stopMaskInspection();
  maskEditing={drawing,artwork,id:layer.id,mode,reveal};
  drawing.setCanvasEditGesture({
    path:mode==='path',width:drawing.brushSize,color:mode==='path'?'#43bfea':reveal?'#fff':'#e35060',
    complete:points=>{
      if(surface!==drawing||controller.document!==artwork||controller.selectedLayerId!==layer.id)return;
      const current=controller.selectedLayer.vectorMask;
      if(mode==='path'){
        if(points.length<3){byId('status').textContent='マスクにする範囲を囲んでください。';return;}
        const next:LayerMask={
          shape:'path',points,
          enabled:true,inverted:current?.shape==='path'?current.inverted:false,density:current?.shape==='path'?current.density:1,
          linked:current?.linked??true,
        };
        stopMaskEditing();
        changeLayer('輪郭のマスクを保存しました。',tx=>tx.setVectorLayerMask(layer.id,next));
      }else if(current?.shape==='pixels'){
        const {width,height}=artwork.root;
        const next=paintPixelMask(current,points,{reveal,size:drawing.brushSize,opacity:drawing.maskBrushOpacity,width,height,selection:drawing.selectedRectangle,selectionMask:c06Selection?.active()??null});
        if(next!==current)changeLayer('マスクを塗りました。',tx=>tx.setVectorLayerMask(layer.id,next));
      }
    },
  });
  shellUi.setLayerPage(false);
  updateVectorMaskControls();
  byId('status').textContent=mode==='path'?'残したい範囲を一筆で囲んでください。':'マスクを塗れます。黒で隠し、白で表示を戻します。';
}

function startMaskPointEditing(){
  const drawing=surface,artwork=controller.document,layer=controller.selectedLayer;
  const mask=layer.vectorMask;
  if(!drawing||drawing.busy||geometryBusy||historyPending||mask?.shape!=='path'||
    artwork.root.isLayerContentLocked(layer.id))return;
  if(!artwork.root.isLayerVisible(layer.id)){
    byId('status').textContent='レイヤーを表示すると輪郭の点を編集できます。';
    return;
  }
  stopMaskEditing();stopHistoryBrush();stopLayerCompComparison();
  cancelLayerPick?.();drawing.setSelectionMode(false);
  if(drawing.inspectedLayer)drawing.setSoloLayer(null);
  stopMaskInspection();
  maskEditing={drawing,artwork,id:layer.id,mode:'points',reveal:false};
  const installHandles=()=>{
    const current=artwork.root.getLayer(layer.id).vectorMask;
    if(current?.shape!=='path'||maskEditing?.drawing!==drawing||maskEditing.id!==layer.id)return;
    drawing.setCanvasEditGesture({
      path:false,width:2,color:'#43bfea',complete:()=>{},
      pointEdit:{
        points:current.points,
        commit:(index,point)=>{
          if(surface!==drawing||controller.document!==artwork||controller.selectedLayerId!==layer.id||
            artwork.root.isLayerContentLocked(layer.id))return;
          const before=artwork.root.getLayer(layer.id).vectorMask;
          if(before?.shape!=='path'||index<0||index>=before.points.length)return;
          const previous=before.points[index]!;
          const x=Math.max(0,Math.min(artwork.root.width,point.x));
          const y=Math.max(0,Math.min(artwork.root.height,point.y));
          if(previous.x===x&&previous.y===y)return;
          const points=before.points.map((p,i)=>i===index?{x,y}:p);
          changeLayer('マスクの輪郭点を移動しました。',tx=>tx.setVectorLayerMask(layer.id,{...before,points}));
          installHandles();
        },
      },
    });
  };
  installHandles();
  shellUi.setLayerPage(false);
  updateVectorMaskControls();
  byId('status').textContent='白い点をドラッグして輪郭を調整できます。変更は一回ずつ元に戻せます。';
}

async function applyVectorMask(){
  const drawing=surface,artwork=controller.document,layer=controller.selectedLayer,mask=layer.vectorMask;
  if(!drawing){byId('status').textContent='作品を開いてから操作してください。';return;}
  if(!maskApplyAllowed({
    editable:documentReady&&!layer.implicitRaster&&layer.baseColor!=='white'&&!artwork.root.isLayerContentLocked(layer.id),
    maskEnabled:!!mask?.enabled,geometryReady:!!drawing?.canChangeGeometry,geometryBusy,historyPending,
  })){
    byId('status').textContent=!mask?.enabled?'有効なマスクを選んでください。':
      artwork.root.isLayerContentLocked(layer.id)?'ロックされているレイヤーにはマスクを適用できません。':
      '現在の操作が終わってからマスクを適用してください。';
    return;
  }
  const head=artwork.head,root=artwork.root;
  geometryBusy=true;
  drawing.setInputBarrier(true);
  try{
    const pixels=(await drawing.captureDocumentLayers(new Set([layer.id]))).get(layer.id)!;
    if(surface!==drawing||controller.document!==artwork||artwork.head!==head)throw new Error('作品が切り替わりました。');
    for(let ty=0;ty<Math.ceil(root.height/TILE);ty++){
      for(let tx=0;tx<Math.ceil(root.width/TILE);tx++){
        const coverage=layerMaskTile(mask,tx+','+ty);
        if(coverage===255)continue;
        const tileWidth=Math.min(TILE,root.width-tx*TILE),tileHeight=Math.min(TILE,root.height-ty*TILE);
        for(let y=0;y<tileHeight;y++)for(let x=0;x<tileWidth;x++){
          const index=((ty*TILE+y)*root.width+tx*TILE+x)*4;
          const alpha=typeof coverage==='number'?coverage:coverage[y*TILE+x]!;
          pixels[index+3]=Math.round(pixels[index+3]!*alpha/255);
          if(!pixels[index+3])pixels.fill(0,index,index+3);
        }
      }
    }
    const tx=artwork.begin('マスクをレイヤーに適用');
    const id=tx.bakeVectorLayerMask(layer.id,pixels);
    controller.lastPersistenceHandoff=tx.commit().persistence;
    controller.selectLayer(id);
    queueLatestCommit();
    checkpointNeedsFullSeed=true;
    await drawing.restoreDocumentProjection();
    byId('status').textContent='マスクをレイヤーに適用しました。';
  }catch(error){
    byId('status').textContent='マスクの適用中にエラーが発生しました。'+(error instanceof Error?error.message:'');
  }finally{
    geometryBusy=false;
    if(surface===drawing)drawing.setInputBarrier(false);
    renderLayers();updateHistoryButtons();updateQa();
  }
}

async function deleteLayers(ids:ReadonlySet<LayerId>){
  if(!ids.size)return;
  changeLayer('レイヤーを削除しました。',tx=>tx.deleteRasterLayers(ids));
}

function chooseLayerGroupDestination(action:(id:LayerId|null)=>void){
  const dialog=document.createElement('dialog'),form=document.createElement('form');
  const label=document.createElement('label'),select=document.createElement('select');
  const cancel=document.createElement('button'),apply=document.createElement('button');
  form.method='dialog';
  label.textContent='移動先 ';
  select.add(new Option('グループの外（一番上）',''));
  for(const group of controller.document.root.layerGroups){
    const depth=controller.document.root.groupsForLayer(group.members[0]!).findIndex(parent=>parent.id===group.id);
    select.add(new Option('　'.repeat(Math.max(0,depth))+group.name,group.id));
  }
  label.append(select);
  cancel.type='submit';cancel.value='cancel';cancel.textContent='取消';
  apply.type='submit';apply.value='apply';apply.textContent='移動';
  form.append(label,cancel,apply);
  dialog.className='export-dialog';
  dialog.setAttribute('aria-label','レイヤーの移動先');
  dialog.append(form);
  document.body.append(dialog);
  const artwork=controller.document;
  dialog.addEventListener('close',()=>{
    dialog.remove();
    if(dialog.returnValue==='apply'&&artwork===controller.document)action((select.value||null) as LayerId|null);
  },{once:true});
  showEditorDialog(dialog);
}

let cancelLayerPick:(()=>void)|null=null;

function pickLayerOnCanvas(point?:Point){
  const drawing=surface,artwork=controller.document;
  if(!drawing||!documentReady||drawing.busy||geometryBusy||historyPending)return;
  cancelLayerPick?.();
  stopLayerCompComparison();
  shellUi.setLayerPage(false);
  byId('status').textContent='絵の上で探したい場所をタップしてください。非表示のレイヤーは候補に含みません。';
  const cancel=()=>{
    window.removeEventListener('keydown',onKey);
    drawing.setLayerPick(null);
    if(cancelLayerPick===cancel)cancelLayerPick=null;
  };
  const onKey=(event:KeyboardEvent)=>{
    if(event.key!=='Escape')return;
    event.preventDefault();
    cancel();
    byId('status').textContent='レイヤー選択を取り消しました。';
  };
  cancelLayerPick=cancel;
  window.addEventListener('keydown',onKey);
  drawing.setLayerPick(ids=>{
    if(cancelLayerPick!==cancel)return;
    cancel();
    if(surface!==drawing||controller.document!==artwork)return;
    if(!ids.length){
      byId('status').textContent='そこには表示中のレイヤーの絵がありません。';
      shellUi.setLayerPage(true);
      return;
    }
    const dialog=document.createElement('dialog'),form=document.createElement('form');
    const title=document.createElement('h2'),list=document.createElement('fieldset'),legend=document.createElement('legend');
    const choose=document.createElement('button'),close=document.createElement('button');
    title.textContent='この場所に重なるレイヤー';
    legend.textContent='上のレイヤーから順に表示';
    list.append(legend);
    let candidate=ids[0]!;
    const lock=artwork.root;
    for(const id of ids){
      const layer=lock.getLayer(id),radio=document.createElement('input'),label=document.createElement('label');
      radio.type='radio';radio.name='layerCandidate';radio.value=id;radio.checked=id===candidate;
      radio.onchange=()=>{candidate=id;void drawing.showLayerOutline(id);};
      radio.onfocus=()=>{void drawing.showLayerOutline(id);};
      label.onpointerenter=event=>{if(event.pointerType==='mouse')void drawing.showLayerOutline(id);};
      label.append(radio,layer.name+(lock.isLayerLocked(id)?'（ロック中）':''));
      list.append(label);
    }
    list.onpointerleave=()=>{void drawing.showLayerOutline(candidate);};
    form.method='dialog';
    choose.type='submit';choose.value='choose';choose.textContent='描画先に選ぶ';
    close.type='submit';close.value='cancel';close.textContent='取消';
    form.append(title,list,choose,close);
    dialog.className='layer-blend-dialog layer-pick-dialog';
    dialog.setAttribute('aria-label','この場所に重なるレイヤー');
    dialog.append(form);
    document.body.append(dialog);
    drawing.setInputBarrier(true);
    const key=(event:KeyboardEvent)=>{
      if(event.key==='Escape'&&dialog.open){event.preventDefault();dialog.close('cancel');}
    };
    window.addEventListener('keydown',key);
    dialog.addEventListener('close',()=>{
      window.removeEventListener('keydown',key);
      dialog.remove();
      void drawing.showLayerOutline(null);
      if(surface!==drawing||controller.document!==artwork)return;
      drawing.setInputBarrier(false);
      if(dialog.returnValue==='choose'&&artwork.root.hasLayer(candidate)){
        controller.selectLayer(candidate);
        if(!qaMode)void persistence.selectWorkLayer(candidate).catch(showStorageError);
        byId('status').textContent=controller.selectedLayer.name+'を描画先に選びました。';
      }
      shellUi.setLayerPage(true);
      renderLayers();updateQa();
    },{once:true});
    showEditorDialog(dialog,false);
    void drawing.showLayerOutline(candidate);
  });
  if(point)drawing.pickLayerAt(point);
}

function groupLayerRow(group:LayerGroup,depth:number){
  const row=document.createElement('div');
  row.className='layer-group-row';
  row.style.marginInlineStart=Math.min(depth,8)*10+'px';
  let actions:HTMLElement=row;
  const button=(text:string,label:string,action:()=>void)=>{
    const control=document.createElement('button');
    control.type='button';
    control.textContent=text;
    control.setAttribute('aria-label',label);
    control.onclick=action;
    actions.append(control);
    return control;
  };
  const expanded=!collapsedLayerGroups.has(group.id);
  row.dataset.groupDrop=group.id;
  const summary=button(group.name,group.name,()=>{
    if(expanded)collapsedLayerGroups.add(group.id);
    else collapsedLayerGroups.delete(group.id);
    renderLayers();
    byId('layerPageList').querySelector<HTMLButtonElement>(`[data-group-id="${group.id}"]`)?.focus();
  });
  summary.className='layer-folder-toggle';
  const folderGlyph=document.createElement('span');
  folderGlyph.innerHTML=icon('open')+icon('down');
  folderGlyph.className='layer-folder-icons';
  summary.prepend(folderGlyph);
  summary.dataset.groupId=group.id;
  summary.setAttribute('aria-expanded',String(expanded));
  const visibility=button('',group.name+'の表示を切り替える',()=>{
    changeLayer('グループの表示を切り替えました。',tx=>tx.updateLayerGroup(group.id,{visible:!group.visible}));
  });
  visibility.innerHTML=icon(group.visible?'eye':'eyeOff');
  visibility.className='layer-visibility';
  visibility.title=group.visible?'グループを非表示':'グループを表示';
  const menu=document.createElement('details'),trigger=document.createElement('summary');
  menu.className='layer-folder-actions';trigger.innerHTML=icon('more');
  trigger.setAttribute('aria-label',group.name+'の操作');trigger.title=group.name+'の操作';
  actions=document.createElement('div');menu.append(trigger,actions);row.append(menu);
  button(group.locked?'ロックを解除':'ロック',group.name+'のロックを切り替える',()=>{
    changeLayer('グループのロックを切り替えました。',tx=>tx.updateLayerGroup(group.id,{locked:!group.locked}));
  });
  button('改名',group.name+'の名前を変更する',async()=>{
    const name=(await appPrompt('グループ名',group.name))?.trim();
    if(name&&name!==group.name)changeLayer('グループ名を変更しました。',tx=>tx.updateLayerGroup(group.id,{name}));
  });
  button('合成範囲',group.name+'の合成範囲を見比べる',()=>editGroupStructure(group));
  button('上へ',group.name+'を一段上へ移動する',()=>{
    changeLayer('グループを上へ移動しました。',tx=>tx.moveLayerGroup(group.id,1));
  });
  button('下へ',group.name+'を一段下へ移動する',()=>{
    changeLayer('グループを下へ移動しました。',tx=>tx.moveLayerGroup(group.id,-1));
  });
  button('移動先',group.name+'の移動先を指定する',()=>{
    chooseLayerGroupDestination(destination=>changeLayer('グループを移動しました。',tx=>tx.moveGroupIntoGroup(group.id,destination)));
  });
  button('解除',group.name+'をグループ解除する',()=>{
    changeLayer('グループを解除しました。',tx=>tx.dissolveLayerGroup(group.id));
  });
  return row;
}

let groupStructurePreview:HTMLDialogElement|null=null;

function editGroupStructure(group:LayerGroup){
  const drawing=surface,artwork=controller.document,head=artwork.head;
  if(!drawing||drawing.busy||geometryBusy||historyPending)return;
  groupStructurePreview?.close('cancel');
  const dialog=document.createElement('dialog'),body=document.createElement('form');
  dialog.className='layer-blend-dialog';dialog.setAttribute('aria-label','グループ構造を見比べる');
  const title=document.createElement('strong');title.textContent=group.name+'の合成範囲';
  body.method='dialog';
  const mode=document.createElement('select');
  mode.add(new Option('下のレイヤーまで合成する','pass-through'));mode.add(new Option('グループの中で合成する','isolated'));
  mode.value=group.compositing??'pass-through';
  const choose=document.createElement('label');choose.append('合成する範囲',mode);
  const detail=document.createElement('output');detail.setAttribute('role','status');
  const stages=document.createElement('details'),stageName=document.createElement('summary');
  stageName.textContent='変化が出るレイヤーと処理の順番';stages.append(stageName);
  const rows=document.createElement('ul');
  for(const id of group.members){
    const layer=artwork.root.getLayer(id),clip=artwork.root.clippingSource(id);
    const sequence=[
      layer.deformation?'保持した変形を適用':'元の絵',
      ...(layer.blend?.effect?.enabled?['効果用マスクで色を調整']:[]),
      ...(layer.vectorMask?.enabled?['レイヤーマスク']:[]),
      ...(clip?['「'+clip.name+'」でクリップ']:[]),
      layer.blend?.tone?'色の範囲に応じて合成':'合成'
    ];
    const row=document.createElement('li');
    row.textContent=layer.name+'  '+sequence.join(' → ');
    rows.append(row);
  }
  stages.append(rows);
  const compare=document.createElement('button');compare.type='button';
  const cancel=document.createElement('button');cancel.type='submit';cancel.value='cancel';cancel.textContent='取り消す';
  const apply=document.createElement('button');apply.type='submit';apply.value='apply';apply.textContent='構造を確定';
  let before=false;
  const reflect=()=>{
    drawing.setIsolationPreview(before?null:{id:group.id,isolated:mode.value==='isolated'});
    compare.textContent=before?'変更後を見る':'変更前を見る';
    compare.setAttribute('aria-pressed',String(before));
    const count=group.members.filter(id=>{
      const blend=artwork.root.getLayer(id).blend;
      return blend&&(blend.mode!=='normal'||blend.tone?.source==='backdrop');
    }).length;
    detail.textContent=(before?'変更前。':'変更後の仮表示。')+
      (count?count+'枚で下の色との混ざり方が変わる可能性があります。':'現在の処理順で、元のレイヤーと関連を保持します。');
    apply.disabled=mode.value===(group.compositing??'pass-through');
  };
  compare.onclick=()=>{before=!before;reflect();};
  mode.onchange=()=>{before=false;reflect();};
  const actions=document.createElement('menu');actions.append(compare,cancel,apply);
  body.append(title,choose,detail,stages,actions);dialog.append(body);document.body.append(dialog);
  groupStructurePreview=dialog;
  dialog.addEventListener('close',()=>{
    if(groupStructurePreview===dialog)groupStructurePreview=null;
    if(surface===drawing)drawing.setIsolationPreview(null);dialog.remove();
    if(dialog.returnValue!=='apply')return;
    if(controller.document!==artwork||artwork.head!==head||surface!==drawing){
      byId('status').textContent='作品が変更されたため構造を確定できませんでした。開き直してください。';return;
    }
    changeLayer('グループの合成範囲を変更しました。',tx=>tx.updateLayerGroup(group.id,{
      compositing:mode.value==='isolated'?'isolated':'pass-through'
    }));
  },{once:true});
  shellUi.setLayerPage(false);showEditorDialog(dialog,false);reflect();mode.focus();
}
let activeBlend:{dialog:HTMLDialogElement;drawing:BrushSurface;id:LayerId}|null=null;
function editLayerBlend(){
  const drawing=surface,artwork=controller.document,layer=controller.selectedLayer;
  if(!drawing||drawing.busy||geometryBusy||historyPending||layer.baseColor==='white')return;
  activeBlend?.dialog.close('cancel');
  stopLayerCompComparison();
  stopHistoryBrush();
  stopMaskEditing();
  stopMaskInspection();
  updateVectorMaskControls();
  if(drawing.inspectedLayer)drawing.setSoloLayer(null);
  const root=artwork.root,clip=root.clippingSource(layer.id);
  const stages=[
    layer.deformation?'変形した絵と、その上に描いた線':layer.editable?'編集できる図形・文字・グラデーション':'レイヤーの絵',
    ...(layer.blend?.effect?.enabled?['効果用マスクの範囲で色を調整する']:[]),
    ...(layer.vectorMask?.enabled?['レイヤーマスクで表示する範囲を決める']:[]),
    ...(clip?['「'+clip.name+'」で切り抜く']:[]),
    'レイヤーの不透明度と、選んだモードで下の絵に重ねる'
  ];
  const revision=artwork.head,cache=new Map<string,Promise<ImageData>>();
  const sampleTone=(kind:'self'|'backdrop')=>{
    const existing=cache.get(kind);
    if(existing)return existing;
    const loading=(async()=>{
      const frozen=captureExport(artwork,undefined,revision),id=layer.surface.descriptor.surfaceId;
      const index=frozen.layers.findIndex(item=>item.surfaceId===id);
      const layers=kind==='self'?[{surfaceId:id,visible:true,opacity:1}]:frozen.layers.slice(0,index);
      const surfaceIds=new Set(layers.map(item=>item.surfaceId));
      const image=await renderFrozenArtwork({...frozen,layers,
        basePixels:frozen.basePixels?.filter(item=>surfaceIds.has(item.surfaceId))??[],
        strokes:frozen.strokes.filter(item=>surfaceIds.has(item.surfaceId))});
      const scale=Math.min(1,256/Math.max(root.width,root.height));
      const w=Math.max(1,Math.round(root.width*scale)),h=Math.max(1,Math.round(root.height*scale));
      const output=new Uint8ClampedArray(w*h*4);
      for(let y=0;y<h;y++)for(let x=0;x<w;x++){
        const at=(Math.floor(y*root.height/h)*root.width+Math.floor(x*root.width/w))*4;
        output.set(image.subarray(at,at+4),(y*w+x)*4);
      }
      return new ImageData(output,w,h);
    })();
    cache.set(kind,loading);return loading;
  };
  const dialog=openLayerBlendDialog({
    title:layer.name,anchor:byId('layerBlendMode'),stages,sampleTone,selectionMask:()=>{
      const selection=c06Selection?.active();return selection?selectionAsLayerMask(selection):null;
    },
    current:{blend:layer.blend??{mode:'normal',space:'encoded',seed:parseInt(layer.id.slice(-8),16)>>>0},opacity:layer.opacity},
    preview:choice=>drawing.setLayerBlendPreview(choice?{layerId:layer.id,...choice}:null),
    complete:choice=>{
      if(activeBlend?.dialog!==dialog)return;
      activeBlend=null;
      drawing.setLayerBlendPreview(null);
      if(!choice||surface!==drawing||controller.document!==artwork||!artwork.root.hasLayer(layer.id))return;
      const latest=artwork.root.getLayer(layer.id);
      if(latest.blend!==layer.blend||latest.opacity!==layer.opacity){
        byId('status').textContent='合成設定が変わりました。開き直して調整してください。';
        return;
      }
      changeLayer('レイヤーの合成設定を変更しました。',tx=>{
        const {blend,opacity}=choice;
        const changed=tx.setLayerBlend(layer.id,blend.mode==='normal'&&blend.space==='encoded'&&!blend.tone&&!blend.effect&&!blend.gradientMap&&!blend.adjustment?null:blend);
        return tx.setLayerOpacity(layer.id,opacity)||changed;
      });
    },
  });
  activeBlend={dialog,drawing,id:layer.id};
}

let layerCompComparison:{surface:BrushSurface;id:LayerId}|null=null;

function selectedLayerComp(){
  const id=byId<HTMLSelectElement>('layerCompList').value;
  return controller.document.root.layerComps.find(comp=>comp.id===id);
}
function stopLayerCompComparison(){
  layerCompComparison?.surface.setLayerCompPreview(null);
  layerCompComparison=null;
}
function renderLayerComps(){
  const list=byId<HTMLSelectElement>('layerCompList'),previous=list.value,root=controller.document.root;
  const comps=root.layerComps;
  list.replaceChildren(...comps.map(comp=>new Option(comp.name,comp.id)));
  if(comps.some(comp=>comp.id===previous))list.value=previous;
  const comp=selectedLayerComp();
  if(layerCompComparison&&(layerCompComparison.surface!==surface||layerCompComparison.id!==comp?.id))stopLayerCompComparison();
  for(const id of ['layerCompCompare','layerCompApply','layerCompUpdate','layerCompDelete']){
    byId<HTMLButtonElement>(id).disabled=!documentReady||!comp;
  }
  byId<HTMLButtonElement>('layerCompSave').disabled=!documentReady;
  const compare=byId<HTMLButtonElement>('layerCompCompare');
  compare.setAttribute('aria-pressed',String(!!layerCompComparison));
  compare.textContent=layerCompComparison?'比較を終了':'比較';
  const saved=new Set(comp?.layers.map(layer=>layer.id));
  const deleted=comp?.layers.filter(layer=>!root.hasLayer(layer.id)).length??0;
  const added=comp?root.rootLayerIds.filter(id=>!saved.has(id)).length:0;
  const attributes=comp?[comp.saveVisibility?'表示':'',comp.saveOpacity?'不透明度':'',comp.saveBlend?'合成モード':''].filter(Boolean).join('・'):'';
  byId('layerCompStatus').textContent=comp
    ?attributes+(deleted||added?'。削除済み '+deleted+'枚、追加 '+added+'枚は適用対象外。':'')
    :'保存した表示案はありません。';
}
function saveLayerComp(comp?:LayerComp){
  const name=byId<HTMLInputElement>('layerCompName').value.trim();
  const visibility=byId<HTMLInputElement>('layerCompVisibility').checked;
  const opacity=byId<HTMLInputElement>('layerCompOpacity').checked;
  const blend=byId<HTMLInputElement>('layerCompBlend').checked;
  stopLayerCompComparison();
  changeLayer(comp?'表示案を更新しました。':'表示案を保存しました。',tx=>tx.saveLayerComp(name||comp?.name||'',visibility,opacity,comp?.id,blend));
}
function loadLayerCompFields(){
  const comp=selectedLayerComp();
  const name=byId<HTMLInputElement>('layerCompName');
  name.value=comp?.name??'';
  byId<HTMLInputElement>('layerCompVisibility').checked=comp?.saveVisibility??true;
  byId<HTMLInputElement>('layerCompOpacity').checked=comp?.saveOpacity??true;
  byId<HTMLInputElement>('layerCompBlend').checked=comp?!!comp.saveBlend:true;
}

const thumbnails=new LayerThumbnailList([byId('layerPageList'),byId('layerList')]);
function scheduleLayerDrawingThumbnail(){
  const drawing=surface,artwork=controller.document;
  const preview=document.getElementById('studioLayerThumb') as HTMLCanvasElement|null;
  if(preview){
    const id=documentReady?controller.selectedLayer.id:'';
    if(preview.dataset.thumbnailLayer!==id){
      preview.dataset.thumbnailLayer=id;
      preview.hidden=true;
    }
  }
  thumbnails.update(drawing&&documentReady&&!app.inert?{
    document:artwork,width:artwork.root.width,height:artwork.root.height,layers:controller.layers,
    busy:()=>drawing.deferBackground||geometryBusy||historyPending||persistence.state.saving,
    read:(id)=>drawing.layerThumbnail(id),
  }:null);
}

let previousLayerListKey:string|null=null;
let previousLayerListDocument:CoreDocument|null=null;
const renderLayers=()=>{
  if((activeCanvasTool==='transform'||activeCanvasTool==='move')&&transformPanel?.checkTarget())resumeSelection();
  if(wetResult&&!reuseWet(controller.document,controller.selectedLayer.id))wetResult=null;
  fillPanel?.refresh();imageLinkPanel?.refresh();rulerPanel?.refresh();
  if(surface)surface.setArtworkGuides(controller.document.root.artworkGuides);
  syncHistoryBrush();
  renderLayerComps();
  updateVectorMaskControls();
  const root=controller.document.root;
  const rows=[...controller.layers].reverse().filter(layer=>!layer.implicitRaster);
  const selectedLayer=controller.selectedLayer,selectedName=selectedLayer.implicitRaster?'最初の一筆で描画レイヤーを作成':selectedLayer.name;
  const hasLayer=documentReady&&!selectedLayer.implicitRaster;
  if(layerBatchDocument!==controller.document){
    layerBatchDocument=controller.document;
    layerBatchMode=false;
    layerBatchAnchor=null;
    layerBatchIds.clear();
    collapsedLayerGroups.clear();
  }
  for(const id of layerBatchIds){
    if(!controller.document.root.hasLayer(id))layerBatchIds.delete(id);
  }
  const soloButton=byId<HTMLButtonElement>('layerSoloToggle'),inspected=surface?.inspectedLayer;
  soloButton.disabled=!hasLayer;
  soloButton.setAttribute('aria-pressed',String(!!inspected));
  soloButton.textContent=inspected?'単独表示を解除':'選択レイヤーだけ表示';
  byId('layerSoloStatus').textContent=inspected?inspected.name+'を単独表示中':'';
  const batchButton=byId<HTMLButtonElement>('layerBatchToggle');
  batchButton.disabled=!hasLayer;
  batchButton.setAttribute('aria-pressed',String(layerBatchMode));
  byId('layerBatchActions').hidden=!layerBatchMode;
  byId('layerBatchCount').textContent=layerBatchIds.size+'枚を選択';
  const moveBatchButton=document.getElementById('batchTransform') as HTMLButtonElement|null;
  if(moveBatchButton){
    moveBatchButton.disabled=layerBatchIds.size<2;
    moveBatchButton.textContent=layerBatchIds.size+'枚を移動・変形';
  }
  byId('layerBatchCount').hidden=!layerBatchMode;
  const clipControl=byId<HTMLButtonElement>('layerClipping'),clip=root.clippingSource(selectedLayer.id);
  clipControl.textContent=selectedLayer.clipSourceId?'クリッピングを解除':'下の絵でクリップ';
  clipControl.setAttribute('aria-pressed',String(!!selectedLayer.clipSourceId));
  clipControl.disabled=!documentReady||root.isLayerLocked(selectedLayer.id)||(!selectedLayer.clipSourceId&&!root.availableClippingSource(selectedLayer.id));
  byId('layerClippingStatus').textContent=clip?'クリップ元 '+clip.name:selectedLayer.clipSourceId?'クリッピング元が見つかりません。':'';
  const alphaLock=byId<HTMLButtonElement>('layerAlphaLock');
  alphaLock.disabled=!hasLayer||selectedLayer.baseColor==='white';
  alphaLock.textContent=selectedLayer.alphaLocked?'不透明度ロックを解除':'不透明度をロック';
  alphaLock.setAttribute('aria-pressed',String(!!selectedLayer.alphaLocked));
  const fullLock=byId<HTMLButtonElement>('layerFullLock');
  fullLock.disabled=!hasLayer;
  fullLock.textContent=selectedLayer.locked?'レイヤー全体のロックを解除':'レイヤー全体をロック';
  fullLock.setAttribute('aria-pressed',String(selectedLayer.locked));
  const contentLock=byId<HTMLButtonElement>('layerContentLock');
  contentLock.disabled=!hasLayer||root.isLayerLocked(selectedLayer.id);
  contentLock.textContent=selectedLayer.contentLocked?'内容のロックを解除':'内容をロック';
  contentLock.setAttribute('aria-pressed',String(!!selectedLayer.contentLocked));
  const positionLock=byId<HTMLButtonElement>('layerPositionLock');
  positionLock.disabled=!hasLayer;
  positionLock.textContent=selectedLayer.positionLocked?'位置ロックを解除':'位置をロック';
  positionLock.setAttribute('aria-pressed',String(!!selectedLayer.positionLocked));
  byId<HTMLButtonElement>('pickLayerOnCanvas').disabled=!rows.length||!documentReady;
  byId<HTMLButtonElement>('duplicateLayer').disabled=!hasLayer;
  byId<HTMLButtonElement>('flattenLayerCopy').disabled=!documentReady||!visibleLayerIds().size;
  byId<HTMLButtonElement>('mergeVisibleLayers').disabled=!documentReady||visibleLayerIds().size<2;
  byId<HTMLButtonElement>('mergeLayerDown').disabled=!documentReady||!rows[rows.indexOf(selectedLayer)+1];
  byId<HTMLButtonElement>('layerBatchMerge').disabled=!documentReady||layerBatchIds.size<2;
  byId<HTMLButtonElement>('deleteLayer').disabled=!documentReady||root.isLayerLocked(selectedLayer.id)||!rows.some(layer=>layer.id!==selectedLayer.id&&layer.baseColor!=='white');
  byId<HTMLButtonElement>('layerBatchDelete').disabled=!documentReady||!layerBatchIds.size||[...layerBatchIds].some(id=>root.isLayerLocked(id))||!rows.some(layer=>!layerBatchIds.has(layer.id)&&layer.baseColor!=='white');
  byId<HTMLButtonElement>('layerGroupSelected').disabled=!hasLayer||selectedLayer.baseColor==='white';
  byId<HTMLButtonElement>('layerBatchGroup').disabled=!documentReady||!layerBatchIds.size;
  byId<HTMLButtonElement>('layerBatchDestination').disabled=!documentReady||!layerBatchIds.size||!root.layerGroups.length;
  byId<HTMLButtonElement>('layerDestination').disabled=!documentReady||!root.layerGroups.length||root.isLayerPositionLocked(selectedLayer.id)||selectedLayer.baseColor==='white';
  for(const id of ['layerBatchShow','layerBatchHide','layerBatchLock','layerBatchUnlock']){
    byId<HTMLButtonElement>(id).disabled=!documentReady||!layerBatchIds.size;
  }
  const query=byId<HTMLInputElement>('layerSearch').value.trim().toLocaleLowerCase();
  const tagFilter=byId<HTMLSelectElement>('layerTagFilter').value;
  const kindFilter=byId<HTMLSelectElement>('layerKindFilter').value;
  const filtering=!!(query||tagFilter||kindFilter);
  const matches=(layer:typeof selectedLayer)=>
    (!tagFilter||(layer.colorTag??'none')===tagFilter)&&
    (!kindFilter||kindFilter===(layer.baseColor==='white'?'background':layer.kind))&&layer.name.toLocaleLowerCase().includes(query);
  if(filtering){
    const hidden=!matches(selectedLayer);
    if(hidden){
      byId<HTMLButtonElement>('deleteLayer').disabled=true;
      byId<HTMLButtonElement>('duplicateLayer').disabled=true;
    }
    if(hidden||(!clip&&root.availableClippingSource(selectedLayer.id)&&!matches(root.availableClippingSource(selectedLayer.id)!)))clipControl.disabled=true;
  }
  const tagField=byId<HTMLSelectElement>('selectedLayerTag');
  byId<HTMLInputElement>('excludeInk').checked=!!selectedLayer.fillInk?.excluded;
  byId<HTMLInputElement>('excludeInk').disabled=!hasLayer;
  tagField.value=selectedLayer.colorTag??'';
  tagField.disabled=!hasLayer;
  clearLayerOpacityPreview();
  const opacity=byId<HTMLInputElement>('layerOpacity');
  opacity.value=String(Math.round(selectedLayer.opacity*100));
  opacity.disabled=!hasLayer;
  byId('layerOpacityValue').textContent=opacity.value+'%';
  const nameField=byId<HTMLInputElement>('selectedLayerName');
  // Keep the original edit target while focus remains in the input.
  // Switching selected layers must not silently redirect a pending rename.
  if(document.activeElement!==nameField){
    nameField.value=selectedName;
    nameField.dataset.layerId=selectedLayer.id;
  }
  nameField.disabled=!hasLayer;
  const selectedIndex=rows.findIndex(layer=>layer.id===selectedLayer.id);
  const sameParent=(a:LayerId,b:LayerId)=>root.groupsForLayer(a).at(-1)?.id===root.groupsForLayer(b).at(-1)?.id;
  const blendChoice=byId<HTMLSelectElement>('layerBlendChoice');
  const blendButton=byId<HTMLButtonElement>('layerBlendMode');
  blendButton.disabled=!hasLayer||selectedLayer.baseColor==='white';
  const blendName=layerBlendNames[selectedLayer.blend?.mode??'normal'];
  blendChoice.disabled=blendButton.disabled||root.isLayerLocked(selectedLayer.id);
  blendChoice.value=selectedLayer.blend?.mode??'normal';
  blendButton.setAttribute('aria-label','合成モード '+blendName);
  blendButton.textContent=blendName;blendButton.disabled=blendChoice.disabled;
  if(activeBlend?.dialog.open&&(!documentReady||activeBlend.drawing!==surface||activeBlend.id!==selectedLayer.id))activeBlend.dialog.close('cancel');
  const canMove=hasLayer&&!layerBatchMode&&!filtering&&!root.isLayerPositionLocked(selectedLayer.id)&&selectedLayer.baseColor!=='white';
  for(const direction of [-1,1] as const){
    const id=direction===1?'layerBatchUp':'layerBatchDown';
    const selected=rows.filter(layer=>layerBatchIds.has(layer.id));
    const movable=selected.length>0&&selected.every(layer=>!root.isLayerPositionLocked(layer.id)&&layer.baseColor!=='white');
    const hasRoom=rows.some((layer,index)=>{
      const adjacent=rows[index-direction];
      return layerBatchIds.has(layer.id)&&adjacent&&!layerBatchIds.has(adjacent.id)&&adjacent.baseColor!=='white'&&sameParent(layer.id,adjacent.id);
    });
    byId<HTMLButtonElement>(id).disabled=!documentReady||filtering||!movable||!hasRoom;
  }
  const previous=rows[selectedIndex-1],next=rows[selectedIndex+1];
  byId<HTMLButtonElement>('moveLayerUp').disabled=!canMove||!previous||previous.baseColor==='white'||!sameParent(selectedLayer.id,previous.id);
  byId<HTMLButtonElement>('moveLayerDown').disabled=!canMove||!next||next.baseColor==='white'||!sameParent(selectedLayer.id,next.id);
  const nextLayerListKey=layerListSignature({
    documentId:root.documentId,
    selectedId:selectedLayer.id,documentReady,
    batchMode:layerBatchMode,batchIds:[...layerBatchIds].sort(),
    collapsedGroups:[...collapsedLayerGroups].sort(),
    query,tagFilter,kindFilter,
    groups:root.layerGroups.map(group=>[group.id,group.name,group.members,group.visible,group.locked,group.compositing]),
    rows:rows.map(layer=>[
      layer.id,layer.name,layer.kind,layer.baseColor,layer.visible,layer.locked,
      layer.contentLocked,layer.positionLocked,layer.alphaLocked,layer.colorTag,
      layer.opacity,layer.vectorMask?.enabled,layer.vectorMask?.shape,layer.vectorMask?.linked,
      layer.deformation?.enabled,layer.deformation?.mode,!!layer.blend?.effect,
      layer.imageLink?.kind,layer.imageLink?.kind==='linked'?layer.imageLink.fileKey:undefined,
      layer.imageLink?.kind==='instance'?layer.imageLink.sourceId:undefined,layer.imageLink?.digest,
      layer.blend?.mode,layer.clipSourceId,
      root.isLayerVisible(layer.id),root.isLayerLocked(layer.id),
      root.isLayerContentLocked(layer.id),root.isLayerPositionLocked(layer.id),
      root.groupsForLayer(layer.id).map(group=>group.id),
    ]),
  });
  // Ink-only revisions keep the same layer metadata; avoid allocating hundreds
  // of buttons and destroying touch/focus state after every completed brush stroke.
  if(previousLayerListDocument!==controller.document||previousLayerListKey!==nextLayerListKey){
    previousLayerListDocument=controller.document;previousLayerListKey=nextLayerListKey;
  for(const id of ['layerList','layerPageList']){
    const list=byId<HTMLDivElement>(id);
    const focused=document.activeElement;
    const focusedRow=focused instanceof HTMLButtonElement&&list.contains(focused)?focused.dataset.layerId:null;
    const matching=id==='layerPageList'?rows.filter(matches):rows;
    if(id==='layerPageList'){
      byId('layerPageSelected').textContent=selectedName+(matching.includes(selectedLayer)?'':'（絞り込みで一覧に表示されていません）');
    }
    const seenGroups=new Set<LayerId>();
    const entries:HTMLElement[]=[];
    if(id==='layerPageList'&&kindFilter==='group'){
      for(const layer of rows){
        if(tagFilter&&(layer.colorTag??'none')!==tagFilter)continue;
        for(const [depth,group] of root.groupsForLayer(layer.id).entries()){
          if(seenGroups.has(group.id)||!group.name.toLocaleLowerCase().includes(query))continue;
          seenGroups.add(group.id);entries.push(groupLayerRow(group,depth));
        }
      }
    }
    for(const layer of matching){
      const groups=root.groupsForLayer(layer.id);
      if(id==='layerPageList'){
        for(const [depth,group] of groups.entries()){
          if(!seenGroups.has(group.id)){
            entries.push(groupLayerRow(group,depth));
            seenGroups.add(group.id);
          }
          if(!filtering&&collapsedLayerGroups.has(group.id))break;
        }
        if(!filtering&&groups.some(group=>collapsedLayerGroups.has(group.id)))continue;
      }
      const selected=layer.id===controller.selectedLayerId,row=document.createElement('button'),name=document.createElement('span'),state=document.createElement('span');
      const batchRow=id==='layerPageList'&&layerBatchMode;
      const batchSelected=batchRow&&layerBatchIds.has(layer.id);
      const effectiveLocked=root.isLayerLocked(layer.id),effectiveVisible=root.isLayerVisible(layer.id);
      row.type='button';row.className='layer-row';row.dataset.layerId=layer.id;
      row.setAttribute('aria-pressed',String(batchRow?batchSelected:selected));row.setAttribute('aria-label',layer.name+(batchRow?(batchSelected?'、まとめて操作する対象':''):(selected?'、選択中':'')));
      name.className='layer-name';name.textContent=layer.name;
      if(layer.colorTag){
        row.dataset.colorTag=layer.colorTag;
        row.setAttribute('aria-label',(row.getAttribute('aria-label')??layer.name)+'、'+layerTagNames[layer.colorTag]+'タグ');
      }
      state.className='layer-state';state.textContent=[batchSelected?'操作対象':'',selected?'描画先':'',effectiveLocked?'全体ロック中':'',layer.contentLocked?'内容ロック中':'',layer.positionLocked?'位置ロック中':'',layer.alphaLocked?'不透明度ロック中':'',...layerEditingStates(layer),layer.blend?.effect?'色の効果':'',layer.clipSourceId?(root.clippingSource(layer.id)?'クリップ中':'クリップ元なし'):'',effectiveVisible?'':'非表示'].filter(Boolean).join('・');
      const thumb=document.createElement('span'),preview=document.createElement('canvas');
      thumb.className='layer-preview';
      preview.width=preview.height=96;
      preview.dataset.thumbnailLayer=layer.id;
      const location=document.createElement('span');location.className='layer-preview-position';location.hidden=true;
      location.append(document.createElement('i'));thumb.append(preview,location);
      if(layer.vectorMask){
        const mask=document.createElement('canvas');mask.width=mask.height=48;mask.className='layer-mask-mini';
        drawMaskPreview(mask,layer.vectorMask,root.width,root.height,'grayscale');
        thumb.append(mask);
        state.textContent+=(state.textContent?'・':'')+(layer.vectorMask.enabled?'マスク有効':'マスク停止');
      }
      thumb.setAttribute('aria-hidden','true');
      const description=document.createElement('span');description.className='layer-description';description.append(name);
      if(effectiveLocked||layer.contentLocked||layer.positionLocked||layer.alphaLocked){
        const locked=document.createElement('span');locked.className='layer-lock-indicator';locked.innerHTML=icon('lock');description.append(locked);
      }
      const rename=document.createElement('button');
      rename.type='button';rename.className='layer-inline-name';rename.append(description);
      rename.title=layer.name+'の名前を変更';
      rename.disabled=!documentReady||(selected&&(layer.baseColor==='white'||effectiveLocked));
      rename.onclick=()=>{
        if(batchRow){row.click();return;}
        if(!selected){row.click();return;}
        const liveList=byId(id),liveRow=liveList.querySelector<HTMLButtonElement>(`[data-layer-id="${layer.id}"]`);
        const liveButton=liveRow?.parentElement?.querySelector<HTMLButtonElement>('.layer-inline-name');
        if(!liveButton||liveButton.disabled)return;
        const field=document.createElement('input');
        field.type='text';field.className='layer-inline-name';field.value=layer.name;field.maxLength=4096;
        field.setAttribute('aria-label','レイヤー名');
        let done=false;
        const finish=(save:boolean)=>{
          if(done)return;done=true;
          const value=field.value.trim();
          field.replaceWith(liveButton);
          if(save&&value&&value!==layer.name)
            void renameLayerSafely(layer.id,value);
        };
        field.onkeydown=event=>{
          if(event.key!=='Enter'&&event.key!=='Escape')return;
          event.preventDefault();event.stopPropagation();finish(event.key==='Enter');
          liveList.querySelector(`[data-layer-id="${layer.id}"]`)?.parentElement?.querySelector<HTMLButtonElement>('.layer-inline-name')?.focus();
        };
        field.onblur=()=>finish(true);
        liveButton.replaceWith(field);field.focus();field.select();
      };
      if(batchRow)rename.disabled=false;
      row.append(thumb);
      if(state.textContent){
        row.title=state.textContent;
        row.setAttribute('aria-label',(row.getAttribute('aria-label')??layer.name)+'、'+state.textContent.replaceAll('・','、'));
      }
      row.onclick=async event=>{
        if(surface?.paintPending){
          const drawing=surface;
          try{await drawing.settlePaint();}catch(error){showStorageError(error);return;}
          if(surface!==drawing||!controller.document.root.hasLayer(layer.id))return;
        }
        if(batchRow){
          selectLayerForBatch(layer.id,matching,event.shiftKey);
          return;
        }
        if(layer.baseColor==='white'&&layer.visible&&!layer.locked){
          void materializeAndSelectWhiteLayer(layer.id).catch(showStorageError);
          return;
        }
        try{controller.selectLayer(layer.id);if(!qaMode)void persistence.selectWorkLayer(layer.id).catch(showStorageError);renderLayers();byId('status').textContent=layer.name+(root.isLayerContentLocked(layer.id)?'を選びました。内容はロック中です。':effectiveVisible?'を選びました。':'を選びました。描くにはレイヤーを表示してください。');updateHistoryButtons();updateQa();}
        catch{byId('status').textContent='そのレイヤーを選択できませんでした。';}
      };
      const entry=document.createElement('div');
      entry.className='layer-entry';
      entry.dataset.clipSource=layer.clipSourceId??'';
      if(id==='layerPageList'&&groups.length)entry.style.marginInlineStart=Math.min(groups.length,8)*10+'px';
      entry.dataset.layerDrop=layer.id;
      const grip=document.createElement('button');
      grip.type='button';grip.className='layer-grip';grip.innerHTML=icon('grip');
      grip.setAttribute('aria-label',layer.name+'の順番を変更');grip.title='ドラッグ、または上下の矢印キーで移動';
      grip.disabled=!documentReady||layerBatchMode||filtering||layer.baseColor==='white'||root.isLayerPositionLocked(layer.id);
      if(!grip.disabled)bindLayerReorder(grip,list,entry,target=>{
        if(target.dataset.groupDrop){
          const group=root.layerGroups.find(group=>group.id===target.dataset.groupDrop);
          return !!group&&!group.members.includes(layer.id)&&!group.locked;
        }
        const id=target.dataset.layerDrop as LayerId;
        return root.hasLayer(id)&&root.getLayer(id).baseColor!=='white'&&sameParent(layer.id,id);
      },target=>{
        if(target.dataset.groupDrop){
          const groupId=target.dataset.groupDrop as LayerId;
          changeLayer('レイヤーをグループに移動しました。',tx=>tx.moveLayersIntoGroup(new Set([layer.id]),groupId));
        }else{
          const index=root.rootLayerIds.indexOf(target.dataset.layerDrop as LayerId);
          changeLayer('レイヤーの順番を変更しました。',tx=>tx.moveRasterLayerTo(layer.id,index));
        }
      },direction=>{
        const neighbor=rows[rows.indexOf(layer)-direction];
        if(!neighbor||neighbor.baseColor==='white'||!sameParent(layer.id,neighbor.id))return;
        changeLayer('レイヤーの順番を変更しました。',tx=>tx.moveRasterLayer(layer.id,direction));
        list.querySelector<HTMLButtonElement>(`[data-layer-drop="${layer.id}"] .layer-grip`)?.focus();
      });
      const visibility=document.createElement('button'),lock=document.createElement('button');
      visibility.type=lock.type='button';
      visibility.innerHTML=icon(effectiveVisible?'eye':'eyeOff');
      visibility.title=layer.visible?'非表示にする':'表示する';
      lock.innerHTML=icon('lock');lock.setAttribute('aria-pressed',String(Boolean(layer.locked)));
      lock.title=layer.locked?'ロックを解除':'ロック';
      lock.disabled=!documentReady||layer.baseColor==='white';
      visibility.setAttribute('aria-label',layer.name+(layer.visible?'を非表示にする':'を表示する'));
      lock.setAttribute('aria-label',layer.name+(layer.locked?'のロックを解除する':'をロックする'));
      visibility.onclick=()=>{
        changeLayer(layer.visible?'レイヤーを非表示にしました。':'レイヤーを表示しました。',tx=>tx.setLayerVisibility(layer.id,!layer.visible));
        list.querySelector<HTMLButtonElement>(`[data-layer-id="${layer.id}"]`)?.parentElement?.querySelector<HTMLButtonElement>('.layer-visibility')?.focus();
      };
      lock.onclick=()=>{
        changeLayer(layer.locked?'レイヤーのロックを解除しました。':'レイヤーをロックしました。',tx=>tx.setLayerLocked(layer.id,!layer.locked));
        list.querySelector<HTMLButtonElement>(`[data-layer-id="${layer.id}"]`)?.parentElement?.querySelector<HTMLButtonElement>('.layer-lock')?.focus();
      };
      visibility.className='layer-visibility';
      lock.className='layer-lock';lock.hidden=!layer.locked;
      const clipButton=document.createElement('button');clipButton.type='button';clipButton.className='layer-row-clip';
      const clipSource=root.clippingSource(layer.id),potential=root.availableClippingSource(layer.id);
      clipButton.hidden=true;clipButton.innerHTML=icon('clip');clipButton.setAttribute('aria-pressed',String(!!layer.clipSourceId));
      clipButton.disabled=!documentReady||batchRow||effectiveLocked||layer.baseColor==='white'||(!layer.clipSourceId&&!potential);
      clipButton.title=layer.clipSourceId?(clipSource?'クリップ元：'+clipSource.name+'（解除）':'クリップ元なし（解除）'):'下の絵にクリップ';
      clipButton.ariaLabel=layer.name+'：'+clipButton.title;
      clipButton.onclick=()=>changeLayer(layer.clipSourceId?'クリッピングを解除しました。':'クリッピングを設定しました。',tx=>tx.setLayerClipping(layer.id,!layer.clipSourceId));
      if(layer.clipSourceId){entry.classList.add('layer-clipped');if(!clipSource)entry.classList.add('layer-clip-missing');}
      const stateIcons=document.createElement('span');stateIcons.className='layer-state-icons';
      for(const item of layerEditingTargets(layer)){
        const mark=document.createElement('span');mark.innerHTML=icon(item.kind==='transform'?'transform':item.kind==='mask'?'mask':'reference');mark.title=item.label;stateIcons.append(mark);
      }
      if(layer.blend?.effect){const mark=document.createElement('span');mark.innerHTML=icon('effects');mark.title='色の効果';stateIcons.append(mark);}
      if(stateIcons.childElementCount&&(!selected||batchRow))description.append(stateIcons);
      const editingTargets=id==='layerPageList'&&selected&&!layerBatchMode?layerEditingTargets(layer):[];
      const editable=id==='layerPageList'&&selected&&!layerBatchMode&&!root.isLayerContentLocked(layer.id)?layer.editable:null;
      if(editingTargets.length||editable){
        const shortcuts=document.createElement('div');shortcuts.className='layer-edit-shortcuts';
        const buttons=editingTargets.map(item=>{
          const edit=document.createElement('button');
          edit.type='button';edit.className='layer-edit-shortcut';edit.innerHTML=icon(item.kind==='transform'?'transform':item.kind==='mask'?'mask':'reference');edit.title=item.label;
          edit.setAttribute('aria-label',layer.name+'の'+item.label+'設定を開く');
          edit.onclick=()=>{
            // Reuse the normal layer selection first. In batch mode these
            // buttons do not exist, so a shortcut never mutates a batch.
            row.click();
            if(controller.selectedLayerId!==layer.id)return;
            const box=item.kind==='mask'?'layersBox':'documentBox';
            if(item.kind==='mask')shellUi.setLayerPage(true);else shellUi.openBox(box);
            const destination=item.kind==='mask'
              ?byId<HTMLDetailsElement>('layerVectorMask')
              :byId(box+'Body').querySelector<HTMLDetailsElement>(
                '[data-edit-panel="'+item.kind+'"]');
            if(!destination){
              byId('status').textContent='この設定を開けませんでした。レイヤーを選んで設定画面から開いてください。';
              return;
            }
            destination.dispatchEvent(new Event('illustro:open-layer-settings'));
            destination.open=true;
            destination.scrollIntoView({block:'nearest'});
            destination.querySelector<HTMLElement>('summary')?.focus({preventScroll:true});
          };
          return edit;
        });
        if(editable){
          const reopen=document.createElement('button'),tool=editable.kind==='text'?'text':'shapes';
          reopen.type='button';reopen.className='layer-edit-shortcut';
          reopen.textContent=tool==='text'?'文字を編集':editable.kind==='gradient'?'グラデーションを編集':'図形を編集';
          reopen.onclick=()=>selectCanvasTool(tool,()=>{
            if(controller.document.root!==root||controller.selectedLayerId!==layer.id)return;
            byId('documentBoxBody').querySelector('[data-tool-panel="'+tool+'"]')?.dispatchEvent(new Event('studio:edit-layer'));
          });
          buttons.unshift(reopen);
        }
        shortcuts.append(...buttons);entry.append(visibility,row,rename,clipButton,lock,grip,shortcuts);
      }else entry.append(visibility,row,rename,clipButton,lock,grip);
      entries.push(entry);
    }
    const scrollTop=(!documentReady||app.inert)?null:list.scrollTop;
    list.replaceChildren(...entries);
    const clipRows=Array.from(list.querySelectorAll<HTMLElement>(':scope > .layer-entry[data-layer-drop]'));
    const byLayer=new Map(clipRows.map(row=>[row.dataset.layerDrop,row]));
    const focus=byLayer.get(selectedLayer.id)?.dataset.clipSource||selectedLayer.id;
    for(const child of clipRows){
      const key=child.dataset.clipSource,base=key&&byLayer.get(key);
      if(!base||child.classList.contains('layer-clip-missing'))continue;
      base.classList.add('clip-base');
      if(key===focus){child.classList.add('clip-focus');base.classList.add('clip-focus');}
      const next=child.nextElementSibling as HTMLElement|null;
      if(next===base)base.classList.add('clip-end');
      if(next===base||next?.dataset.clipSource===key)child.classList.add('clip-link');
      if((child.previousElementSibling as HTMLElement|null)?.dataset.clipSource!==key)child.classList.add('clip-start');
    }
    if(id==='layerPageList'){
      const link=document.getElementById('clipJump')??document.createElement('button');link.id='clipJump';
      if(!link.isConnected)list.before(link);
      const source=root.clippingSource(selectedLayer.id),base=source&&byLayer.get(source.id);
      link.textContent=source?'↓ '+source.name:'';
      link.onclick=()=>base?.scrollIntoView({block:'nearest'});
      const syncLink=()=>{
        const item=base?.getBoundingClientRect(),view=list.getBoundingClientRect();
        link.hidden=!item||!view.height||item.bottom<=view.bottom&&item.top>=view.top;
        const label=source&&item?(item.top<view.top?'↑ ':'↓ ')+source.name:'';
        if(link.textContent!==label)link.textContent=label;
      };
      list.onscroll=syncLink;requestAnimationFrame(syncLink);
    }
    if(focusedRow)list.querySelector<HTMLElement>('[data-layer-id="'+CSS.escape(focusedRow)+'"]')?.focus({preventScroll:true});
    if(scrollTop!==null)list.scrollTop=scrollTop;
    if(!entries.length)list.textContent=filtering&&id==='layerPageList'?'条件に合うレイヤーはありません。絞り込みを解除すると全件表示します。':selectedLayer.implicitRaster?'ひと筆描くとレイヤーができます。':'一致するレイヤーがありません。';
  }
  }
  const limitBatch=document.getElementById('limitBatch');
  if(limitBatch)limitBatch.hidden=true;
  if(layerBatchIds.size){
    const outside=layerBatchIds.size-listedBatch().size;
    if(limitBatch)limitBatch.hidden=!outside;
    if(outside)byId('layerBatchCount').textContent=layerBatchIds.size+'枚を選択（一覧外 '+outside+'枚）';
  }
  scheduleLayerDrawingThumbnail();
  updateContextBar();
  byId('layersBoxSummary').textContent=selectedName;
  byId('documentBoxSummary').textContent=controller.document.root.width+'×'+controller.document.root.height;
};

function updateHistoryButtons(){
  const ready=!!surface&&documentReady,blocked=!ready||geometryBusy||(surface?.inputActive===true&&!historyPending)||!!historyNavigation?.diagnostics.fault;
  const preview=hasDraftPreview(),undo=blocked||(!preview&&!(surface?.canUndo||historyPending)),
    redo=blocked||preview||!(surface?.canRedo||historyPending);
  for(const [id,value] of [['undo',undo],['compactUndo',undo],['redo',redo],['compactRedo',redo]] as const){
    const button=byId<HTMLButtonElement>(id);
    if(button.disabled!==value)button.disabled=value;
    if(preview&&id.toLowerCase().endsWith('undo')&&button.title!=='プレビューを取り消す')button.ariaLabel=button.title='プレビューを取り消す';
  }
  if(preview)return;
  const name=(label:string|null|undefined)=>label==='Brush stroke'?'描画':label==='Add raster layer'?'レイヤーを追加':label;
  const undoLabel=name(controller.document.currentRevision.command?.label);
  const redoLabel=name(controller.document.nextRedoLabel);
  for(const button of historyButtons())if(button.getAttribute('aria-busy')!==String(historyPending))button.setAttribute('aria-busy',String(historyPending));
  for(const id of ['undo','compactUndo']){const title=undoLabel?'元に戻す · '+undoLabel:'元に戻す';if(byId(id).title!==title||byId(id).ariaLabel!==title)byId(id).ariaLabel=byId(id).title=title;}
  for(const id of ['redo','compactRedo']){const title=redoLabel?'やり直す · '+redoLabel:'やり直す';if(byId(id).title!==title||byId(id).ariaLabel!==title)byId(id).ariaLabel=byId(id).title=title;}
}
// Keep public diagnostics synchronous without repeatedly invalidating the DOM.
function publishData(node:HTMLElement,key:string,value:string){
  if(node.dataset[key]!==value)node.dataset[key]=value;
}
function updatePersistenceDisplay(){
  const state=persistenceState,indicator=byId('saveState'),inputPending=historyPending||(surface?.hasUncommittedInput??false);
  if(!state){indicator.textContent='自動保存準備中';return;}
  let message=state.storageError?'保存できません・再試行してください':inputPending||state.protectionPending||state.queueLength>0?'アプリ内に保存中':qaMode?'自動保存済み':documentReady?'アプリ内に保存済み':'作品はまだ開かれていません';
  const retry=document.getElementById('retryWorkSave');if(retry)retry.hidden=!state.storageError;
  const rescue=document.getElementById('rescueWorkSave');if(rescue)rescue.hidden=!state.storageError||!documentReady;
  if(state.storageError&&state.queueLength)message='未保存 '+state.queueLength+'件。再試行または作品ファイルに救出できます。';
  if(indicator.textContent!==message)indicator.textContent=message;
  publishData(indicator,'autosavePending',String(inputPending||state.protectionPending||state.queueLength>0));
  publishData(indicator,'saving',String(state.saving||librarySaving));
  publishData(indicator,'protectedThrough',state.protectedThrough);
  const fileButton=byId('save');
  if(state.saving)fileButton.setAttribute('aria-busy','true');
  else fileButton.removeAttribute('aria-busy');
  const homeSaveState=document.getElementById('ihHomeSaveState');
  if(homeSaveState){
    const pending=inputPending||state.protectionPending||state.queueLength>0;
    homeSaveState.hidden=!documentReady||(!pending&&!state.storageError);
    homeSaveState.textContent=state.storageError?'保存できませんでした。開いているキャンバスに戻り、保存を再試行してください。':'作品を安全に保存しています。完了するまではこのページを閉じないでください。';
  }
  byId<HTMLButtonElement>('recover').disabled=!recoveryCandidates.some(candidate=>BigInt(candidate.protectedThrough)>0n);
}


if(qaMode){document.addEventListener('pointerdown',e=>{const canvas=byId<HTMLCanvasElement>('canvas'),target=e.target instanceof HTMLElement?e.target:null;canvas.dataset.lastPointerTarget=target?.id||target?.tagName.toLowerCase()||'unknown';canvas.dataset.lastPointerType=e.pointerType;canvas.dataset.lastPointerX=String(Math.round(e.clientX));canvas.dataset.lastPointerY=String(Math.round(e.clientY));queueMicrotask(updateQa);},{capture:true});}
const updateQa=()=>{
  const canvas=byId<HTMLCanvasElement>('canvas'),selected=controller.selectedLayer;
  publishData(canvas,'commit',import.meta.env.VITE_COMMIT_SHA??'unknown');
  publishData(canvas,'documentId',controller.document.root.documentId);
  publishData(canvas,'documentName',controller.document.root.name);
  publishData(canvas,'documentDpi',String(controller.document.root.metadata.dpi??72));
  publishData(canvas,'documentWidth',String(controller.document.root.width));
  publishData(canvas,'documentHeight',String(controller.document.root.height));
  publishData(canvas,'backend',surface?.backend??'');
  publishData(canvas,'view',JSON.stringify(surface?.viewState??null));
  publishData(canvas,'committedStrokes',String(controller.committedStrokeCount));
  publishData(canvas,'revisionId',controller.document.head);
  publishData(canvas,'dirtyTiles',String(controller.lastCommit?.dirtyTileCount??0));

  publishData(canvas,'layerCount',String(controller.document.root.rootLayerIds.length));
  publishData(canvas,'selectedLayerId',controller.selectedLayerId);
  publishData(canvas,'selectedLayerName',selected.name);

  publishData(canvas,'canUndo',String(surface?.canUndo??controller.canUndo));
  publishData(canvas,'canRedo',String(surface?.canRedo??controller.canRedo));
  publishData(canvas,'historyBusy',String(historyPending||surface?.busy===true));
  publishData(canvas,'historyPatchHits',String(surface?.historyPatchHits??0));
  publishData(canvas,'historyReplayFallbacks',String(surface?.historyReplayFallbacks??0));
  publishData(canvas,'selectedTool',selectedTool);
  publishData(canvas,'selectedPresetId',surface?.brushId??'未選択');
  publishData(canvas,'selectedBlend',surface?.blendMode??'normal');
  publishData(canvas,'eraserStrokes',String(controller.committedEraserStrokeCount));
  if(!qaMode)return;
  const data={display:surface?.displayDiagnostics??null,milestone:m09Mode?'M09':m08Mode?'M08':'M07',commit:(import.meta.env.VITE_COMMIT_SHA??'unknown'),backend:surface?.backend??'未取得',backendSelection:surface?.backendSelection??null,initializationError:surface?.initializationError??null,viewport:`${innerWidth}x${innerHeight}`,userAgent:navigator.userAgent,
    selectedTool,selectedPresetId:surface?.brushId??'未選択',selectedPresetName:surface?.brushName??'未選択',blendMode:surface?.blendMode??'normal',eraserType:surface?.eraserType,size:surface?.brushSize??0,
    layerCount:controller.layers.length,selectedLayerId:controller.selectedLayerId,selectedLayerName:selected.name,currentRevision:controller.document.head,canUndo:surface?.canUndo??controller.canUndo,canRedo:surface?.canRedo??controller.canRedo,
    seamlessCopyCount:controller.document.currentRevision.command?.operations.filter(op=>op.parameters.seamlessCopy===true).length??0,undoCount,redoCount,blockedHistoryGhostClicks,eraserCommittedStrokeCount:controller.committedEraserStrokeCount,totalStrokeCount:controller.committedStrokeCount,committedStrokeCount:controller.committedStrokeCount,historyPatchHits:surface?.historyPatchHits??0,historyReplayFallbacks:surface?.historyReplayFallbacks??0,rendererDesynchronized:surface?.rendererDesynchronized??false,rendererAlpha:surface?.rendererAlpha??false,rendererPremultipliedAlpha:surface?.rendererPremultipliedAlpha??false,rendererArtworkAlpha:surface?.rendererArtworkAlpha??false,presentationOpaque:surface?.presentationOpaque??false,presentationMode:surface?.presentationMode??'未取得',presentationAlpha:surface?.presentationAlpha??null,presentationDesynchronized:surface?.presentationDesynchronized??null,presentationFrames:surface?.presentationFrames??0,presentationLastAt:surface?.presentationLastAt??0,projectionRestoreMs:surface?.projectionRestoreMs??0,projectionRestoreMode:surface?.projectionRestoreMode??'none',projectionCacheRevision:surface?.projectionCacheRevision??null,browserPredictionSamples:surface?.browserPredictionSamples??0,
    lastInputTarget:canvas.dataset.lastPointerTarget??'まだ入力なし',lastInputType:canvas.dataset.lastPointerType??'—',lastInputPoint:canvas.dataset.lastPointerX&&canvas.dataset.lastPointerY?`${canvas.dataset.lastPointerX},${canvas.dataset.lastPointerY}`:'—',
    activeElement:document.activeElement instanceof HTMLElement?(document.activeElement.id||document.activeElement.tagName.toLowerCase()):'unknown',workspaceOpen:!workspace.inert,workspaceDisplay:getComputedStyle(workspace).display,
    visualViewport:window.visualViewport?{width:Math.round(window.visualViewport.width),height:Math.round(window.visualViewport.height),offsetTop:Math.round(window.visualViewport.offsetTop),offsetLeft:Math.round(window.visualViewport.offsetLeft),scale:window.visualViewport.scale}:null,
    export:{last:lastExport,error:exportError,busy:exportBusy,count:exportCount},layers:controller.layers.map(layer=>({id:layer.id,surfaceId:layer.surface.descriptor.surfaceId,name:layer.name,committedStrokes:controller.strokeCountForLayer(layer.id)})),documentId:controller.document.root.documentId,documentMetadata:controller.document.root.metadata,writerEpoch:controller.document.writerEpochId,commitSequence:controller.document.commitSequence.toString(),persistence:persistenceState,autosaveCheckpoint:{operationInterval:CHECKPOINT_OPERATION_INTERVAL,idleMs:CHECKPOINT_IDLE_MS,opsSinceLast:checkpointOpsSinceLast,fullSeedPending:checkpointNeedsFullSeed,lastCheckpointAt,cancelled:checkpointCancelled,errors:checkpointErrors},qaStartedAt};
  byId('qaAuto').textContent=JSON.stringify(data,null,2);
};
byId<HTMLInputElement>('layerSearch').oninput=renderLayers;
byId<HTMLSelectElement>('layerCompList').onchange=()=>{
  stopLayerCompComparison();
  loadLayerCompFields();
  renderLayerComps();
};
byId<HTMLButtonElement>('layerCompCompare').onclick=()=>{
  const comp=selectedLayerComp(),drawing=surface;
  if(!comp||!drawing||drawing.busy||geometryBusy||historyPending)return;
  if(layerCompComparison)stopLayerCompComparison();
  else{
    drawing.setSoloLayer(null);
    drawing.setLayerCompPreview(comp);
    layerCompComparison={surface:drawing,id:comp.id};
  }
  renderLayers();
};
byId<HTMLButtonElement>('layerCompSave').onclick=()=>saveLayerComp();
byId<HTMLButtonElement>('layerCompUpdate').onclick=()=>{
  const comp=selectedLayerComp();
  if(comp)saveLayerComp(comp);
};
byId<HTMLButtonElement>('layerCompApply').onclick=()=>{
  const comp=selectedLayerComp();
  if(!comp)return;
  stopLayerCompComparison();
  changeLayer('表示案を適用しました。',tx=>tx.applyLayerComp(comp.id));
};
byId<HTMLButtonElement>('layerCompDelete').onclick=async()=>{
  const comp=selectedLayerComp();
  if(!comp)return;
  stopLayerCompComparison();
  changeLayer('表示案を削除しました。',tx=>tx.deleteLayerComp(comp.id));
};
byId<HTMLButtonElement>('layerSoloToggle').onclick=()=>{
  if(!surface||!documentReady||geometryBusy||historyPending)return;
  if(surface.busy){
    byId('status').textContent='描画が終わってから単独表示を切り替えてください。';
    return;
  }
  stopLayerCompComparison();
  surface.setSoloLayer(surface.inspectedLayer?null:controller.selectedLayerId);
  renderLayers();
};

function listedBatch(){
  const shown=new Set(Array.from(byId('layerPageList').querySelectorAll<HTMLElement>('[data-layer-id]'),el=>el.dataset.layerId));
  return new Set([...layerBatchIds].filter(id=>shown.has(id)));
}
async function batchTargets(){
  const ids=new Set(layerBatchIds),shown=listedBatch(),doc=controller.document,head=doc.head;
  if(shown.size===ids.size)return ids;
  const choice=await appChoose('選択した'+ids.size+'枚のうち、一覧外に'+(ids.size-shown.size)+'枚あります。',[
    ...(shown.size?[{value:'shown',label:'一覧の'+shown.size+'枚だけ'}]:[]),
    {value:'all',label:'選択した全'+ids.size+'枚'}
  ]);
  if(!choice||controller.document!==doc||doc.head!==head)return new Set<LayerId>();
  return choice==='all'?ids:shown;
}
const batchTransform=document.createElement('button');
batchTransform.id='batchTransform';batchTransform.type='button';batchTransform.textContent='まとめて移動';
const limitBatch=document.createElement('button');
limitBatch.type='button';limitBatch.id='limitBatch';limitBatch.hidden=true;
limitBatch.textContent='一覧内だけに絞る';
limitBatch.onclick=()=>{
  const shown=listedBatch();
  for(const id of layerBatchIds)if(!shown.has(id))layerBatchIds.delete(id);
  layerBatchAnchor=null;renderLayers();
};
byId('layerBatchActions').prepend(limitBatch,batchTransform);
batchTransform.onclick=async()=>{
  if(layerBatchIds.size<2)return;
  if(c06Selection?.active()){
    const doc=controller.document,head=doc.head;
    const target=await appChoose('移動する対象を選んでください。',[
      {value:'layers',label:'選択した'+layerBatchIds.size+'枚全体'},
      {value:'area',label:'描画先の選択範囲だけ'}
    ]);
    if(!target||doc!==controller.document||head!==doc.head)return;
    if(target==='area'){studioCommand('move');return;}
  }
  leaveCanvasTool();reflectRailTool();
  shellUi.openBox('documentBox');
  const host=byId('documentBoxBody');
  host.dataset.activeToolPanel='batchLayout';
  layoutPanel.openGroup();
};
byId<HTMLButtonElement>('layerBatchToggle').onclick=()=>{
  layerBatchMode=!layerBatchMode;
  if(layerBatchMode)byId('layerActionsMenu').dispatchEvent(new Event('illustro:close-layer-settings'));
  layerBatchIds.clear();
  layerBatchAnchor=null;
  renderLayers();
};
byId<HTMLButtonElement>('layerBlendMode').onclick=editLayerBlend;
const blendChoice=byId<HTMLSelectElement>('layerBlendChoice');
blendChoice.replaceChildren(...LAYER_BLEND_MODES.map(mode=>new Option(layerBlendNames[mode],mode)));
blendChoice.onchange=()=>applyLayerBlend(blendChoice.value as LayerBlendMode);
function applyLayerBlend(mode:LayerBlendMode){
  const layer=controller.selectedLayer;
  if(!LAYER_BLEND_MODES.includes(mode)||blendChoice.disabled)return;
  changeLayer('合成モードを'+layerBlendNames[mode]+'に変更しました。',tx=>tx.setLayerBlend(layer.id,{
    ...(layer.blend??{space:'encoded',seed:parseInt(layer.id.slice(-8),16)>>>0}),mode,
  }));
};
byId<HTMLButtonElement>('pickLayerOnCanvas').onclick=()=>pickLayerOnCanvas();
byId<HTMLSelectElement>('vectorMaskShape').onchange=updateVectorMaskControls;
byId<HTMLButtonElement>('vectorMaskFromSelection').onclick=async()=>{
  const drawing=surface,layer=controller.selectedLayer,root=controller.document.root;
  const rect=drawing?.selectedRectangle??null,mode=byId<HTMLSelectElement>('vectorMaskShape').value;
  const selection=c06Selection?.active()??null;
  if(!documentReady||!drawing||layer.implicitRaster||layer.baseColor==='white'||root.isLayerContentLocked(layer.id)||
    !selectionCanCreateMask(mode,rect,selection,root.width,root.height)){
    byId('status').textContent='マスクにする選択範囲がありません。選択を作成してから操作してください。';
    return;
  }
  const mask:LayerMask=mode==='selection'&&selection?selectionAsLayerMask(selection):{
    ...rect!,shape:mode==='ellipse'?'ellipse':'rectangle',density:1,enabled:true,inverted:false,linked:true
  };
  stopMaskEditing();
  changeLayer('選択範囲からマスクを作成しました。',tx=>tx.setVectorLayerMask(layer.id,mask));
};
byId<HTMLButtonElement>('pixelMaskAdd').onclick=()=>startMaskEditing('pixels');
byId<HTMLButtonElement>('maskPathEdit').onclick=()=>startMaskEditing('path');
byId<HTMLButtonElement>('maskPointEdit').onclick=startMaskPointEditing;
byId<HTMLButtonElement>('maskThumbnail').onclick=()=>{
  const mask=controller.selectedLayer.vectorMask;
  if(mask?.shape==='pixels')startMaskEditing('pixels');
  else if(mask?.shape==='path')startMaskPointEditing();
  else if(mask)startMaskEditing('path');
};
byId<HTMLButtonElement>('maskInspectOnly').onclick=()=>inspectSelectedMask('grayscale');
byId<HTMLButtonElement>('maskInspectRed').onclick=()=>inspectSelectedMask('red');
byId<HTMLButtonElement>('doneMaskInspection').onclick=()=>{
  stopMaskInspection();updateVectorMaskControls();
};
byId<HTMLButtonElement>('maskPaintHide').onclick=()=>startMaskEditing('pixels');
byId<HTMLButtonElement>('maskPaintReveal').onclick=()=>startMaskEditing('pixels',true);
byId<HTMLButtonElement>('doneMaskEditing').onclick=()=>{
  stopMaskEditing();updateVectorMaskControls();byId('status').textContent='絵を編集できます。';
};
byId<HTMLInputElement>('vectorMaskEnabled').onchange=event=>modifyVectorMask({enabled:(event.currentTarget as HTMLInputElement).checked});
byId<HTMLInputElement>('maskLinked').onchange=event=>modifyVectorMask({linked:(event.currentTarget as HTMLInputElement).checked});
byId<HTMLInputElement>('vectorMaskInverted').onchange=event=>modifyVectorMask({inverted:(event.currentTarget as HTMLInputElement).checked});
byId<HTMLInputElement>('vectorMaskDensity').onchange=event=>modifyVectorMask({density:Number((event.currentTarget as HTMLInputElement).value)/100});
byId<HTMLButtonElement>('vectorMaskApply').onclick=()=>{void applyVectorMask();};
byId<HTMLButtonElement>('vectorMaskRemove').onclick=()=>{
  stopMaskEditing();
  changeLayer('マスクを外しました。',tx=>tx.setVectorLayerMask(controller.selectedLayerId,null));
};
byId<HTMLButtonElement>('layerClipping').onclick=()=>{
  const layer=controller.selectedLayer;
  changeLayer(layer.clipSourceId?'クリッピングを解除しました。':'クリッピングを設定しました。',tx=>tx.setLayerClipping(layer.id,!layer.clipSourceId));
};
byId<HTMLButtonElement>('layerAlphaLock').onclick=()=>{
  const layer=controller.selectedLayer;
  changeLayer(layer.alphaLocked?'不透明度のロックを解除しました。':'不透明度をロックしました。',tx=>tx.setLayerAlphaLocked(layer.id,!layer.alphaLocked));
};
byId<HTMLButtonElement>('layerFullLock').onclick=()=>{
  const layer=controller.selectedLayer;
  changeLayer(layer.locked?'レイヤーのロックを解除しました。':'レイヤーをロックしました。',tx=>tx.setLayerLocked(layer.id,!layer.locked));
};
byId<HTMLButtonElement>('layerContentLock').onclick=()=>{
  const layer=controller.selectedLayer;
  changeLayer(layer.contentLocked?'内容のロックを解除しました。':'レイヤーの内容をロックしました。',tx=>tx.setLayerContentLocked(layer.id,!layer.contentLocked));
};
byId<HTMLButtonElement>('layerPositionLock').onclick=()=>{
  const layer=controller.selectedLayer;
  changeLayer(layer.positionLocked?'位置ロックを解除しました。':'レイヤーの位置をロックしました。',tx=>tx.setLayerPositionLocked(layer.id,!layer.positionLocked));
};
byId<HTMLButtonElement>('duplicateLayer').onclick=()=>{void createLayerFromPixels('duplicate',new Set([controller.selectedLayerId]));};
byId<HTMLButtonElement>('flattenLayerCopy').onclick=()=>{void createLayerFromPixels('copy',visibleLayerIds());};
byId<HTMLButtonElement>('mergeVisibleLayers').onclick=()=>{void createLayerFromPixels('merge',visibleLayerIds());};
byId<HTMLButtonElement>('layerBatchMerge').onclick=async()=>{const ids=await batchTargets();if(ids.size>=2)void createLayerFromPixels('merge',ids);else if(ids.size)byId('status').textContent='結合には2枚以上必要です。';};
byId<HTMLButtonElement>('mergeLayerDown').onclick=()=>{
  const root=controller.document.root,id=controller.selectedLayerId,lower=root.rootLayerIds[root.rootLayerIds.indexOf(id)-1];
  if(lower)void createLayerFromPixels('merge',new Set([id,lower]));
};
byId<HTMLButtonElement>('deleteLayer').onclick=()=>deleteLayers(new Set([controller.selectedLayerId]));
byId<HTMLButtonElement>('layerBatchDelete').onclick=async()=>deleteLayers(await batchTargets());
byId<HTMLButtonElement>('layerDestination').onclick=()=>{
  const ids=new Set([controller.selectedLayerId]);
  chooseLayerGroupDestination(destination=>changeLayer('レイヤーを移動しました。',tx=>tx.moveLayersIntoGroup(ids,destination)));
};
byId<HTMLButtonElement>('layerBatchDestination').onclick=()=>{
  const ids=new Set(layerBatchIds);
  chooseLayerGroupDestination(destination=>changeLayer('選んだレイヤーを移動しました。',tx=>tx.moveLayersIntoGroup(ids,destination)));
};
async function createLayerGroup(ids:ReadonlySet<LayerId>){
  const artwork=controller.document,root=artwork.root;
  const positions=root.rootLayerIds.flatMap((id,index)=>ids.has(id)?[index]:[]);
  if(!positions.length)return;
  const separated=positions.at(-1)!-positions[0]!+1!==positions.length;
  let count=1;while(root.layerGroups.some(group=>group.name==='グループ '+count))count++;
  const name='グループ '+count;
  changeLayer(separated?'レイヤーを移動してグループにまとめました。':'レイヤーをグループにまとめました。',
    tx=>tx.createLayerGroup(ids,name,separated));
}
byId<HTMLButtonElement>('layerBatchGroup').onclick=()=>void createLayerGroup(new Set(layerBatchIds));
byId<HTMLButtonElement>('layerGroupSelected').onclick=()=>void createLayerGroup(new Set([controller.selectedLayerId]));
byId<HTMLButtonElement>('layerBatchUp').onclick=()=>changeLayer('選んだレイヤーを上に移動しました。',tx=>tx.moveRasterLayers(layerBatchIds,1));
byId<HTMLButtonElement>('layerBatchDown').onclick=()=>changeLayer('選んだレイヤーを下に移動しました。',tx=>tx.moveRasterLayers(layerBatchIds,-1));
byId<HTMLButtonElement>('layerBatchShow').onclick=()=>changeLayerBatch('選んだレイヤーを表示しました。',(tx,id)=>tx.setLayerVisibility(id,true));
byId<HTMLButtonElement>('layerBatchHide').onclick=()=>changeLayerBatch('選んだレイヤーを非表示にしました。',(tx,id)=>tx.setLayerVisibility(id,false));
byId<HTMLButtonElement>('layerBatchLock').onclick=()=>changeLayerBatch('選んだレイヤーをロックしました。',(tx,id)=>tx.setLayerLocked(id,true));
byId<HTMLButtonElement>('layerBatchUnlock').onclick=()=>changeLayerBatch('選んだレイヤーのロックを解除しました。',(tx,id)=>tx.setLayerLocked(id,false));
byId<HTMLSelectElement>('layerKindFilter').onchange=()=>renderLayers();
byId<HTMLSelectElement>('layerTagFilter').onchange=renderLayers;
const layerTagField=byId<HTMLSelectElement>('selectedLayerTag');
byId<HTMLInputElement>('excludeInk').onchange=()=>changeLayer('塗りの境界を変更しました。',tx=>{
 const {width,height}=controller.document.root,layer=controller.selectedLayer;
 return tx.setFillInk(layer.id,{...(layer.fillInk??{width,height,tiles:{}}),excluded:byId<HTMLInputElement>('excludeInk').checked});
});
byId<HTMLInputElement>('brushBoundary').onchange=()=>{
 if(surface?.preset)try{localStorage.setItem('illustro.boundary.'+surface.preset.id,String(byId<HTMLInputElement>('brushBoundary').checked));}catch{}
};
layerTagField.onchange=()=>changeLayer('レイヤーの色タグを変更しました。',tx=>tx.setLayerColorTag(controller.selectedLayerId,parseLayerColorTag(layerTagField.value||null)));
byId<HTMLButtonElement>('moveLayerUp').onclick=()=>changeLayer('レイヤーを一つ上に移動しました。',tx=>tx.moveRasterLayer(controller.selectedLayerId,1));
byId<HTMLButtonElement>('moveLayerDown').onclick=()=>changeLayer('レイヤーを一つ下に移動しました。',tx=>tx.moveRasterLayer(controller.selectedLayerId,-1));
const layerNameField=byId<HTMLInputElement>('selectedLayerName');
layerNameField.onchange=()=>{
  // Preserve the original ID across list redraws and slow stroke commits.
  const id=layerNameField.dataset.layerId as LayerId|undefined;
  if(!id||!controller.document.root.hasLayer(id)){
    byId('status').textContent='名前を変更するレイヤーが見つかりません。';return;
  }
  const name=layerNameField.value.trim(),artwork=controller.document;
  if(!name){
    layerNameField.value=artwork.root.getLayer(id).name;
    byId('status').textContent='レイヤー名を入力してください。';return;
  }
  void renameLayerSafely(id,name).then(saved=>{
    if(artwork!==controller.document||!artwork.root.hasLayer(id))return;
    layerNameField.value=controller.selectedLayerId===id?artwork.root.getLayer(id).name:controller.selectedLayer.name;
    if(controller.selectedLayerId!==id)layerNameField.dataset.layerId=controller.selectedLayerId;
    if(!saved&&artwork.root.getLayer(id).name!==name&&!(byId('status').textContent??'').includes('できません'))
      byId('status').textContent='変更を反映できませんでした。前の操作が終わってからもう一度確定してください。';
  }).catch(error=>{byId('status').textContent='レイヤー名を変更できませんでした。'+String(error);});
};
layerNameField.onkeydown=event=>{
  if(event.key==='Enter'){event.preventDefault();layerNameField.blur();}
  if(event.key==='Escape'){
    event.preventDefault();layerRenameGeneration++;
    const id=layerNameField.dataset.layerId as LayerId|undefined;
    if(id&&controller.document.root.hasLayer(id))
      layerNameField.value=controller.document.root.getLayer(id).name;
    layerNameField.blur();
  }
};
const layerOpacityInput=byId<HTMLInputElement>('layerOpacity');
layerOpacityInput.oninput=()=>{
  byId('layerOpacityValue').textContent=layerOpacityInput.value+'%';
  if(!surface||surface.busy||historyPending||geometryBusy)return;
  opacityPreview={document:controller.document,layerId:controller.selectedLayerId,surface};
  if(opacityPreviewFrame)return;
  opacityPreviewFrame=requestAnimationFrame(()=>{
    opacityPreviewFrame=0;
    const preview=opacityPreview;
    if(!preview||preview.document!==controller.document||preview.surface!==surface||preview.layerId!==controller.selectedLayerId||surface.busy||historyPending||geometryBusy)return;
    surface.setLayerOpacityPreview({layerId:preview.layerId,opacity:Number(layerOpacityInput.value)/100});
  });
};
layerOpacityInput.onchange=()=>{
  const next=Number(layerOpacityInput.value)/100;
  cancelAnimationFrame(opacityPreviewFrame);
  opacityPreviewFrame=0;
  const preview=opacityPreview;
  opacityPreview=null;
  if(preview&&(preview.document!==controller.document||preview.layerId!==controller.selectedLayerId)){
    preview.surface.setLayerOpacityPreview();
    return;
  }
  const current=controller.selectedLayer.opacity;
  changeLayer('レイヤーの不透明度を変更しました。',tx=>tx.setLayerOpacity(controller.selectedLayerId,next));
  if(controller.selectedLayer.opacity===current)preview?.surface.setLayerOpacityPreview();
};
layerOpacityInput.onpointercancel=renderLayers;
layerOpacityInput.onkeydown=event=>{if(event.key==='Escape'){event.preventDefault();renderLayers();}};
renderLayers();

function scheduleProjectionCheckpoint(delay=CHECKPOINT_IDLE_MS){
  if(projectionCheckpointTimer!==null)clearTimeout(projectionCheckpointTimer);
  projectionCheckpointTimer=window.setTimeout(()=>{projectionCheckpointTimer=null;void createProjectionCheckpoint();},Math.max(0,delay));
}
function noteCheckpointOperations(operations:readonly SemanticOperation[]){
  if(operations.some(operation=>operation.kind==='layer.snapshot'&&operation.parameters.replacesRaster))checkpointNeedsFullSeed=true;
  checkpointOperations.push(...operations);checkpointOpsSinceLast+=Math.max(1,operations.length);
  // The verified journal is queued immediately. Only take the optional
  // projection when the target can actually stay current for the readback.
  scheduleProjectionCheckpoint(checkpointOpsSinceLast>=CHECKPOINT_OPERATION_INTERVAL?
    (surface?.hasPendingStrokes?300:0):CHECKPOINT_IDLE_MS);
}
async function createProjectionCheckpoint(){
  if(projectionCheckpointBusy||!surface||!documentReady){if(documentReady)scheduleProjectionCheckpoint(CHECKPOINT_IDLE_MS);return;}
  if(documentActivationPending||workSwitchBusy||byId<HTMLDialogElement>('ihNewDialog')?.open||persistence.state.saving||historyPending||geometryBusy||surface.interacting){scheduleProjectionCheckpoint(CHECKPOINT_IDLE_MS);return;}
  if(!app.inert&&(surface.hasPendingStrokes||surface.deferBackground&&checkpointOpsSinceLast<CHECKPOINT_OPERATION_INTERVAL)){scheduleProjectionCheckpoint(300);return;}
  if(checkpointRevision===controller.document.head&&!checkpointNeedsFullSeed&&!checkpointOperations.length)return;
  const activeSurface=surface,revisionId=controller.document.head,operations=checkpointOperations.slice(),fullSeed=checkpointNeedsFullSeed;projectionCheckpointBusy=true;
  try{
    const delta=await activeSurface.captureProjectionDelta(revisionId,fullSeed?undefined:operations,checkpointRevision);
    if(surface===activeSurface&&controller.document.head===revisionId&&!activeSurface.busy&&await persistence.storeProjectionDelta(delta,true)&&surface===activeSurface){
      checkpointRevision=revisionId;
      if(perfMode)performance.mark('illustro-canvas:checkpoint-ready',{detail:{revisionId}});
      // A second edit may have requested a full seed during the disk write.
      // Keep that request and its dirty records until the new head is durable.
      if(controller.document.head!==revisionId){checkpointNeedsFullSeed=true;return;}
      checkpointOperations.splice(0,operations.length);checkpointOpsSinceLast=checkpointOperations.length;checkpointNeedsFullSeed=false;lastCheckpointAt=Date.now();
      thumbnailRepairSkipped.delete(controller.document.root.documentId+':'+revisionId);
      if(app.inert)scheduleThumbnailRepair(100);
    }
  }catch(error){const message=error instanceof Error?error.message:String(error);if(surface!==activeSurface||message.includes('stale'))checkpointCancelled++;else{
    if(message==='Projection checkpoint needs a full seed'){checkpointNeedsFullSeed=true;checkpointRevision=undefined;}
    checkpointErrors.push({at:new Date().toISOString(),message});if(checkpointErrors.length>12)checkpointErrors.shift();
  }}finally{
    projectionCheckpointBusy=false;
    if(surface===activeSurface&&(controller.document.head!==revisionId||checkpointOperations.length||checkpointNeedsFullSeed))scheduleProjectionCheckpoint(CHECKPOINT_IDLE_MS);
    updateQa();
  }
}
function resetCheckpointTracking(){checkpointRevision=undefined;checkpointOperations=[];checkpointOpsSinceLast=0;checkpointNeedsFullSeed=true;lastCheckpointAt=null;if(projectionCheckpointTimer!==null){clearTimeout(projectionCheckpointTimer);projectionCheckpointTimer=null;}}
function queueLatestCommit(){
  const handoff=controller.lastPersistenceHandoff;if(!handoff||handoff.resultRevisionId===lastQueuedRevision)return;lastQueuedRevision=handoff.resultRevisionId;
  inputFreezeTrace?.mark('save-prepare:start');persistence.noteCommit(controller.document,handoff);inputFreezeTrace?.mark('save-prepare:end');if(controller.document.head!==handoff.resultRevisionId)persistence.noteNavigation(controller.document);const revision=controller.document.revision(handoff.resultRevisionId),operations=revision.command?.operations??[];noteCheckpointOperations(operations);
  timeline?.record(controller.document,revision.id);
  if(operations.some(operation=>operation.kind==='brush.stroke'))activeMacroService?.recordArtwork(()=>{
    const brushes=operations.filter(operation=>operation.kind==='brush.stroke');
    if(brushes.some(operation=>operation.targetEntityIds[0]!==brushes[0]?.targetEntityIds[0]))return null;
    return {kind:'stroke',records:brushes.map(operation=>operation.parameters.strokeRecord as StrokeRecord)};
  });
}
let strokePanelFrame=0,strokeListChanged=false;
function refreshStrokePanels(drawing:BrushSurface){
  const commit=controller.document.currentRevision.command;
  strokeListChanged||=commit?.label!=='Brush stroke'||!commit.operations.length||commit.operations.some(op=>op.kind!=='brush.stroke');
  if(strokePanelFrame)return;
  strokePanelFrame=requestAnimationFrame(()=>{
    const changed=strokeListChanged;strokeListChanged=false;strokePanelFrame=0;
    if(surface!==drawing||!documentReady)return;
    const command=controller.document.currentRevision.command;
    // A pure paint commit cannot change layer properties. Layer creation,
    // including the first implicit layer, still takes the full update path.
    if(!changed&&previousLayerListDocument===controller.document&&command?.label==='Brush stroke'&&
       command.operations.length&&command.operations.every(op=>op.kind==='brush.stroke')){
      if(wetResult&&!reuseWet(controller.document,controller.selectedLayer.id))wetResult=null;
      scheduleLayerDrawingThumbnail();
    }else renderLayers();
  });
}
function makeSurface(backendOverride:'webgl2'|'webgpu'|null=null,documentController=controller){const drawing=new BrushSurface(byId('canvas'),documentController,text=>{inputFreezeTrace?.mark('status-write',{value:text});byId('status').textContent=text;},()=>{if(surface!==drawing)return;inputFreezeTrace?.mark('committed-ui:start');queueLatestCommit();refreshStrokePanels(drawing);updateHistoryButtons();if(drawing.hasPendingStrokes)scheduleQaRefresh();else updateQa();inputFreezeTrace?.mark('committed-ui:end');fillPanel?.afterStroke();},reason=>{if(surface!==drawing)return;if(reason==='view'||reason==='view-command'){updateViewControls();redrawCrop();scheduleViewSave(drawing);}else updatePersistenceDisplay();if(reason==='view'){scheduleQaRefresh();return;}updateHistoryButtons();if(drawing.hasPendingStrokes)scheduleQaRefresh();else updateQa();},backendOverride,(rgba,phase,point)=>{
 if(phase==='cancel'){byId('colorSampleLoupe').hidden=true;foreground.cancel();if(releasedColorHold||(!holdingColorKey&&selectedTool==='eyedropper'))restoreDrawingTool();return;}
 if(!rgba||rgba.length<4||rgba[3]===0){if(phase==='commit'){foreground.cancel();byId('status').textContent='透明な場所からは色を取得できません。';if(!holdingColorKey&&selectedTool==='eyedropper')restoreDrawingTool();}return;}
 const alpha=(rgba[3]??0)/255,fromComposite=(byId<HTMLSelectElement>('colorSampleSource').value==='composite');
 const channels=rgba.slice(0,3).map(v=>Math.min(1,Math.max(0,v/255)));
 // Composite surfaces store premultiplied alpha; restore the displayed RGB at translucent edges.
 const color=rgb(...(fromComposite&&alpha>0&&alpha<1?channels.map(v=>Math.min(1,v/alpha)):channels) as [number,number,number]);
 if(phase==='preview'){
  foreground.begin();foreground.preview(color);
 }
 else{byId('colorSampleLoupe').hidden=true;foreground.begin();foreground.commit(color);byId('status').textContent='キャンバスから '+hex(foreground.current)+' を取得しました。';if(!holdingColorKey&&selectedTool==='eyedropper')restoreDrawingTool();}
 });
 drawing.onPainted=(id,c)=>{if(drawing===surface){painted(id);foreground.used(rgb(c[0]!,c[1]!,c[2]!));}};
 drawing.onStrokeComparison=strokeComparisonListener;
 drawing.brushBlockedReason=()=>activeCanvasTool==='smartFill'
   ?'塗りの操作中です。塗り方を選ぶか、線を描くには「描く」に戻ってください。':null;
 drawing.onDrawingLayerNeeded=()=>{
   if(surface!==drawing||!documentReady||activeCanvasTool||document.querySelector('dialog[open]'))return;
   const doc=controller.document,head=doc.head,layer=controller.selectedLayerId;
   void appChoose('このレイヤーには直接描けません。元の内容を残して描きますか？',[
     {value:'add',label:'上に描画レイヤーを追加'},
   ]).then(choice=>{
     if(choice!=='add'||surface!==drawing||!documentReady||controller.document!==doc||
       doc.head!==head||controller.selectedLayerId!==layer||activeCanvasTool)return;
     byId('addLayer').click();
   }).catch(studioFailure);
 };
 drawing.onInputInterrupted=reason=>{
   if(surface===drawing&&documentReady)recordInputInterruption(documentController.document.root.name,true,reason);
 };
 drawing.correctionHold=()=>strokeCorrection?.hold()??null;
 drawing.eraserPreset=()=>{
  const active=drawing.preset;if(active?.blend==='erase')return active;
  const eraser=brushDrafts.get(lastEraserPresetId)??drawing.brushes.find(brush=>brush.id===lastEraserPresetId);
  return eraser?.blend==='erase'?(inputPreferences.eraserSizeLink&&active?{...eraser,size:active.size}:eraser):null;
 };
 drawing.selectionMask=()=>surface===drawing?c06Selection?.active()??null:null;
 drawing.selectionPending=()=>surface===drawing?(c06Selection?.isPending()??false):false;
 applyInputPreferences(drawing);
 drawing.onLayerPickShortcut=point=>{if(surface===drawing&&documentReady)pickLayerOnCanvas(point);};
 drawing.onSelectionChanged=()=>{if(surface===drawing){
    refreshSelectionControls();updateVectorMaskControls();
    if(documentReady)void persistence.updateSelection(drawing.selectedRectangle).catch(error=>{
      byId('status').textContent='選択範囲の保護に失敗しました。'+(error instanceof Error?error.message:'');
    });
  }};
 drawing.setGuideSettings(guidePreferences);
 drawing.setArtworkGuides(documentController.document.root.artworkGuides);
 drawing.setSymmetry(symmetrySettings);
 drawing.setCommonStabilization(commonStabilization);
 drawing.setPressureCalibration(devicePressureSensitivity);
 return drawing;
}
function applyInputPreferences(drawing:BrushSurface){
 drawing.paintBehind=inputPreferences.paintBehind;drawing.fingerDrawing=inputPreferences.finger;drawing.palmGuard=inputPreferences.palmGuard;drawing.barrelErases=inputPreferences.penBarrelErase;
 drawing.setRotationSnap(inputPreferences.rotationSnap);
 drawing.setPressureRange(pressureRange);
 drawing.setPointerRoles(readPointerRoles());
 drawing.setPointerButtons(readPointerButtons());
 drawing.onPointerButton=action=>{
   if(surface!==drawing||!documentReady)return;
   if(action==='fit'){drawing.fitView();return;}
   if(action==='toggle-pan'){byId('panView').click();return;}
   if(action==='toggle-eraser'){byId('switchDrawingTool').click();return;}
   (byId<HTMLButtonElement>(action==='redo'?'redo':'undo')).click();
 };
}
surface=makeSurface();
function updateViewControls(){const state=surface?.viewState;if(!state)return;
  const zoom=byId<HTMLInputElement>('zoomPercent'),zoomValue=String(Math.round(state.zoom*1000)/10);if(zoom.value!==zoomValue)zoom.value=zoomValue;
  const badge=document.getElementById('studioZoom');
  if(badge&&badge.lastElementChild&&badge.lastElementChild.textContent!==zoomValue+'%'){
    badge.lastElementChild.textContent=zoomValue+'%';
    badge.ariaLabel='表示倍率と回転　'+zoomValue+'%';
  }
  const angle=byId<HTMLInputElement>('angleDegree'),angleValue=String(Math.round(state.rotation*180/Math.PI*10)/10);if(angle.value!==angleValue)angle.value=angleValue;
  for(const [id,on] of [['flipH',state.flipX],['flipV',state.flipY]] as const){const button=byId<HTMLButtonElement>(id),value=String(on);if(button.getAttribute('aria-pressed')!==value)button.setAttribute('aria-pressed',value);}
  const tile=byId<HTMLInputElement>('seamless');if(tile)tile.checked=state.seamless;
  const count=byId<HTMLSelectElement>('seamlessCount');count.disabled=!state.seamless;count.value=String(state.repeatRadius);
  updatePixelGrid();
  c06Selection?.updateView();
}
let viewSaveTimer:number|undefined;
let viewSaveRequest:{documentId:string;view:NonNullable<BrushSurface['viewState']>}|null=null;
function persistCanvasView(){
 const request=viewSaveRequest;
 if(!request)return;
 viewSaveRequest=null;
 try{
  const key='illustro.canvas-views.v1';
  const stored=JSON.parse(localStorage.getItem(key)??'[]') as unknown;
  const entries=Array.isArray(stored)?stored.filter(item=>item?.documentId!==request.documentId):[];
  localStorage.setItem(key,JSON.stringify([request,...entries].slice(0,100)));
 }catch{}
}
function scheduleViewSave(drawing:BrushSurface){
 if(qaMode||!documentReady||documentActivationPending||drawing!==surface||!drawing.viewState)return;
 viewSaveRequest={documentId:controller.document.root.documentId,view:drawing.viewState};
 clearTimeout(viewSaveTimer);
 viewSaveTimer=window.setTimeout(persistCanvasView,450);
}
window.addEventListener('pagehide',persistCanvasView);
function readCanvasView(documentId:string){
 try{
  const entries=JSON.parse(localStorage.getItem('illustro.canvas-views.v1')??'[]') as unknown;
  if(Array.isArray(entries))return parseSavedCanvasView(entries.find(item=>item?.documentId===documentId)?.view);
 }catch{}
 return null;
}
const gridToggle=byId<HTMLInputElement>('pixelGridToggle');
const gridThreshold=byId<HTMLInputElement>('pixelGridThreshold'),gridColor=byId<HTMLInputElement>('pixelGridColor');
const gridOverlay=byId('pixelGrid'),pixelCoordinates=byId('pixelCoordinates'),gridPage=byId('pixelGridPage');
try{
 const saved=JSON.parse(localStorage.getItem('illustro.pixel-grid.v1')??'null');
 gridToggle.checked=saved?.enabled===true;
 if(Number.isInteger(saved?.threshold)&&saved.threshold>=400&&saved.threshold<=6400)gridThreshold.value=String(saved.threshold);
 if(typeof saved?.color==='string'&&/^#[a-f0-9]{6}$/i.test(saved.color))gridColor.value=saved.color;
}catch{}
function updatePixelGrid(){
 const state=surface?.viewState;
 const visible=shouldShowPixelGrid(gridToggle.checked,state?.zoom??0,gridThreshold.valueAsNumber,!!state);
 gridOverlay.toggleAttribute('hidden',!visible);
 if(!visible||!state||!surface){pixelCoordinates.hidden=true;return;}
 const origin=surface.documentToScreen({x:0,y:0}),c=Math.cos(state.rotation),s=Math.sin(state.rotation);
 const scaleX=state.zoom*(state.flipX?-1:1),scaleY=state.zoom*(state.flipY?-1:1);
 gridPage.setAttribute('transform',`matrix(${c*scaleX} ${s*scaleX} ${-s*scaleY} ${c*scaleY} ${origin.x} ${origin.y})`);
 let x=0,y=0,width=state.documentWidth,height=state.documentHeight;
 if(state.seamless){
  const corners=[{x:0,y:0},{x:state.cssWidth,y:0},{x:0,y:state.cssHeight},{x:state.cssWidth,y:state.cssHeight}]
   .map(point=>surface!.screenToDocument(point));
  x=Math.floor(Math.min(...corners.map(point=>point.x)));
  y=Math.floor(Math.min(...corners.map(point=>point.y)));
  width=Math.ceil(Math.max(...corners.map(point=>point.x)))-x;
  height=Math.ceil(Math.max(...corners.map(point=>point.y)))-y;
  const bounds=seamlessBounds(state.documentWidth,state.documentHeight,state.repeatRadius);
  if(bounds){
   const right=Math.min(x+width,bounds.x+bounds.width),bottom=Math.min(y+height,bounds.y+bounds.height);
   x=Math.max(x,bounds.x);y=Math.max(y,bounds.y);
   width=Math.max(0,right-x);height=Math.max(0,bottom-y);
  }
 }
 for(const [name,value] of Object.entries({x,y,width,height}))gridPage.setAttribute(name,String(value));
}
for(const input of [gridToggle,gridThreshold,gridColor])input.onchange=()=>{
 if(!gridThreshold.checkValidity()||!gridThreshold.value)gridThreshold.value='800';
 byId('pixelGridLine').setAttribute('stroke',gridColor.value);
 try{localStorage.setItem('illustro.pixel-grid.v1',JSON.stringify({enabled:gridToggle.checked,threshold:gridThreshold.valueAsNumber,color:gridColor.value}));}catch{}
 updatePixelGrid();
};
byId('pixelGridLine').setAttribute('stroke',gridColor.value);
const canvasViewport=byId('canvas').closest('.surface')!;
canvasViewport.addEventListener('pointermove',event=>{
 if(gridOverlay.hasAttribute('hidden')||!surface||!(event instanceof PointerEvent))return;
 const rect=surface.viewportRect,point=surface.screenToDocument({x:event.clientX-rect.left,y:event.clientY-rect.top}),root=controller.document.root;
 const wrap=(value:number,span:number)=>((value%span)+span)%span;
 const state=surface.viewState,seamless=state?.seamless;
 const bounds=seamless?seamlessBounds(root.width,root.height,state.repeatRadius):null;
 if(bounds&&(point.x<bounds.x||point.y<bounds.y||point.x>=bounds.x+bounds.width||point.y>=bounds.y+bounds.height)){
  pixelCoordinates.hidden=true;return;
 }
 const x=seamless?wrap(Math.floor(point.x),root.width):Math.floor(point.x);
 const y=seamless?wrap(Math.floor(point.y),root.height):Math.floor(point.y);
 pixelCoordinates.hidden=x<0||y<0||x>=root.width||y>=root.height;
 if(!pixelCoordinates.hidden)pixelCoordinates.textContent='X '+x+' · Y '+y;
},{passive:true});
const brushCursor=byId('brushCursor');
let brushCursorTimer:number|undefined;
function hideBrushCursor(){clearTimeout(brushCursorTimer);brushCursor.hidden=true;}
function displayBrushCursor(x:number,y:number,size:number,zoom:number){
 const diameter=Math.max(8,Math.min(4096,size*zoom));
 brushCursor.style.width=brushCursor.style.height=diameter+'px';
 brushCursor.style.transform='translate('+x+'px,'+y+'px) translate(-50%,-50%)';
 brushCursor.style.borderRadius='';
 brushCursor.removeAttribute('data-tip-mask');
 brushCursor.hidden=false;
}
const brushCursorMasks=new WeakMap<FoundationPreset['resources'][string],string>();
let hoverCursorFrame=0,lastHoverEvent:PointerEvent|null=null;
function updateHoverBrushCursor(){
 hoverCursorFrame=0;
 const event=lastHoverEvent,drawing=surface,view=drawing?.viewState;
 if(!event||!drawing||!view||!inputPreferences.brushCursorEnabled)return;
 if(drawing.panTool||event.buttons&1||selectedTool==='eyedropper'){hideBrushCursor();return;}
 const wet=wetPaintControls();
 if(wet){
   const bounds=drawing.viewportRect;
   displayBrushCursor(event.clientX-bounds.left,event.clientY-bounds.top,wet.size,view.zoom);
   return;
 }
 const preset=(penEraserInput(event,drawing.barrelErases)?drawing.eraserPreset():null)??drawing.preset;
 if(!preset)return;
 const bounds=drawing.viewportRect;
 const state=cursorState(preset,{x:0,y:0,t:event.timeStamp,...nativeBrushSensors(event),
   ...(event.pointerType==='pen'&&event.pressure<=0?{pressure:preset.pressure.fallback}:{})});
 displayBrushCursor(event.clientX-bounds.left,event.clientY-bounds.top,state.size,view.zoom);
 brushCursor.style.height=Math.max(4,Math.min(4096,state.size*state.aspect*view.zoom))+'px';
 brushCursor.style.transform+=' rotate('+view.rotation+'rad) scale('+(view.flipX?-1:1)+','+(view.flipY?-1:1)+') rotate('+state.rotation+'rad)';
 if(state.shape==='rect')brushCursor.style.borderRadius='2px';
 const resource=state.resource?preset.resources[state.resource]:null;
 if(state.shape==='mask'&&resource?.kind==='mask'){
   let image=brushCursorMasks.get(resource);
   if(!image){
     const canvas=document.createElement('canvas');canvas.width=resource.width;canvas.height=resource.height;
     const context=canvas.getContext('2d');
     if(context){
       const mask=new ImageData(resource.width,resource.height);
       for(let i=0;i<resource.alpha.length;i++)mask.data[i*4+3]=resource.alpha[i]!;
       context.putImageData(mask,0,0);
       image=canvas.toDataURL();brushCursorMasks.set(resource,image);
     }
   }
   if(image){
     brushCursor.dataset.tipMask='';
     brushCursor.style.setProperty('--brush-cursor-mask','url('+image+')');
   }
 }
}
canvasViewport.addEventListener('pointermove',event=>{
 if(!inputPreferences.brushCursorEnabled||!(event instanceof PointerEvent)||event.pointerType==='touch')return;
 lastHoverEvent=event;
 if(!hoverCursorFrame)hoverCursorFrame=requestAnimationFrame(updateHoverBrushCursor);
},{passive:true});
canvasViewport.addEventListener('pointerleave',()=>{lastHoverEvent=null;pixelCoordinates.hidden=true;hideBrushCursor();});
canvasViewport.addEventListener('pointerdown',()=>{lastHoverEvent=null;hideBrushCursor();},{passive:true});
byId('showBrushSize').onclick=()=>{
 const view=surface?.viewState;
 if(!view||!surface||!documentReady)return;
 hideBrushCursor();
 const size=wetPaintControls()?.size??surface.brushSize;
 displayBrushCursor(view.cssWidth/2,view.cssHeight/2,size,view.zoom);
 brushMessage('基準の太さ '+Math.round(size*10)/10+' px。筆圧や先端形状で描画範囲が変わります。');
 brushCursorTimer=window.setTimeout(hideBrushCursor,1800);
};
byId('panView').onclick=()=>{
 if(!surface||!documentReady)return;
 if(selectedTool==='eyedropper')restoreDrawingTool();
 surface.panTool=!surface.panTool;
 byId('panView').setAttribute('aria-pressed',String(surface.panTool));
 byId('status').textContent=surface.panTool?'キャンバスをドラッグして移動できます。':'描画に戻りました。';
};
const shellUi=installShellUi(scheduleLayerDrawingThumbnail),workspace=shellUi.workspace;
const keyboardCanvas=byId('canvas').parentElement!;
const keyboardCanvasHelp=document.createElement('span');keyboardCanvasHelp.id='keyboardCanvasHelp';
keyboardCanvasHelp.className='visually-hidden';
keyboardCanvasHelp.textContent='矢印キーで表示を移動、プラスとマイナスで拡大縮小、Homeで全体表示。';
keyboardCanvas.prepend(keyboardCanvasHelp);
keyboardCanvas.tabIndex=0;keyboardCanvas.setAttribute('role','region');
keyboardCanvas.setAttribute('aria-label','作品キャンバス');keyboardCanvas.setAttribute('aria-describedby',keyboardCanvasHelp.id);
keyboardCanvas.addEventListener('keydown',event=>{
  if(event.target!==keyboardCanvas||!surface||!documentReady||surface.inputActive||
     event.altKey||event.ctrlKey||event.metaKey)return;
  const step=event.shiftKey?100:24;
  switch(event.key){
    case 'ArrowLeft':surface.panViewBy(step,0);break;
    case 'ArrowRight':surface.panViewBy(-step,0);break;
    case 'ArrowUp':surface.panViewBy(0,step);break;
    case 'ArrowDown':surface.panViewBy(0,-step);break;
    case '+':case '=':surface.zoomView(1.2);break;
    case '-':surface.zoomView(1/1.2);break;
    case 'Home':surface.fitView();break;
    default:return;
  }
  event.preventDefault();event.stopPropagation();
});
for(const listId of ['layerList','layerPageList']){
  const list=byId(listId);
  list.setAttribute('role','group');list.setAttribute('aria-label','レイヤー一覧');
  list.addEventListener('keydown',event=>{
    if(event.ctrlKey||event.altKey||event.metaKey||event.shiftKey||
      !(event.target instanceof HTMLButtonElement)||!event.target.dataset.layerId)return;
    const rows=[...list.querySelectorAll<HTMLButtonElement>('.layer-row[data-layer-id]')];
    if(!rows.length)return;
    const index=rows.indexOf(event.target);
    let next:number;
    switch(event.key){
      case 'ArrowUp':next=Math.max(0,index-1);break;
      case 'ArrowDown':next=Math.min(rows.length-1,index+1);break;
      case 'Home':next=0;break;
      case 'End':next=rows.length-1;break;
      default:return;
    }
    event.preventDefault();event.stopPropagation();rows[next]?.focus();
  });
}
function updateContextBar(){
  refreshPhoneConfirmation();
  const active=documentReady&&!!surface;
  const tool=byId<HTMLButtonElement>('c04ContextTool'),layer=byId<HTMLButtonElement>('c04ContextLayer');
  const selection=byId<HTMLButtonElement>('c04ContextSelection'),source=byId<HTMLButtonElement>('c04ContextReference');
  tool.disabled=layer.disabled=selection.disabled=!active;
  const fill=activeCanvasTool==='smartFill'?fillPanel?.context():null;
  const wet=activeCanvasTool==='smudge'?wetTools?.context():null;
  source.hidden=!fill&&!wet&&selectedTool!=='eyedropper';
  source.disabled=!active;
  const sampleSource=byId<HTMLSelectElement>('colorSampleSource').value;
  const sampleLayerId=byId<HTMLSelectElement>('colorSampleLayerId').value;
  source.textContent=fill?'塗り参照: '+fill.reference:wet?'混色の参照: '+wet.reference:'採色元: '+sampleSourceLabel({
    source:sampleSource==='layer'?'layer':sampleSource==='specific'?'specific':'composite',
    layerId:sampleLayerId?sampleLayerId as LayerId:null,
  },controller.layers.map(item=>({id:item.id,name:item.name})));
  tool.textContent=translateUi('道具')+': '+(fill?'塗りつぶし':wet?wet.tool:contextToolLabels[activeCanvasTool]??(selectedTool==='eraser'?'消しゴム':selectedTool==='eyedropper'?'スポイト':(surface?.brushName??'ブラシ')+(inputPreferences.paintBehind?'（背面）':'')));
  layer.textContent=fill?'塗り先: '+fill.destination:wet?.separate?'描画先: 新規レイヤー':translateUi('描画先')+': '+(active?controller.selectedLayer.name:'作品なし');
  studioRefresh?.();
  const selected=surface?.selectedRectangle;
  selection.textContent=selected?'選択: '+Math.round(selected.width)+'×'+Math.round(selected.height):c06Selection?.active()?(c06Selection.hasArea()?'選択範囲あり':'選択範囲は空'):'選択なし';
  byId('c04ContextPending').textContent=historyPending?'履歴を反映中':
    wet?.pending?'混色を確定中':surface?.inputActive?'描画中':surface?.busy?'線の反映中':
    geometryBusy?'変更を処理中':surface?.hasCanvasEditPreview?'操作候補・未確定':fill?.pending?'塗り候補・未確定':surface?.selectingRectangle?'範囲を指定中':'';
}
window.addEventListener('illustro:language-change',updateContextBar);
byId<HTMLButtonElement>('c04ContextTool').onclick=()=>{
  if(activeCanvasTool){shellUi.openBox('documentBox');return;}
  if(selectedTool==='eyedropper'){byId('openEyedropperSettings').click();return;}
  shellUi.openBox('brushBox');
};
byId<HTMLButtonElement>('c04ContextLayer').onclick=()=>shellUi.setLayerPage(true);
byId<HTMLButtonElement>('c04ContextSelection').onclick=()=>byId<HTMLButtonElement>('selection').click();
byId<HTMLButtonElement>('c04ContextReference').onclick=()=>{
  if(activeCanvasTool==='smartFill'||activeCanvasTool==='smudge')shellUi.openBox('documentBox');
  if(activeCanvasTool==='smartFill')fillPanel?.focusReference();
  else if(activeCanvasTool==='smudge')wetTools?.focusReference();
  else byId('openEyedropperSettings').click();
};
const eyedropperDialog=byId<HTMLDialogElement>('colorEyedropperOptions');
app.append(eyedropperDialog);
byId('openEyedropperSettings').onclick=()=>{if(!eyedropperDialog.open)showEditorDialog(eyedropperDialog);};
byId('referenceSampleOpen').addEventListener('click',()=>eyedropperDialog.close());
const colorPanel=installColorPanel(foreground,{fillOpacity:()=>activeCanvasTool==='smartFill'?fillPanel:undefined,onPickTool:()=>activateEyedropper(),onBrushColor:()=>surface?.setForegroundColor([foreground.current.r,foreground.current.g,foreground.current.b],foreground.opacity),onReferenceSource:async source=>await c05ReferenceBoard?.revealSource(source)??false});
const eyedropperSettings=installEyedropperSettings({foreground,getSurface:()=>surface,getLayers:()=>controller.layers.map(layer=>({id:layer.id,name:layer.name})),onChange:updateContextBar});
function refreshSelectionControls(){
 const selecting=surface?.selectingRectangle??false;
 const rectangle=surface?.selectedRectangle;
 byId<HTMLButtonElement>('selection').setAttribute('aria-pressed',String(selecting||activeCanvasTool==='selection'));
 byId<HTMLButtonElement>('selectionStart').textContent=selecting?'選択範囲を描いてください':'四角く範囲を選ぶ';
 byId<HTMLButtonElement>('selectionClear').disabled=!rectangle;
 byId<HTMLElement>('selectionStatus').textContent=selecting
   ?'キャンバス上をドラッグして範囲を作成してください。'
   :rectangle?'範囲を設定しました。ブラシまたは消しゴムで内側に描けます。'
   :'選択範囲なし。キャンバス全体に描けます。';
 updateContextBar();c06ClipboardUI?.refresh();
 if(c06Selection&&surface&&!surface.selectingRectangle&&!c06Selection.active()){
   const rect=surface.selectedRectangle;
   if(rect&&rect.width>0&&rect.height>0)c06Selection.applyRectangle(rect);
 }
}
function reflectRailTool(){
 queueMicrotask(()=>colorPanel.reflect());
 const quick=byId<HTMLButtonElement>('switchDrawingTool');
 const label=lastDrawingTool==='eraser'?'ブラシに切り替え':'消しゴムに切り替え';
 quick.title=label;quick.setAttribute('aria-label',label);quick.innerHTML=icon(lastDrawingTool==='eraser'?'brush':'eraser');
 const current=activeCanvasTool==='smudge'?(currentWet()?roleOf(currentWet()):'repairInk'):activeCanvasTool||(selectedTool==='brush'?'paint':selectedTool==='eraser'?'erase':'eyedropper');
 for(const id of ['paint','erase','eyedropper','smartFill','selection','transform','move','shapes','rulers','smudge','softBlur','fingerDrag','repairInk'])
   byId(id).setAttribute('aria-pressed',String(id===current));
 updateContextBar();
}
function leaveCanvasTool(){
 if(activeCanvasTool==='transform'||activeCanvasTool==='move'){transformPanel?.leave();transformPanel?.invalidate();}
 if(activeCanvasTool==='selection')c06Selection?.stop();
 if(activeCanvasTool==='smudge'){wetResult=null;wetTools?.stop();queueMicrotask(refreshBrushOptions);}
 if(activeCanvasTool==='smartFill')fillPanel?.stop();
 if(activeCanvasTool==='text'||activeCanvasTool==='vector'||activeCanvasTool==='trail'||activeCanvasTool==='shapes'||activeCanvasTool==='rulers'||activeCanvasTool==='pixels')surface?.setCanvasEditGesture(null);
 const tools=byId('documentBoxBody');
 if(activeCanvasTool)tools.querySelector<HTMLDetailsElement>('[data-tool-panel="'+(activeCanvasTool==='move'?'transform':activeCanvasTool)+'"]')?.removeAttribute('open');
 delete tools.dataset.activeToolPanel;
 activeCanvasTool='';updatePixelGrid();
}
function openCanvasTool(id:string,quiet=false){
 if(!surface||!documentReady||surface.inputActive)return false;
 if(selectedTool==='eyedropper'){selectedTool=lastDrawingTool;sampleReturn='';holdingColorKey=releasedColorHold=false;}
 if(activeCanvasTool!==id)leaveCanvasTool();
 surface.setEyedropper(false);
 surface.setSelectionMode(false);
 surface.panTool=false;
 byId('panView').setAttribute('aria-pressed','false');
 activeCanvasTool=id;
 if(!quiet)shellUi.openBox('documentBox');
 const tools=byId('documentBoxBody'),panel=id==='move'?'transform':id;
 tools.dataset.activeToolPanel=panel;
 const details=tools.querySelector<HTMLDetailsElement>('[data-tool-panel="'+panel+'"]');
 if(details){
   details.open=true;
   byId('boxStack').scrollTop=0;
 }
 reflectRailTool();
 return Boolean(details);
}
let sampleReturn='',eraseReturn='';
function rememberTemporaryTool(){
 if(currentWet())return currentWet();
 return ['smartFill','selection','smudge','rulers','shapes'].includes(activeCanvasTool)?activeCanvasTool:'';
}
function activateEyedropper(){if(!surface||!documentReady||surface.inputActive)return;
 if(selectedTool!=='eyedropper')sampleReturn=rememberTemporaryTool();
 leaveCanvasTool();surface.panTool=false;byId('panView').setAttribute('aria-pressed','false');if(selectedTool!=='eyedropper')lastDrawingTool=selectedTool==='eraser'?'eraser':'brush';eyedropperOriginal=foreground.current;selectedTool='eyedropper';surface.configureSample(eyedropperSettings.options());surface.setEyedropper(true,eyedropperSettings.options().source);reflectRailTool();byId('status').textContent='キャンバスに触れて、取りたい色を選んでください。';updateQa();}
let holdingColorKey=false,releasedColorHold=false;
function restoreDrawingTool(){if(!surface)return;holdingColorKey=releasedColorHold=false;byId('colorSampleLoupe').hidden=true;const back=sampleReturn;sampleReturn='';
 surface.setEyedropper(false);selectedTool=lastDrawingTool;
 if(back)restoreTool(back);else selectPreset(lastDrawingTool==='eraser'?lastEraserPresetId:lastBrushPresetId);
 updateQa();}
document.addEventListener('keydown',event=>{
 if(event.key!=='Alt'||event.repeat||event.ctrlKey||event.metaKey||isTextEditingTarget(event.target)||
    app.inert||document.querySelector('dialog[open]')||!surface||surface.inputActive||selectedTool==='eyedropper'||!documentReady)return;
 event.preventDefault();holdingColorKey=true;releasedColorHold=false;activateEyedropper();
});
function releaseColorHold(){
 if(!holdingColorKey)return;
 holdingColorKey=false;releasedColorHold=true;
 if(!surface?.samplingColor)restoreDrawingTool();
}
document.addEventListener('keyup',event=>{if(event.key==='Alt')releaseColorHold();});
window.addEventListener('blur',releaseColorHold);
byId('eyedropper').onclick=activateEyedropper;
byId<HTMLSelectElement>('colorSampleSource').onchange=()=>{eyedropperSettings.apply();if(selectedTool==='eyedropper'){surface?.setEyedropper(true,eyedropperSettings.options().source);}updateContextBar();};
addEventListener('keydown',e=>{if(e.key.toLowerCase()!=='i'||e.altKey||e.ctrlKey||e.metaKey||e.repeat||(e.target instanceof HTMLElement&&e.target.closest('input,textarea,select,[contenteditable],[role=combobox]')))return;e.preventDefault();if(selectedTool==='eyedropper')restoreDrawingTool();else activateEyedropper();});

function currentBrushCatalog(){
 const version=brushPresets.catalogVersion;
 if(sharedBrushCatalog?.source!==builtInBrushes||sharedBrushCatalog.version!==version){
  sharedBrushCatalog={source:builtInBrushes,version,items:Object.freeze(brushPresets.all(builtInBrushes))};
 }
 const catalog=sharedBrushCatalog.items;
 if(embeddedWorkBrush&&!catalog.some(p=>p.id===embeddedWorkBrush?.id))
   return [...catalog,structuredClone(embeddedWorkBrush)];
 return catalog;
}
function savedBrush(id:string):FoundationPreset|undefined{return currentBrushCatalog().find(p=>p.id===id);}
function snapshotWorkBrush():WorkBrushState|null{
 if(!surface?.preset)return null;
 const preset=temporaryEraserReturn?(latestWorkBrushStates.get(controller.document.root.documentId)?.preset??brushDrafts.get(temporaryEraserReturn)??savedBrush(temporaryEraserReturn)):surface.preset;
 return preset?{version:1,preset:structuredClone(preset),commonStabilization}:null;
}
function cacheWorkBrush(id:string,state:WorkBrushState){
 latestWorkBrushStates.set(id,state);
 if(surface&&controller.document.root.documentId===id&&!temporaryEraserReturn)try{
   const pair=[lastBrushPresetId,lastEraserPresetId].map(key=>key===state.preset.id?state.preset:brushDrafts.get(key)??surface?.brushes.find(p=>p.id===key));
   const value=JSON.stringify(pair.flatMap(p=>p?[{id:p.id,size:p.size}]:[])),key='illustro.penPair.'+id;
   if(localStorage.getItem(key)!==value)localStorage.setItem(key,value);
 }catch{}
 saveWorkBrushSettings(brushPresets.storage,id,{presetId:state.preset.id,size:state.preset.size});
 pendingBrushStateWrites.add(id);
 if(brushStateTimer!==undefined)window.clearTimeout(brushStateTimer);
 brushStateTimer=window.setTimeout(flushBrushStateWrites,300);
}
function rememberWorkBrush(){
 if(qaMode||!documentReady||documentActivationPending||temporaryEraserReturn||!surface?.preset)return;
 const state=snapshotWorkBrush();if(state)cacheWorkBrush(controller.document.root.documentId,state);
}
function applyBrushChange(change:(draft:FoundationPreset)=>void):boolean{
 if(!surface?.preset)return false;
 if(surface.inputActive){brushMessage('描画中は設定を変更できません。線を離してから調整してください。');return false;}
 const draft=structuredClone(surface.preset);
 try{
  change(draft);
  compilePreset(draft,{forceFadeGeometry:'adaptive-v1'});
  surface.applyPreset(draft);
  const original=savedBrush(draft.id);
  if(original&&sameEditableBrush(draft,original))brushDrafts.delete(draft.id);
  else brushDrafts.set(draft.id,structuredClone(draft));
  rememberWorkBrush();
  syncPreset();
  return true;
 }catch(error){brushMessage('この設定は使えません: '+String(error));return false;}
}
function syncPreset(){
 if(!surface?.preset)return;
 const p=surface.preset;
 const boundary=byId<HTMLInputElement>('brushBoundary');
 boundary.checked=isBoundary(p.id);boundary.parentElement!.hidden=p.blend==='erase';
 syncDrawingSliders();
 byId('brushBoxSummary').textContent=(surface.brushName||selectedTool)+' · '+Math.round(p.size)+'px';
 byId<HTMLInputElement>('force').checked=p.forceFade?.enabled??false;
 const stabilization=p.stabilization.scope==='common'?commonStabilization:p.stabilization.constant;
 for(const [id,value] of [['brushFlow',p.flow],['brushSpacing',p.spacing.value],['brushPressure',p.pressure.smoothing],['brushStabilization',stabilization],['brushTexture',p.texture.paper.strength]] as const){
  const control=byId<HTMLInputElement>(id);control.value=String(Math.round(value*100));
  byId<HTMLOutputElement>(id+'Value').value=String(Math.round(value*100))+'%';
  const numeric=document.getElementById(id+'Number') as HTMLInputElement|null;
  if(numeric&&document.activeElement!==numeric)numeric.value=String(Math.round(value*100));
 }
 byId<HTMLSelectElement>('brushStabilizationScope').value=p.stabilization.scope;
 byId<HTMLInputElement>('brushAzimuth').checked=p.tip.azimuth;
 byId<HTMLInputElement>('brushTwist').checked=p.tip.twist;
 const user=brushPresets.isUser(p.id);
 const save=byId('brushSave'),label=user?'更新':'自作に保存';
 if(save.textContent!==label)save.textContent=save.title=save.ariaLabel=label;
 const original=savedBrush(p.id),dirty=Boolean(original&&!sameEditableBrush(p,original));
 byId('brushModifiedStatus').textContent=dirty?'•':'';
 byId('brushModifiedStatus').ariaLabel=dirty?'未保存':'保存済み';
 previewBrush(p);
 byId<HTMLButtonElement>('brushReset').disabled=!dirty;
 advancedBrushEditor?.sync(p);
 dynamicsEditor?.sync(p);
 byId<HTMLButtonElement>('brushRename').disabled=!user;
 byId<HTMLButtonElement>('brushDelete').disabled=!user;
 updateQa();
}
type GeometryMode='document.crop'|'document.canvas-resize'|'document.image-resize';
let geometryMode:GeometryMode|null=null;
const geometryDialog=byId<HTMLDialogElement>('geometryDialog'),cropOverlay=document.getElementById('cropOverlay') as unknown as SVGSVGElement;
const dimensionInput=(id:string)=>byId<HTMLInputElement>(id);
let geometryPreviewEpoch=0;
function refreshResizeSize(changed?:string){
 if(geometryMode!=='document.image-resize')return;
 const {width,height}=controller.document.root;
 const w=dimensionInput('geometryWidth'),h=dimensionInput('geometryHeight');
 if(dimensionInput('geometryKeepRatio').checked&&changed){
   const source=changed===w.id?w:h,target=source===w?h:w,ratio=source===w?height/width:width/height;
   if(source.validity.valid)target.value=String(Math.max(1,Math.round(source.valueAsNumber*ratio)));
 }
 const valid=w.validity.valid&&h.validity.valid;
 byId('geometryResultSize').textContent=valid?`結果 ${w.value} × ${h.value} px（元の画像 ${width} × ${height} px）`:'幅・高さを1〜8192pxで指定してください。';
 byId<HTMLButtonElement>('geometryCompare').disabled=!valid;
 const comparison=byId('geometryComparison');comparison.hidden=true;comparison.replaceChildren();
 geometryPreviewEpoch++;
}
byId('geometryFilter').addEventListener('change',()=>refreshResizeSize());
byId('geometryDpiOnly').onclick=()=>{closeGeometry();byId('documentInfoOpen').click();dimensionInput('documentInfoDpi').focus();};
byId('geometryCompare').onclick=async ()=>{
 if(geometryMode!=='document.image-resize'||geometryBusy)return;
 const w=dimensionInput('geometryWidth'),h=dimensionInput('geometryHeight');
 if(!w.validity.valid||!h.validity.valid)return;
 const artwork=controller.document,head=artwork.head,{width,height}=artwork.root;
 const newWidth=w.valueAsNumber,newHeight=h.valueAsNumber,method=dimensionInput('geometryFilter').value as ImageResample;
 const preview=++geometryPreviewEpoch,output=byId('geometryComparison');
 const current=()=>geometryPreviewEpoch===preview&&geometryDialog.open&&artwork===controller.document&&head===artwork.head;
 output.hidden=false;output.textContent='比較画像を準備しています。';
 try{
   const pixels=await renderFrozenArtwork(captureExport(artwork,undefined,head));
   if(!current())return;
   const centre=(w:number,h:number)=>({x:Math.max(0,Math.floor((w-112)/2)),y:Math.max(0,Math.floor((h-112)/2)),
     width:Math.min(w,112),height:Math.min(h,112)});
   const before=centre(width,height),after=centre(newWidth,newHeight);
   const previewImage=(label:string,rgba:Uint8Array,area:typeof before)=>{
     const figure=document.createElement('div'),caption=document.createElement('p'),canvas=document.createElement('canvas');
     caption.textContent=label;canvas.setAttribute('aria-label',label);canvas.width=area.width;canvas.height=area.height;
     canvas.style.imageRendering='pixelated';
     canvas.getContext('2d')?.putImageData(new ImageData(new Uint8ClampedArray(rgba),area.width,area.height),0,0);
     figure.append(caption,canvas);return figure;
   };
   output.replaceChildren(
     previewImage('変更前・100%',cropCanvas(pixels,width,height,before.x,before.y,before.width,before.height),before),
     previewImage('変更後・100%',resizeImageRegion(pixels,width,height,newWidth,newHeight,after,method),after),
   );
 }catch(error){if(current())output.textContent=error instanceof Error?error.message:'比較画像を作れませんでした。';}
};

function geometryRect(){
 const root=controller.document.root;
 const x=Number(dimensionInput('geometryX').value),y=Number(dimensionInput('geometryY').value),w=Number(dimensionInput('geometryWidth').value),h=Number(dimensionInput('geometryHeight').value);
 if(![x,y,w,h].every(Number.isSafeInteger)||w<1||h<1||x<0||y<0||x+w>root.width||y+h>root.height)return null;
 return {x,y,w,h};
}
function redrawCrop(){
 if(geometryMode!=='document.crop'||!surface)return;
 const rect=geometryRect();if(!rect){cropOverlay.setAttribute('hidden','');return;}
 cropOverlay.removeAttribute('hidden');
 const a=surface.documentToScreen({x:rect.x,y:rect.y}),b=surface.documentToScreen({x:rect.x+rect.w,y:rect.y}),c=surface.documentToScreen({x:rect.x+rect.w,y:rect.y+rect.h}),d=surface.documentToScreen({x:rect.x,y:rect.y+rect.h});
 const points=[a,b,c,d];(document.getElementById('cropPolygon') as unknown as SVGPolygonElement).setAttribute('points',points.map(p=>p.x+','+p.y).join(' '));
 for(const [corner,index] of [['tl',0],['tr',1],['br',2],['bl',3]] as const){const handle=cropOverlay.querySelector<SVGCircleElement>('[data-corner="'+corner+'"]');if(handle){handle.setAttribute('cx',String(points[index]!.x));handle.setAttribute('cy',String(points[index]!.y));}}
}
function closeGeometry(){if(geometryBusy)return;geometryPreviewEpoch++;geometryMode=null;geometryDialog.close();cropOverlay.setAttribute('hidden','');byId('geometryStatus').textContent='';}
function openGeometry(mode:GeometryMode){
 if(!documentReady||!surface?.canChangeGeometry){byId('status').textContent='描画が終わってから変更してください。';return;}
 geometryPreviewEpoch++;geometryMode=mode;const root=controller.document.root;
 dimensionInput('geometryWidth').value=String(root.width);dimensionInput('geometryHeight').value=String(root.height);
 dimensionInput('geometryX').value='0';dimensionInput('geometryY').value='0';
 if(mode==='document.crop')dimensionInput('geometryKeepOutside').checked=true;
 for(const element of geometryDialog.querySelectorAll<HTMLElement>('.crop-coordinate'))element.hidden=mode!=='document.crop';
 for(const element of geometryDialog.querySelectorAll<HTMLElement>('.resize-anchor'))element.hidden=mode!=='document.canvas-resize';
 for(const element of geometryDialog.querySelectorAll<HTMLElement>('.image-filter'))element.hidden=mode!=='document.image-resize';
 byId('geometryTitle').textContent=mode==='document.crop'?'切り抜き':mode==='document.canvas-resize'?'キャンバスサイズ変更':'画像サイズ変更';
 byId('geometryHelp').textContent=mode==='document.crop'?'黄色い枠の四隅をドラッグするか、数値で正確に指定できます。拡大・移動しながら調整できます。':mode==='document.canvas-resize'?'作品の範囲だけを変更します。絵の大きさは変えません。':'絵のピクセル数を変更します。画質を比較してから適用してください。';
 byId('geometryStatus').textContent='';
 if(!geometryDialog.open)showEditorDialog(geometryDialog,false);refreshResizeSize();redrawCrop();
}
byId('cropStart').onclick=()=>openGeometry('document.crop');
byId('canvasResizeStart').onclick=()=>openGeometry('document.canvas-resize');
byId('imageResizeStart').onclick=()=>openGeometry('document.image-resize');
byId('geometryCancel').onclick=closeGeometry;
toolConfirmation(byId<HTMLButtonElement>('geometryApply'),'apply');
toolConfirmation(byId<HTMLButtonElement>('geometryCancel'),'cancel');
geometryDialog.addEventListener('cancel',e=>{e.preventDefault();closeGeometry();});
for(const id of ['geometryWidth','geometryHeight','geometryX','geometryY'])dimensionInput(id).addEventListener('input',()=>{refreshResizeSize(id);redrawCrop();});
let draggingCrop:{corner:string;startX:number;startY:number;endX:number;endY:number}|null=null;
cropOverlay.addEventListener('pointerdown',e=>{
 const target=e.target as SVGElement,corner=target.dataset.corner,rect=geometryRect();
 if(!corner||!rect)return;e.preventDefault();e.stopPropagation();
 draggingCrop={corner,startX:rect.x,startY:rect.y,endX:rect.x+rect.w,endY:rect.y+rect.h};
 target.setPointerCapture(e.pointerId);
});
cropOverlay.addEventListener('pointermove',e=>{
 if(!draggingCrop||!surface)return;e.preventDefault();
 const box=surface.viewportRect,p=surface.screenToDocument({x:e.clientX-box.left,y:e.clientY-box.top}),root=controller.document.root,c=draggingCrop;
 const x=Math.max(0,Math.min(root.width,Math.round(p.x))),y=Math.max(0,Math.min(root.height,Math.round(p.y)));
 let x0=c.startX,y0=c.startY,x1=c.endX,y1=c.endY;
 if(c.corner.includes('l'))x0=Math.min(x,x1-1);else x1=Math.max(x,x0+1);
 if(c.corner.includes('t'))y0=Math.min(y,y1-1);else y1=Math.max(y,y0+1);
 dimensionInput('geometryX').value=String(x0);dimensionInput('geometryY').value=String(y0);
 dimensionInput('geometryWidth').value=String(x1-x0);dimensionInput('geometryHeight').value=String(y1-y0);redrawCrop();
});
for(const type of ['pointerup','pointercancel','lostpointercapture'])cropOverlay.addEventListener(type,()=>draggingCrop=null);
async function restoreArtworkHistory(artwork:CoreDocument,id:RevisionId,branchName?:string){
  const drawing=surface;
  if(!drawing?.canChangeGeometry||geometryBusy||historyPending||artwork!==controller.document)return;
  geometryBusy=true;
  drawing.setInputBarrier(true);
  const oldOrder=artwork.root.rootLayerIds;
  try{
    const tx=artwork.begin(branchName?'別案「'+branchName+'」':'以前の状態を復元');
    if(!tx.restoreRevision(id)){tx.cancel();return;}
    controller.lastPersistenceHandoff=tx.commit().persistence;
    controller.restoreEditHistory(oldOrder);
    queueLatestCommit();
    persistence.noteNavigation(artwork);
    checkpointNeedsFullSeed=true;
    await reloadGeometryProjection();
    byId('status').textContent=branchName?'別案を開きました。直前の案も作品の履歴に残っています。':'以前の状態を復元しました。元に戻す操作で直前の状態へ戻れます。';
  }catch(error){
    byId('status').textContent='履歴の処理中にエラーが発生しました。'+(error instanceof Error?error.message:'');
  }finally{
    geometryBusy=false;
    surface?.setInputBarrier(historyPending);
    updateHistoryButtons();updateQa();
  }
}

function saveNamedArtworkSnapshot(reopen:()=>void){
  const artwork=controller.document;
  if(!documentReady||!surface||surface.busy||geometryBusy||historyPending)return;
  const dialog=document.createElement('dialog'),form=document.createElement('form');
  const title=document.createElement('h2'),nameLabel=document.createElement('label'),memoLabel=document.createElement('label');
  const input=document.createElement('input'),memo=document.createElement('textarea');
  const save=document.createElement('button'),cancel=document.createElement('button');
  const date=new Date(artwork.root.metadata.modifiedAt).toLocaleString(uiLocale());
  title.textContent='現在の状態を名前付きで残す';
  nameLabel.textContent='名前 ';
  input.required=true;input.maxLength=160;input.value=date;
  nameLabel.append(input);
  memoLabel.textContent='メモ ';
  memo.maxLength=2000;memo.rows=3;
  memoLabel.append(memo);
  save.type='submit';save.textContent='保存';
  cancel.type='button';cancel.textContent='取消';cancel.onclick=()=>dialog.close();
  form.append(title,nameLabel,memoLabel,save,cancel);
  dialog.className='export-dialog';
  dialog.setAttribute('aria-label','スナップショットを保存');
  dialog.append(form);
  document.body.append(dialog);
  const head=artwork.head;
  form.onsubmit=event=>{
    event.preventDefault();
    if(artwork!==controller.document||head!==artwork.head){dialog.close();return;}
    changeLayer('名前付きスナップショットを保存しました。',tx=>tx.pinRevision(input.value,memo.value));
    dialog.close();
  };
  dialog.addEventListener('close',()=>{dialog.remove();reopen();},{once:true});
  showEditorDialog(dialog);
}

async function copyHistoricalLayer(artwork:CoreDocument,revision:RevisionId,layerId:LayerId,selectedRegion:boolean){
  const drawing=surface,head=artwork.head;
  if(!documentReady||!drawing?.canChangeGeometry||geometryBusy||historyPending||artwork!==controller.document)return;
  const historic=artwork.revision(revision).root,layer=historic.getLayer(layerId),current=artwork.root;
  const region=selectedRegion?drawing.selectedRectangle:null;
  if(selectedRegion&&!region){
    byId('status').textContent='先に現在のキャンバスで範囲を選んでください。';
    return;
  }
  const x0=region?Math.max(0,Math.ceil(region.x)):0,y0=region?Math.max(0,Math.ceil(region.y)):0;
  const x1=Math.min(current.width,historic.width,region?Math.floor(region.x+region.width):Infinity);
  const y1=Math.min(current.height,historic.height,region?Math.floor(region.y+region.height):Infinity);
  if(x0>=x1||y0>=y1){byId('status').textContent='復元元と現在の範囲が重なっていません。';return;}
  const sizesDifferent=current.width!==historic.width||current.height!==historic.height;
  if(sizesDifferent&&!await appConfirm('作品の大きさが異なります。左上をそろえて、重なる範囲だけをコピーしますか？'))return;
  geometryBusy=true;
  drawing.setInputBarrier(true);
  byId('status').textContent='以前のレイヤーを読み込んでいます。';
  try{
    const frozen=captureExport(artwork,layerId,revision);
    const source=await renderFrozenArtwork({...frozen,layers:frozen.layers.map(item=>({...item,opacity:item.visible?1:item.opacity}))});
    if(artwork!==controller.document||surface!==drawing||artwork.head!==head)throw new Error('作品が切り替わりました。');
    const pixels=new Uint8ClampedArray(current.width*current.height*4);
    for(let y=y0;y<y1;y++){
      const offset=(y*historic.width+x0)*4;
      pixels.set(source.subarray(offset,offset+(x1-x0)*4),(y*current.width+x0)*4);
    }
    const tx=artwork.begin('以前のレイヤーを部分復元');
    const id=tx.addRasterSnapshotAbove(current.rootLayerIds.at(-1)!,pixels,layer.name.slice(0,4000)+'（履歴から）',false,false);
    controller.lastPersistenceHandoff=tx.commit().persistence;
    controller.selectLayer(id);
    queueLatestCommit();
    checkpointNeedsFullSeed=true;
    await drawing.restoreDocumentProjection();
    byId('status').textContent='以前の内容を新しいレイヤーにコピーしました。';
  }catch(error){
    byId('status').textContent='履歴からコピーできませんでした。'+(error instanceof Error?error.message:'');
  }finally{
    geometryBusy=false;
    if(surface===drawing)drawing.setInputBarrier(false);
    renderLayers();updateHistoryButtons();updateQa();
  }
}

type HistoryBrushSession={
  artwork:CoreDocument;drawing:BrushSurface;target:LayerId;revision:RevisionId;sourceName:string;
  source:Uint8ClampedArray;width:number;height:number;
};
function stopHistoryBrush(){
  historyBrush?.drawing.setCanvasEditGesture(null);
  historyBrush=null;
  byId('historyBrushBar').hidden=true;
}
function syncHistoryBrush(){
  const session=historyBrush;
  if(!session)return;
  const root=controller.document.root;
  if(session.artwork!==controller.document||session.drawing!==surface||controller.selectedLayerId!==session.target||
    root.isLayerContentLocked(session.target)||!root.isLayerVisible(session.target))stopHistoryBrush();
}
async function startHistoryBrush(artwork:CoreDocument,revision:RevisionId,sourceLayer:LayerId){
  const drawing=surface,layer=controller.selectedLayer,root=artwork.root;
  if(artwork!==controller.document||!drawing?.canChangeGeometry||geometryBusy||historyPending)return;
  if(layer.baseColor==='white'||root.isLayerContentLocked(layer.id)||!root.isLayerVisible(layer.id)){
    byId('status').textContent='表示中でロックされていない描画レイヤーを選んでください。';return;
  }
  const older=artwork.revision(revision).root,sourceName=older.getLayer(sourceLayer).name;
  const adjusted=root.width!==older.width||root.height!==older.height||layer.id!==sourceLayer;
  if(adjusted&&!await appConfirm('復元元「'+sourceName+'」を、左上をそろえて「'+layer.name+'」に重ねます。続けますか？'))return;
  const head=artwork.head;
  stopHistoryBrush();stopMaskEditing();stopMaskInspection();stopLayerCompComparison();
  updateVectorMaskControls();
  if(drawing.inspectedLayer)drawing.setSoloLayer(null);
  drawing.setSelectionMode(false);
  byId('status').textContent='履歴ブラシの復元元を読み込んでいます。';
  try{
    const frozen=captureExport(artwork,sourceLayer,revision);
    const source=await renderFrozenArtwork({...frozen,layers:frozen.layers.map(item=>item.visible?{...item,opacity:1}:item)});
    if(surface!==drawing||artwork!==controller.document||artwork.head!==head||drawing.busy||controller.selectedLayerId!==layer.id)return;
    historyBrush={artwork,drawing,target:layer.id,revision,sourceName,source,width:older.width,height:older.height};
    byId('historyBrushBar').hidden=false;
    byId('historyBrushTarget').textContent='履歴ブラシ '+sourceName+' → '+layer.name;
    drawing.setCanvasEditGesture({
      path:false,width:drawing.brushSize,color:'#25a486',
      complete:points=>{if(historyBrush)void applyHistoryBrush(historyBrush,points);},
    });
    byId('status').textContent='戻したい場所をブラシでなぞってください。';
  }catch(error){
    byId('status').textContent='履歴ブラシを準備できませんでした。'+(error instanceof Error?error.message:'');
  }
}
async function applyHistoryBrush(session:HistoryBrushSession,points:readonly MaskStrokePoint[]){
  const {drawing,artwork,target}=session,head=artwork.head,root=artwork.root;
  if(session!==historyBrush||surface!==drawing||artwork!==controller.document||drawing.busy||geometryBusy||historyPending)return;
  if(root.isLayerContentLocked(target)||!root.isLayerVisible(target))return;
  const opacity=Number(byId<HTMLInputElement>('historyBrushStrength').value)/100;
  if(!opacity||!points.length)return;
  geometryBusy=true;drawing.setInputBarrier(true);
  try{
    const pixels=(await drawing.captureDocumentLayers(new Set([target]))).get(target);
    if(!pixels||session!==historyBrush||artwork.head!==head||drawing!==surface)return;
    const changed=restoreHistoryPixels(pixels,session.source,points,{
      width:root.width,height:root.height,sourceWidth:session.width,sourceHeight:session.height,
      size:drawing.brushSize,opacity,selection:drawing.selectedRectangle,selectionMask:c06Selection?.active()??null,lockAlpha:root.getLayer(target).alphaLocked??false,
    });
    if(!changed)return;
    const transaction=artwork.begin('履歴ブラシで復元');
    transaction.replaceLayerRaster(target,pixels,session.revision);
    controller.lastPersistenceHandoff=transaction.commit().persistence;
    queueLatestCommit();
    checkpointNeedsFullSeed=true;
    await drawing.restoreDocumentProjection();
    byId('status').textContent='なぞった部分を復元しました。';
  }catch(error){
    byId('status').textContent='履歴ブラシを反映できませんでした。'+(error instanceof Error?error.message:'');
  }finally{
    geometryBusy=false;if(surface===drawing)drawing.setInputBarrier(false);
    renderLayers();updateHistoryButtons();updateQa();
  }
}
byId<HTMLButtonElement>('doneHistoryBrush').onclick=()=>{
  stopHistoryBrush();byId('status').textContent='絵を編集できます。';
};

function loadHistoryUndoLimit(artwork:CoreDocument){
  try{
    const key='illustro.history-undo-limit.'+artwork.root.documentId;
    const stored=localStorage.getItem(key);
    if(stored!==null)artwork.setHistoryUndoLimit(Number(stored));
  }catch{}
}
function createHistorySettings(artwork:CoreDocument,entries:ReturnType<CoreDocument['historyEntries']>,close:()=>void){
  const details=document.createElement('details'),summary=document.createElement('summary');
  const label=document.createElement('label'),limit=document.createElement('select'),status=document.createElement('output');
  const backup=document.createElement('button'),stats=document.createElement('p');
  summary.textContent='元に戻せる回数と保存領域';
  label.textContent='連続して元に戻せる回数 ';
  limit.replaceChildren(new Option('作品に残っている全履歴',''),...([50,100,200,500,1000].map(value=>new Option(value+'回',String(value)))));
  limit.value=String(artwork.historyUndoLimit??'');
  label.append(limit);
  const snapshots=entries.filter(entry=>entry.snapshot).length;
  stats.textContent='履歴 '+entries.length+'件。名前付き '+snapshots+'件。保持している画素データ '+(artwork.canonicalRasterBytes/1048576).toFixed(1)+' MiB。';
  backup.type='button';backup.textContent='履歴を含む作品のバックアップを保存';
  backup.onclick=()=>{if(controller.document===artwork)void saveWork(true);};
  status.setAttribute('aria-live','polite');
  limit.onchange=()=>{
    if(controller.document!==artwork||historyPending||surface?.busy){limit.value=String(artwork.historyUndoLimit??'');return;}
    const value=limit.value?Number(limit.value):null,key='illustro.history-undo-limit.'+artwork.root.documentId;
    artwork.setHistoryUndoLimit(value);
    try{
      if(value===null)localStorage.removeItem(key);else localStorage.setItem(key,String(value));
      status.textContent='回数の設定を保存しました。名前付きの状態や履歴一覧からは引き続き復元できます。';
    }catch{status.textContent='この設定を端末に保存できませんでした。';}
    updateHistoryButtons();
  };
  const candidates=artwork.historyCleanupCandidates(),cleanup=document.createElement('details'),cleanupSummary=document.createElement('summary');
  const retained=document.createElement('p'),removed=document.createElement('ul'),copy=document.createElement('button');
  cleanupSummary.textContent='使われていない履歴を整理する（'+candidates.length+'件）';
  retained.textContent='現在の履歴、やり直せる操作、名前付きの状態、別案、これらが参照する時点を残します。除外候補は新しいコピーだけから外れます。';
  for(const entry of candidates){
    const item=document.createElement('li');
    const label=entry.label==='Brush stroke'?'描画':entry.label==='Add raster layer'?'レイヤーを追加':entry.label;
    item.textContent=label+' · '+new Date(entry.committedAt).toLocaleString(uiLocale());
    removed.append(item);
  }
  removed.className='history-cleanup-list';
  copy.type='button';copy.textContent='整理したコピーを開く';copy.disabled=!candidates.length;
  copy.onclick=()=>{close();void openCleanedHistory(artwork);};
  cleanup.append(cleanupSummary,retained,removed,copy);
  details.append(summary,stats,label,status,backup,cleanup);
  return details;
}

async function openCleanedHistory(artwork:CoreDocument){
  if(artwork!==controller.document||!(await prepareWorkSwitch())||artwork!==controller.document)return;
  try{
    const selectedLayerId=controller.selectedLayerId;
    const prepared=artwork.forkCopy(artwork.root.name.slice(0,4060)+'（履歴整理コピー）',true);
    const preserved=persistence.preservedData??{manifestExtras:{},optionalSections:[]};
    await activateOpened({document:prepared,selectedLayerId,preserved,generationId:'history-cleanup',snapshotRevisionId:prepared.head});
    byId('status').textContent='整理した履歴を持つ別の作品を開きました。';
    if(!qaMode){void refreshWorks();scheduleWorkThumbnail();}
  }catch(error){
    byId('status').textContent='整理したコピーを開けませんでした。'+(error instanceof Error?error.message:'');
  }
}

function openArtworkHistory(initial?:string){
  if(!documentReady)return;
  const artwork=controller.document,head=artwork.head;
  const entries=[...artwork.historyEntries()].sort((a,b)=>b.committedAt-a.committedAt);
  const dialog=document.createElement('dialog'),form=document.createElement('form');
  const settings=createHistorySettings(artwork,entries,()=>dialog.close());
  const title=document.createElement('h2'),status=document.createElement('output');
  const label=document.createElement('label'),list=document.createElement('select');
  const more=document.createElement('button'),compare=document.createElement('button'),compareFull=document.createElement('button');
  const restore=document.createElement('button'),close=document.createElement('button');
  const pin=document.createElement('button'),branch=document.createElement('button');
  const note=document.createElement('p');
  const partial=document.createElement('details'),partialTitle=document.createElement('summary');
  const sourceLabel=document.createElement('label'),sources=document.createElement('select');
  const copyLayer=document.createElement('button'),copyRegion=document.createElement('button'),brush=document.createElement('button');
  partialTitle.textContent='以前のレイヤーからコピー';
  sourceLabel.textContent='復元元のレイヤー ';
  sourceLabel.append(sources);
  copyLayer.type=copyRegion.type=brush.type='button';
  brush.textContent='履歴ブラシを使う';
  copyLayer.textContent='レイヤー全体';
  copyRegion.textContent='現在選んでいる範囲だけ';
  partial.append(partialTitle,sourceLabel,copyLayer,copyRegion,brush);
  const previews=document.createElement('div');
  const pinned=document.createElement('div'),pinnedTitle=document.createElement('h3');
  const pinnedEntries=entries.filter(entry=>entry.snapshot);
  const morePinned=document.createElement('button');
  pinned.className='history-pinned';
  pinnedTitle.textContent='名前付きの状態';
  pinnedTitle.hidden=pinned.hidden=morePinned.hidden=!pinnedEntries.length;
  morePinned.type='button';morePinned.textContent='ほかの名前付きの状態';
  const urls:string[]=[],pinnedUrls:string[]=[],disposePreviews:Array<()=>void>=[];
  let shownPinned=0,thumbnailBatch=Promise.resolve();
  function appendPinned(){
    for(const entry of pinnedEntries.slice(shownPinned,shownPinned+6)){
      const button=document.createElement('button'),caption=document.createElement('span');
      button.type='button';
      caption.textContent=entry.snapshot!.name;
      button.append(caption);
      button.onclick=()=>{
        if(!Array.from(list.options).some(option=>option.value===entry.id)){
          list.add(new Option(entry.snapshot!.name,entry.id));
        }
        list.value=entry.id;update();
      };
      pinned.append(button);
      thumbnailBatch=thumbnailBatch.then(async()=>{
        if(!dialog.open)return;
        try{
          const blob=await historyThumbnail(artwork,entry.id);
          if(!dialog.open)return;
          const url=URL.createObjectURL(blob);pinnedUrls.push(url);
          const thumb=new Image();thumb.src=url;thumb.alt='';
          button.prepend(thumb);
        }catch{caption.title='縮小画像を作成できませんでした。';}
      });
      shownPinned++;
    }
    morePinned.hidden=shownPinned>=pinnedEntries.length;
  }
  morePinned.onclick=appendPinned;
  let shown=0,request=0;
  function clearPreviews(){
    for(const dispose of disposePreviews.splice(0))dispose();
    for(const url of urls.splice(0))URL.revokeObjectURL(url);
    previews.replaceChildren();compareTabs.replaceChildren();compareTabs.hidden=true;
    dialog.classList.remove('history-display-comparison');
  }
  function appendEntries(){
    const page=entries.slice(shown,shown+200);
    for(const entry of page){
      const label=entry.label==='Add raster layer'?'レイヤーを追加':entry.label==='Brush stroke'?'描画':entry.label;
      const time=new Date(entry.committedAt).toLocaleString(uiLocale());
      const description=entry.snapshot?'保存した状態「'+entry.snapshot.name+'」':label;
      list.add(new Option((entry.id===head?'現在 · ':'')+description+' · '+time,entry.id));
    }
    shown+=page.length;
    more.hidden=shown>=entries.length;
  }
  for(const [button,text] of [[more,'さらに表示'],[compare,'現在と比較'],[compareFull,'原寸で比較'],[restore,'この時点を復元'],[pin,'現在の状態を名前付きで保存'],[branch,'この時点から別案を作る'],[close,'閉じる']] as const){
    button.type='button';button.textContent=text;
  }
  title.textContent='作品の履歴';
  label.textContent='比較する時点 ';
  label.append(list);
  status.setAttribute('aria-live','polite');
  previews.className='artwork-history-previews';
  const compareTabs=document.createElement('div');compareTabs.className='history-compare-tabs';compareTabs.hidden=true;
  appendEntries();
  list.value=head;
  const update=()=>{
    request++;
    clearPreviews();
    restore.disabled=!list.value||list.value===head;
    compare.disabled=compareFull.disabled=restore.disabled;
    branch.disabled=restore.disabled;
    note.textContent=entries.find(entry=>entry.id===list.value)?.snapshot?.note??'';
    note.hidden=!note.textContent;
    sources.replaceChildren();
    if(list.value&&list.value!==head){
      const root=artwork.revision(list.value as RevisionId).root;
      for(const id of [...root.rootLayerIds].reverse())sources.add(new Option(root.getLayer(id).name,id));
    }
    copyLayer.disabled=brush.disabled=!sources.value;
    copyRegion.disabled=!sources.value||!surface?.selectedRectangle;
    status.textContent='';
  };
  const copy=(selectedRegion:boolean)=>{
    const id=list.value as RevisionId,source=sources.value as LayerId;
    if(!id||!source)return;
    dialog.close();
    void copyHistoricalLayer(artwork,id,source,selectedRegion);
  };
  copyLayer.onclick=()=>copy(false);
  brush.onclick=()=>{
    const source=sources.value as LayerId,revision=list.value as RevisionId;
    if(!source||!revision)return;
    dialog.close();void startHistoryBrush(artwork,revision,source);
  };
  copyRegion.onclick=()=>copy(true);
  list.onchange=update;
  more.onclick=appendEntries;
  close.onclick=()=>dialog.close();
  pin.onclick=()=>{dialog.close();saveNamedArtworkSnapshot(openArtworkHistory);};
  branch.onclick=async()=>{
    const id=list.value as RevisionId;
    if(!id||id===head)return;
    const title=(await appPrompt('別案の名前',entries.find(entry=>entry.id===id)?.snapshot?.name??'別案'))?.trim();
    if(!title)return;
    dialog.close();
    void restoreArtworkHistory(artwork,id,title.slice(0,160));
  };
  restore.onclick=async()=>{
    const id=list.value as RevisionId;
    if(!id||id===head)return;
    dialog.close();
    void restoreArtworkHistory(artwork,id);
  };
  const displayComparison=async(fullResolution:boolean)=>{
    const id=list.value as RevisionId,token=++request;
    compare.disabled=compareFull.disabled=true;
    clearPreviews();
    status.textContent=fullResolution?'原寸画像を準備しています。':'表示用の比較画像を準備しています。';
    try{
      const views:ReturnType<typeof createHistoryComparison>[]=[];
      for(const [revision,caption] of [[head,'現在'],[id,'選んだ時点']] as const){
        if(!dialog.open||request!==token)return;
        const result=fullResolution
          ?await exportImage(captureExport(artwork,undefined,revision),'png')
          :await historyComparisonPreview(artwork,revision);
        if(!dialog.open||request!==token)return;
        const url=URL.createObjectURL(result.blob);urls.push(url);
        const preview=createHistoryComparison(url,caption,result.width,result.height,state=>{
          for(const other of views)if(other!==preview)other.setView(state);
        });
        views.push(preview);
        disposePreviews.push(preview.dispose);
      }
      const choose=(index:number)=>{
        views.forEach((view,i)=>view.figure.toggleAttribute('data-current',i===index));
        [...compareTabs.querySelectorAll('button')].forEach((button,i)=>button.setAttribute('aria-pressed',String(i===index)));
      };
      compareTabs.replaceChildren(...views.map((view,i)=>{
        const button=document.createElement('button');
        button.type='button';button.textContent=view.figure.querySelector('figcaption')?.textContent??'';
        button.onclick=()=>choose(i);return button;
      }));
      previews.append(...views.map(view=>view.figure));
      compareTabs.hidden=false;choose(0);dialog.classList.add('history-display-comparison');
      status.textContent=fullResolution?'原寸画像で比較しています。':
        '軽量な縮小画像で比較中です。細部は「原寸で比較」で確認できます。';
    }catch(error){
      if(request===token&&dialog.open)status.textContent='比較画像を作れませんでした。'+(error instanceof Error?error.message:'');
    }finally{
      if(request===token&&dialog.open)compare.disabled=compareFull.disabled=false;
    }
  };
  compare.onclick=()=>{void displayComparison(false);};
  compareFull.onclick=()=>{void displayComparison(true);};
  form.append(title,pinnedTitle,pinned,morePinned,label,note,more,compare,compareFull,restore,pin,branch,close,partial,status,compareTabs,previews,settings);
  dialog.className='export-dialog artwork-history-dialog artwork-history-panel';
  dialog.setAttribute('aria-label','作品の履歴');
  dialog.append(form);
  document.body.append(dialog);
  dialog.addEventListener('close',()=>{
    request++;clearPreviews();
    for(const url of pinnedUrls)URL.revokeObjectURL(url);
    dialog.remove();
  },{once:true});
  if(initial&&entries.some(item=>item.id===initial)){
    while(shown<entries.length&&![...list.options].some(item=>item.value===initial))appendEntries();
    list.value=initial;
  }
  update();
  showEditorDialog(dialog,false);
  appendPinned();
}
const historyOpen=byId<HTMLButtonElement>('openArtworkHistory');
historyOpen.onclick=()=>openArtworkHistory();historyOpen.textContent='比較・復元・管理';
const recentHistory=document.createElement('div');recentHistory.className='recent-history';historyOpen.after(recentHistory);
let historyFrame=0;
const historyThumbs=new IntersectionObserver(entries=>{
 for(const entry of entries){
   if(!entry.isIntersecting)continue;
   const row=entry.target as HTMLButtonElement;
   historyThumbs.unobserve(row);
   const doc=controller.document,id=row.dataset.historyId as RevisionId;
   if(!row.isConnected||!id)continue;
   void historyThumbnail(doc,id).then(blob=>{
     if(doc!==controller.document||!row.isConnected)return;
     const img=new Image(42,32),url=URL.createObjectURL(blob);
     img.alt='';img.onload=img.onerror=()=>URL.revokeObjectURL(url);
     img.src=url;row.prepend(img);
   }).catch(()=>{ /* Labels and restoration remain available without thumbnails. */ });
 }
});
function refreshRecentHistory(){
 if(historyFrame||!documentReady||!historyOpen.checkVisibility())return;
 historyFrame=requestAnimationFrame(()=>{
   historyFrame=0;if(!documentReady||!historyOpen.checkVisibility())return;
   const doc=controller.document;
   historyThumbs.disconnect();
   recentHistory.replaceChildren(...[...doc.historyEntries()].sort((a,b)=>b.committedAt-a.committedAt).slice(0,80).map(entry=>{
     const row=document.createElement('button');row.type='button';row.ariaCurrent=String(entry.id===doc.head);
     row.textContent=entry.snapshot?.name??(entry.label==='Brush stroke'?'描画':entry.label==='Add raster layer'?'レイヤーを追加':entry.label);
     const time=document.createElement('time');time.textContent=new Date(entry.committedAt).toLocaleTimeString(uiLocale());row.append(time);
     row.dataset.historyId=entry.id;historyThumbs.observe(row);
     row.onclick=()=>openArtworkHistory(entry.id);return row;
   }));
 });
}
new MutationObserver(refreshRecentHistory).observe(byId('rightDock'),{attributes:true,attributeFilter:['class','data-panel']});
new MutationObserver(refreshRecentHistory).observe(byId('canvas'),{attributes:true,attributeFilter:['data-revision-id','data-document-id']});

async function reloadGeometryProjection(recovery?:'fresh'|'cpu'){
 const oldPreset=surface?.brushId,previousView=surface?.viewState;surface?.destroy(!recovery);surface=makeSurface();
 surface.setInputBarrier(historyPending);
 await initializeCurrentSurface(true,undefined,false,null,undefined,undefined,recovery==='cpu');surface?.setInputBarrier(historyPending);
 // The prior checkpoint may describe a different raster size or surface layout.
 checkpointNeedsFullSeed=true;
 if(previousView&&previousView.documentWidth===controller.document.root.width&&previousView.documentHeight===controller.document.root.height)surface?.restoreView(previousView);
 if(oldPreset){try{selectPreset(oldPreset,false);}catch{}}
 updateViewControls();renderLayers();updateQa();redrawCrop();
}
/** Freeze a geometry operation at one committed revision. A settled raster
 * needs only placement, while strokes still awaiting materialization use the
 * exact renderer. Image resampling returns one 256-row output band at a time. */
function geometryReader(drawing:BrushSurface,artwork:CoreDocument,width:number,height:number,x:number,y:number,method?:ImageResample){
  const root=artwork.root,head=artwork.head;
  const check=()=>{
    if(surface!==drawing||controller.document!==artwork||artwork.head!==head)throw Error('作品が変わりました。');
  };
  const output={x:0,y:0,width,height},source={x,y,width:root.width,height:root.height};
  return async(id:LayerId)=>{
    check();
    const layer=root.getLayer(id);
    if(layer.baseColor==='white')return {...(method?output:source),pixels:'white' as const};
    const resolved=!layer.surface.hasMutations();
    if(resolved&&(!method||!layer.surface.tiles.size))return {...source,pixels:'base' as const};
    if(!method){
      const left=Math.max(0,-x),top=Math.max(0,-y);
      const area={x:left,y:top,width:Math.min(root.width,width-x)-left,height:Math.min(root.height,height-y)-top};
      if(area.width*area.height<root.width*root.height/2){
        const pixels=await drawing.captureDocumentLayerRegion(id,area);
        check();
        if(pixels)return {...area,x:x+left,y:y+top,pixels};
      }
    }
    const pixels=resolved?artwork.readBaseRasterPixels(id,head):(await drawing.captureDocumentLayers(new Set([id]))).get(id);
    check();
    if(!pixels)throw Error('レイヤーを読み取れませんでした。');
    if(!method)return {...source,pixels};
    return {...output,pixels:async(firstRow:number,rows:number)=>{
      if(firstRow)await new Promise<void>(resolve=>setTimeout(resolve,0));
      check();
      return resizeImageRegion(pixels,root.width,root.height,width,height,{x:0,y:firstRow,width,height:rows},method);
    }};
  };
}
async function materializeAndSelectWhiteLayer(layerId:LayerId){
  if(geometryBusy||!surface?.canChangeGeometry)throw new Error('描画処理中です。背景レイヤーの準備ができません。');
  const drawing=surface,artwork=controller.document,root=artwork.root;
  if(!root.hasLayer(layerId))throw new Error('背景レイヤーが見つかりません。');
  if(root.getLayer(layerId).baseColor!=='white'){controller.selectLayer(layerId);renderLayers();return;}
  geometryBusy=true;surface.setInputBarrier(true);
  byId('status').textContent='背景レイヤーを編集できるようにしています。';
  try{
    await surface.settleStrokes();
    await historyNavigation?.barrier();
    if(drawing!==surface||artwork!==controller.document||root!==artwork.root)throw Error('作品が変わりました。');
    const tx=artwork.begin('背景レイヤーを編集用に変換');
    await tx.resizeDocumentLayers(root.width,root.height,'document.canvas-resize',
      geometryReader(drawing,artwork,root.width,root.height,0,0),{materializeLogicalWhite:true});
    if(drawing!==surface||artwork!==controller.document)throw Error('作品が変わりました。');
    const receipt=tx.commit();
    controller.lastPersistenceHandoff=receipt.persistence;
    queueLatestCommit();
    await reloadGeometryProjection();
    controller.selectLayer(layerId);
    if(!qaMode)void persistence.selectWorkLayer(layerId).catch(showStorageError);
    renderLayers();updateHistoryButtons();updateQa();
    byId('status').textContent='背景レイヤーを編集できます。';
  }finally{
    geometryBusy=false;surface?.setInputBarrier(false);updateHistoryButtons();
  }
}
async function applyGeometry(){
 if(!geometryMode||geometryBusy||!surface?.canChangeGeometry)return;
 const mode=geometryMode,old=controller.document.root,w=Number(dimensionInput('geometryWidth').value),h=Number(dimensionInput('geometryHeight').value);
 if(!Number.isSafeInteger(w)||!Number.isSafeInteger(h)||w<1||h<1||w>8192||h>8192){byId('geometryStatus').textContent='幅と高さを1〜8192pxで指定してください。';return;}
 const rect=geometryRect();
 if(mode==='document.crop'&&!rect){byId('geometryStatus').textContent='切り抜き範囲が作品からはみ出しています。';return;}
 if(mode!=='document.crop'&&w===old.width&&h===old.height){byId('geometryStatus').textContent='元の大きさと同じです。';return;}
 const drawing=surface,artwork=controller.document,head=artwork.head;
 geometryBusy=true;drawing.setInputBarrier(true);byId<HTMLButtonElement>('geometryApply').disabled=true;byId('geometryStatus').textContent='作品を変更しています。';
 const canvas=byId<HTMLCanvasElement>('canvas');canvas.style.pointerEvents='none';
 try{
  const keepOutside=dimensionInput('geometryKeepOutside').checked;
  const anchor=dimensionInput('geometryAnchor').value as 'center'|'top-left'|'top-right'|'bottom-left'|'bottom-right';
  const shift=mode==='document.crop'?{x:-rect!.x,y:-rect!.y}:shiftedForAnchor(old.width,old.height,w,h,anchor);
  const method=dimensionInput('geometryFilter').value as ImageResample;
  const tx=artwork.begin(mode==='document.crop'?(keepOutside?'外側を残して切り抜き':'外側を切り落とす'):
    mode==='document.canvas-resize'?'キャンバスサイズを変更':'画像サイズを変更');
  await tx.resizeDocumentLayers(w,h,mode,geometryReader(drawing,artwork,w,h,shift.x,shift.y,
    mode==='document.image-resize'?method:undefined),mode==='document.crop'?{x:rect!.x,y:rect!.y,keepOutside}:{anchor,filter:method});
  if(drawing!==surface||controller.document!==artwork||artwork.head!==head)throw Error('作品が変わりました。');
  const receipt=tx.commit();controller.lastPersistenceHandoff=receipt.persistence;queueLatestCommit();
  geometryMode=null;geometryDialog.close();cropOverlay.setAttribute('hidden','');
  await reloadGeometryProjection();scheduleProjectionCheckpoint(CHECKPOINT_IDLE_MS);
  byId('status').textContent='作品を'+w+'×'+h+'pxに変更しました。元に戻すこともできます。';
 }catch(error){byId('geometryStatus').textContent=error instanceof Error?error.message:'変更できませんでした。';}
 finally{canvas.style.pointerEvents='';geometryBusy=false;if(surface===drawing)drawing.setInputBarrier(false);byId<HTMLButtonElement>('geometryApply').disabled=false;updateHistoryButtons();updateQa();c06ClipboardUI?.refresh();}
}
byId('geometryApply').onclick=()=>{void applyGeometry();};

async function restoreCropOutside(){
  const drawing=surface,artwork=controller.document,head=artwork.head,root=artwork.root;
  if(!documentReady||geometryBusy||historyPending||!drawing?.canChangeGeometry)return;
  let plan:ReturnType<typeof cropRestorePlan>;
  try{plan=cropRestorePlan(artwork.operationsTo(),root);}
  catch(error){byId('status').textContent=error instanceof Error?error.message:String(error);return;}
  if(!plan){byId('status').textContent='外側を残した切り抜きが見つかりません。';return;}
  const {source,output,placement,outside,currentX,currentY,filter}=plan;
  const preview=document.createElement('canvas');
  const caption=document.createElement('p');
  caption.textContent='元の絵のうち、切り抜きの外側にあった部分を表示しています。';
  const content=document.createElement('div');content.append(caption,preview);
  try{
    const frozen=captureExport(artwork,undefined,source);
    const scale=Math.min(1,320/Math.max(frozen.width,frozen.height));
    const width=Math.max(1,Math.round(frozen.width*scale)),height=Math.max(1,Math.round(frozen.height*scale));
    const pixels=await renderFrozenArtworkTiledPreview(frozen,width,height)??new Uint8ClampedArray(
      resizeImagePixels(await renderFrozenArtwork(frozen),frozen.width,frozen.height,width,height,'auto'));
    preview.width=width;preview.height=height;
    preview.style.cssText='display:block;max-width:100%;height:auto;background:repeating-conic-gradient(#fff 0% 25%,#e0e4e9 0% 50%) 0 0/16px 16px';
    preview.setAttribute('aria-label','切り抜きの外側だけの見本');
    const ctx=preview.getContext('2d')!;
    ctx.putImageData(new ImageData(new Uint8ClampedArray(pixels),width,height),0,0);
    const x=outside.x*width/frozen.width,y=outside.y*height/frozen.height;
    const innerWidth=outside.width*width/frozen.width,innerHeight=outside.height*height/frozen.height;
    ctx.clearRect(x,y,innerWidth,innerHeight);
    ctx.strokeStyle='#315f91';ctx.setLineDash([4,3]);ctx.strokeRect(x,y,innerWidth,innerHeight);
  }catch{
    caption.textContent='この作品では外側の見本を表示できません。';
    preview.hidden=true;
  }
  if(controller.document!==artwork||head!==artwork.head||surface!==drawing)return;
  if(await appChoose('復元後は '+output.width+' × '+output.height+' px です。現在の範囲の絵は優先して残します。',
    [{value:'restore',label:'外側を復元'}],content)!=='restore')return;
  if(controller.document!==artwork||head!==artwork.head||surface!==drawing||geometryBusy||!drawing.canChangeGeometry)return;
  geometryBusy=true;drawing.setInputBarrier(true);
  byId('status').textContent='切り抜きの外側を復元しています。';
  try{
    const original=artwork.revision(source).root;
    const tx=artwork.begin('切り抜きの外側を復元');
    await tx.resizeDocumentLayers(output.width,output.height,'document.canvas-resize',async id=>{
      if(controller.document!==artwork||head!==artwork.head||surface!==drawing)throw Error('作品が変わりました。');
      const pixels=(await drawing.captureDocumentLayers(new Set([id]))).get(id);
      if(!pixels)throw Error('レイヤーを読み取れませんでした。');
      const prior=original.hasLayer(id)?original.getLayer(id):null;
      const width=original.width,height=original.height;
      const originalPixels=prior?.baseColor==='white'?new Uint8Array(width*height*4).fill(255):
        prior?new Uint8Array(await originalTransformPixels(artwork,prior,source)):null;
      let target:Uint8Array;
      if(originalPixels){
        for(let row=outside.y;row<outside.y+outside.height;row++){
          const start=(row*width+outside.x)*4;
          originalPixels.fill(0,start,start+outside.width*4);
        }
        const transformed=width===placement.width&&height===placement.height?originalPixels:
          resizeImagePixels(originalPixels,width,height,placement.width,placement.height,filter);
        target=changeCanvasBounds(transformed,placement.width,placement.height,output.width,output.height,placement.x,placement.y);
      }else target=new Uint8Array(output.width*output.height*4);
      mergeRetainedCrop(target,pixels,root,plan);
      return {x:0,y:0,width:output.width,height:output.height,pixels:target};
    },{offsetX:currentX,offsetY:currentY,restoredCrop:source});
    if(controller.document!==artwork||head!==artwork.head||surface!==drawing)throw Error('作品が変わりました。');
    controller.lastPersistenceHandoff=tx.commit().persistence;queueLatestCommit();
    await reloadGeometryProjection();scheduleProjectionCheckpoint(CHECKPOINT_IDLE_MS);
    byId('status').textContent='切り抜き後の編集を保ったまま、外側を復元しました。';
  }catch(error){byId('status').textContent=error instanceof Error?error.message:'外側を復元できませんでした。';}
  finally{geometryBusy=false;if(surface===drawing)drawing.setInputBarrier(false);updateHistoryButtons();}
}
byId('restoreCropOutside').onclick=()=>{void restoreCropOutside();};


const documentInfoDialog=byId<HTMLDialogElement>('documentInfoDialog');
const workTime=installWorkTime(documentInfoDialog.querySelector('form')!,byId('canvasArea'),
  ()=>documentReady&&!app.inert&&!documentActivationPending?controller.document.root.documentId:null);
byId('documentInfoOpen').onclick=()=>{
  if(!documentReady||!surface)return;
  const root=controller.document.root,info=root.info;
  byId<HTMLInputElement>('documentInfoName').value=info.name;
  byId<HTMLInputElement>('documentInfoAuthor').value=info.author;
  byId<HTMLInputElement>('documentInfoDpi').value=info.dpi===null?'':String(info.dpi);
  byId<HTMLTextAreaElement>('documentInfoDescription').value=info.description;
  const originalIcc=persistence.preservedData?.optionalSections.find(part=>part.id===ICC_IMPORT_ACTION);
  const action=originalIcc&&originalIcc.bytes.length<=32?new TextDecoder().decode(originalIcc.bytes):'';
  const profileNote=action==='converted-to-srgb'?'（元のICCから変換）':action==='assigned-srgb'?'（画素値を保って割当）':
    action==='decoder-to-srgb'?'（読込時に変換。元のICCを保持）':action==='assigned-icc'?'（指定したICCから変換）':'';
  byId('documentInfoSize').textContent=root.width+' × '+root.height+' px · '+(root.colorProfileId==='srgb'?'sRGB':root.colorProfileId)+profileNote;
  byId('documentInfoStatus').textContent='';
  byId<HTMLInputElement>('canvasTemplateName').value='';
  for(const id of ['canvasTemplateGuides','canvasTemplatePalette','canvasTemplateInfo'])byId<HTMLInputElement>(id).checked=false;
  workTime.refresh();showEditorDialog(documentInfoDialog);
};
byId('fileDocumentInfo').onclick=()=>{
  byId<HTMLElement>('fileActions').hidePopover();
  byId('documentInfoOpen').click();
};
byId('documentInfoClose').onclick=()=>documentInfoDialog.close();
byId<HTMLFormElement>('documentInfoForm').onsubmit=event=>{
  event.preventDefault();
  if(!documentReady||!surface)return;
  if(surface.hasUncommittedInput||surface.inputActive||historyPending||geometryBusy){
    byId('documentInfoStatus').textContent='現在の操作が終わってから適用してください。';
    return;
  }
  const dpi=byId<HTMLInputElement>('documentInfoDpi');
  try{
    const tx=controller.document.begin('作品情報を変更');
    if(tx.setDocumentInfo({name:byId<HTMLInputElement>('documentInfoName').value,
      author:byId<HTMLInputElement>('documentInfoAuthor').value,
      description:byId<HTMLTextAreaElement>('documentInfoDescription').value,
      dpi:dpi.value===''?null:dpi.valueAsNumber})){
      controller.lastPersistenceHandoff=tx.commit().persistence;
      surface.discardRedoProjection();
      queueLatestCommit();
      updateHistoryButtons();updateQa();
      byId('status').textContent='作品情報を変更しました。';
    }
    documentInfoDialog.close();
  }catch(error){byId('documentInfoStatus').textContent=error instanceof Error?error.message:String(error);}
};
byId<HTMLFormElement>('canvasTemplateForm').onsubmit=event=>{
  event.preventDefault();
  const root=controller.document.root;
  const input=byId<HTMLInputElement>('canvasTemplateName');
  if(root.colorProfileId!=='srgb'){
    byId('documentInfoStatus').textContent='この色プロファイルのテンプレート保存には対応していません。';
    return;
  }
  try{
    const checked=(id:string)=>byId<HTMLInputElement>(id).checked;
    const palette=checked('canvasTemplatePalette')?foreground.exportDocumentPaletteSection():null;
    const content:TemplateContent={
      ...(checked('canvasTemplateGuides')?{guides:root.artworkGuides}:{}),
      ...(palette?{palette:new TextDecoder().decode(palette.bytes)}:{}),
      ...(checked('canvasTemplateInfo')?{title:root.info.name,author:root.info.author,description:root.info.description}:{})
    };
    storeCreationTemplate(localStorage,{name:input.value,width:root.width,height:root.height,dpi:root.metadata.dpi??72,
      background:root.metadata.creationBackground??(root.getLayer(root.rootLayerIds[0]!).baseColor==='white'?'white':'transparent'),
      content});
    input.value='';
    byId('documentInfoStatus').textContent='新規作成用のテンプレートを保存しました。';
  }catch(error){byId('documentInfoStatus').textContent=error instanceof Error?error.message:String(error);}
};

async function initializeCurrentSurface(replay:boolean,projectionCache?:PortableOpenResult['projectionCache'],prewarmed=false,freshWhiteSurfaceKey:string|null=null,opened?:PortableOpenResult,verifiedEpoch?:string,forceCpu=false){
  if(!surface)throw new Error('描画面がありません。');
  if(!prewarmed){
    const gpuStarted=performance.now();
    await surface.initialize(false,!qaMode&&!replay&&opened?.generationId==='new',forceCpu);
    measureCanvasStage(surface.backend==='canvas2d'?'cpu-editor-init':'gpu-and-worker-init',gpuStarted);
  }else{
    // The already-initialized host keeps its shader pipelines, Workers, and
    // renderer state. Re-initializing would destroy the whole benefit.
    performance.mark('illustro-canvas:reused-home-gpu');
  }
  if(!builtInBrushes.length)builtInBrushes=standardBrushes(surface.brushes);
  const documentId=controller.document.root.documentId;
  const section=opened?.preserved.optionalSections.find(part=>part.id===WORK_BRUSH_SECTION);
  let state:WorkBrushState|null=null,brushWarning='';
  const local=()=>latestWorkBrushStates.get(documentId)??readLocalWorkBrushState(brushPresets.storage,documentId);
  if(!qaMode){
    if(opened?.generationId==='library'||!opened)state=local();
    if(!state&&section){try{state=decodeWorkBrushState(section);}catch(error){brushWarning='作品のブラシ設定を復元できませんでした。'+String(error);}}
    if(!state&&opened?.generationId!=='new')state=local();
  }
  embeddedWorkBrush=state?.preset??null;
  surface.setBrushes(currentBrushCatalog());
  // selectPreset below rebuilds the options after applying the work draft.
  if(brushPresets.loadError)byId('brushLibraryStatus').textContent='保存済みブラシを読み取れませんでした: '+brushPresets.loadError;
  const defaultBrush=surface.brushes.find(p=>p.id==='foundation-g-pen')??surface.brushes.find(p=>p.blend!=='erase')??surface.brushes[0]!;
  lastBrushPresetId=surface.brushes.some(p=>p.id===lastBrushPresetId)?lastBrushPresetId:defaultBrush.id;
  lastEraserPresetId=surface.brushes.find(p=>p.id==='foundation-hard-eraser')?.id??surface.brushes.find(p=>p.blend==='erase')?.id??lastEraserPresetId;
  let initialBrushId=lastBrushPresetId;
  if(!qaMode){
    paintedBrushes=[];
    brushDrafts=workBrushDrafts.get(documentId)??new Map();
    workBrushDrafts.set(documentId,brushDrafts);
    temporaryEraserReturn=null;
    temporaryEraserRestoreRequested=false;
    const settings=opened?.generationId==='new'?null:readWorkBrushSettings(brushPresets.storage,documentId);
    const saved=settings&&surface.brushes.find(p=>p.id===settings.presetId);
    lastBrushPresetId=defaultBrush.id;
    initialBrushId=state?.preset.id??saved?.id??defaultBrush.id;
    if(state){
      brushDrafts.set(state.preset.id,structuredClone(state.preset));
      commonStabilization=state.commonStabilization;surface.setCommonStabilization(commonStabilization);
    }else if(saved&&settings&&(brushDrafts.get(saved.id)?.size??saved.size)!==settings.size){
      brushDrafts.set(saved.id,{...(brushDrafts.get(saved.id)??saved),size:settings.size});
    }
  }
  if(!qaMode)try{
    const pair=JSON.parse(localStorage.getItem('illustro.penPair.'+documentId)??'[]') as {id:string;size:number}[];
    for(const item of pair){
      const preset=surface.brushes.find(p=>p.id===item.id);
      if(!preset||!Number.isFinite(item.size)||item.size<=0||item.size>8192)continue;
      if(preset.blend==='erase')lastEraserPresetId=item.id;else lastBrushPresetId=item.id;
      if(!brushDrafts.has(item.id))brushDrafts.set(item.id,{...preset,size:item.size});
    }
  }catch{}
  selectPreset(initialBrushId,false);
  if(!qaMode){const restored=snapshotWorkBrush();if(restored)cacheWorkBrush(documentId,restored);}
  if(brushWarning){brushMessage(brushWarning);homeUi?.notify(brushWarning);}
  if(freshWhiteSurfaceKey){
    // No white pixels are generated at startup. The editor already displays
    // an ordinary white paper; the layer's real color is recorded in Core.
    performance.mark('illustro-canvas:logical-white-ready');
  }else if(replay){
    const replayStarted=performance.now();
    await surface.restoreDocumentProjection(projectionCache,undefined,undefined,undefined,verifiedEpoch);
    measureCanvasStage('projection-restore',replayStarted);
  }
  for(const id of ['brush','size','sizeNumber','force','addLayer','addLayerPage','save','saveCopy','exportImage','flipH','flipV','brushDuplicate','brushSave','brushOpacity','brushOpacityNumber','brushFlow','brushFlowNumber','brushSpacing','brushPressure','brushStabilization','brushStabilizationNumber','brushTexture','brushAzimuth','brushTwist'])(byId(id) as HTMLInputElement).disabled=false;
  // selectPreset already synced both editors and foreground on a fresh host.
  if(replay)surface.setForegroundColor([foreground.current.r,foreground.current.g,foreground.current.b],foreground.opacity);
  documentReady=true;c06Selection?.documentChanged();renderLayers();void c05ReferenceBoard?.refreshIfChanged();updateHistoryButtons();
}
async function activateOpened(opened:PortableOpenResult,recovered=false,expectedEpoch:string|null=null,freshWhiteSurfaceKey:string|null=null,verifiedLibrary=false){
  if(documentActivationPending)throw new Error('別の作品を開いています。');
  const previous=controller,previousPreserved=persistence.preservedData,previousSymmetry=symmetrySettings,wasReady=documentReady;
  const priorInert=app.inert;app.inert=true;
  persistCanvasView();documentActivationPending=true;documentReady=false;c06ClipboardUI?.refresh();
  // A verified library snapshot and a new document can prepare recovery
  // storage alongside projection. Bind the loaded work only after replay.
  let newStorageInit:Promise<{ok:true}|{ok:false;error:unknown}>|null=null;
  try{
  updateHistoryButtons();const barrierStarted=performance.now();await historyNavigation?.barrier();
  measureCanvasStage('history-barrier',barrierStarted);
  const nextController=EditorController.restored(opened.document,opened.selectedLayerId);
  loadHistoryUndoLimit(opened.document);
  if(opened.generationId==='new'||opened.generationId==='library'){
    persistence.clearFileDestination();
    const started=performance.now();
    const newBlank=!qaMode&&opened.generationId==='new';
    const background=newBlank&&!opened.projectionCache&&!recovered&&
      (freshWhiteSurfaceKey!==null||opened.document.operationsTo().length===0);
    newStorageInit=persistence.initialize(nextController,null,opened.preserved,recovered,opened.selection??null,newBlank,background)
      .then(()=>{
        measureCanvasStage(background?'storage-queued':newBlank?'storage-and-bind':'storage-init',started);
        return {ok:true as const};
      }).catch(error=>({ok:false as const,error}));
  }
  const draft=initialBlankWarmup;
  if(draft&&!draft.completed)await draft.ready;
  discardBlankWarmup(true);
  surface?.destroy(true,wasReady&&!qaMode);
  // Clearing an existing displayed bitmap is a constant-size browser reset.
  // Without it, a second pristine canvas can briefly show pixels from the
  // previous work while its brand-new display Worker prepares the first frame.
  const firstEmptyCanvas=opened.generationId==='new'&&!opened.projectionCache&&(opened.document.operationsTo().length===0||freshWhiteSurfaceKey!==null);
  if(firstEmptyCanvas||wasReady){
    const canvas=byId<HTMLCanvasElement>('canvas');
    canvas.width=canvas.width;
  }
  symmetrySettings=DEFAULT_SYMMETRY;
  try{
    const local=localStorage.getItem('illustro.symmetry.'+opened.document.root.documentId);
    const section=opened.preserved.optionalSections.find(item=>item.id===SYMMETRY_SECTION&&item.type===SYMMETRY_TYPE);
    const encoded=local??(section&&section.bytes.length<4096?new TextDecoder().decode(section.bytes):null);
    if(encoded){
      const state=JSON.parse(encoded);
      if(state&&typeof state==='object')symmetrySettings=normalizeSymmetry(state);
    }
  }catch{/* The symmetry mode remains off if the work's settings cannot be read. */}
  symmetryPanel?.restore(symmetrySettings);
  controller=nextController;lastQueuedRevision=null;resetCheckpointTracking();surface=makeSurface();
  // Only the library loader can supply the old writer's ID, after the
  // durable journal, referenced blocks and exact head have been verified.
  const verifiedEpoch=verifiedLibrary&&opened.generationId==='library'&&expectedEpoch?expectedEpoch:undefined;
  try{await initializeCurrentSurface(!firstEmptyCanvas,opened.projectionCache,false,freshWhiteSurfaceKey,opened,verifiedEpoch);}
  catch(error){
    const requested=new URLSearchParams(location.search).get('backend'),selection=surface?.backendSelection as {selected?:string}|null;
    if(requested!=='webgpu'&&requested!=='webgl2'&&selection?.selected==='webgpu'){
      surface?.destroy();surface=makeSurface('webgl2');await initializeCurrentSurface(!firstEmptyCanvas,opened.projectionCache,false,freshWhiteSurfaceKey,opened);
    }else throw error;
  }
  const savedView=qaMode||opened.generationId==='new'?null:readCanvasView(opened.document.root.documentId);
  if(savedView)surface?.restoreView(savedView);
  if(newStorageInit){
    const status=await newStorageInit;
    if(!status.ok)throw status.error;
  }else{
    persistence.clearFileDestination();
    const started=performance.now();
    await persistence.initialize(controller,null,opened.preserved,recovered,opened.selection??null);
    measureCanvasStage('storage-init',started);
  }
  // For NEW works the library was bound concurrently with GPU startup.
  // Restored/imported works retain the existing serialized binding semantics.
  if(!qaMode&&(!newStorageInit||opened.generationId==='library')){
    const started=performance.now();
    await persistence.bindWork(expectedEpoch);
    measureCanvasStage('work-bind',started);
  }
  surface?.restoreRectangleSelection(opened.selection??null);
  // Import a verified optional PNG preview without blocking first editable paint.
  if(!qaMode&&opened.previewImage){
    const id=controller.document.root.documentId,revision=controller.document.head,image=opened.previewImage.slice();
    window.setTimeout(()=>{void (async()=>{
      const blob=new Blob([image.buffer as ArrayBuffer],{type:'image/png'}),bitmap=await createImageBitmap(blob);
      try{if(bitmap.width>0&&bitmap.height>0&&bitmap.width<=320&&bitmap.height<=240)await persistence.storeThumbnail(id,revision,blob);}finally{bitmap.close();}
    })().catch(error=>console.warn('Imported optional preview ignored:',error));},0);
  }
  // Native-file reference contents are optional. Preserve first editable paint
  // and read the reference-only section independently of artwork initialization.
  if(opened.preserved?.optionalSections.some(section=>section.id==='c05.reference-board')){
    void c05ReferenceBoard?.importNative(opened.preserved).catch(error=>{
      byId('status').textContent='参考資料を読み込めませんでした。'+(error instanceof Error?error.message:String(error));
    });
  }
  if(opened.preserved?.optionalSections.some(section=>section.id==='c06.selection.index')){
    void c06Selection?.importNative(opened.preserved).catch(error=>{
      byId('status').textContent='選択範囲を復元できませんでした。'+(error instanceof Error?error.message:String(error));
    });
  }
  if(opened.preserved?.optionalSections.some(section=>section.id.startsWith('c10.font.'))){
    void importFonts(controller.document.root,opened.preserved).catch(error=>{
      byId('status').textContent=error instanceof Error?error.message:String(error);
    });
  }
  if(opened.generationId!=='library'){
    wetTools?.restoreNative(opened.preserved.optionalSections);
    try{timeline?.restoreNative(opened.document,opened.preserved.optionalSections);}
    catch(error){console.warn('Optional timelapse metadata could not be read',error);}
  }
  // Prefer the exact palette embedded in this native file to device-local data.
  eyedropperSettings.refreshLayers();eyedropperSettings.apply();
  const paletteSection=opened.preserved.optionalSections.find(
    part=>part.id===DOCUMENT_PALETTE_SECTION
  )??null;
  try{foreground.bindDocumentPalette(opened.document.root.documentId,paletteSection);}
  catch(error){
    foreground.bindDocumentPalette(opened.document.root.documentId);
    byId('status').textContent='作品の色一覧を復元できませんでした。元の作品は開いています。'+
      (error instanceof Error?error.message:'');
  }
  scheduleProjectionCheckpoint(CHECKPOINT_IDLE_MS);updatePersistenceDisplay();updateQa();
  }catch(error){
    // A started storage initialization must finish before rollback restores
    // the previous document, or the late worker reply could replace its state.
    if(newStorageInit)await newStorageInit;
    symmetrySettings=previousSymmetry;symmetryPanel?.restore(previousSymmetry);
    surface?.destroy();const snapshot=previous.document.capturePersistenceSnapshot();controller=EditorController.restored(CoreDocument.restore({snapshot,blockPayloads:previous.document.persistenceBlockPayloads(snapshot)}),previous.selectedLayerId);surface=makeSurface();documentReady=false;
    if(wasReady){try{await initializeCurrentSurface(true);await persistence.initialize(controller,null,previousPreserved,false);const current=(await persistence.listWorks()).works.find(x=>x.documentId===controller.document.root.documentId);if(!qaMode)await persistence.bindWork(current?.writerEpochId??null);}catch{}}
    throw error;
  }finally{documentActivationPending=false;app.inert=priorInert;c06ClipboardUI?.refresh();if(!priorInert)scheduleLayerDrawingThumbnail();}
}
async function activateFirstPrewarmedBlank(entry:BlankWarmup){
  const priorInert=app.inert;app.inert=true;
  documentActivationPending=true;documentReady=false;c06ClipboardUI?.refresh();
  // All resources belong to the exact document that was initialized on Home.
  // Never replace the CoreDocument after the host has bound its surface IDs.
  initialBlankWarmup=null;
  controller=entry.controller;
  surface=entry.drawing;
  lastQueuedRevision=null;
  resetCheckpointTracking();
  persistence.clearFileDestination();
  const storageStarted=performance.now();
  const storagePromise=persistence.initialize(controller,null,{manifestExtras:{},optionalSections:[]},false,null,true)
    .then(()=>{
      measureCanvasStage('storage-and-bind',storageStarted);
      return {ok:true as const};
    }).catch(error=>({ok:false as const,error}));
  try{
    const warmAwaitStarted=performance.now();
    const ready=await entry.ready;
    measureCanvasStage('prewarm-await',warmAwaitStarted);
    if(!ready)throw Error('Home GPU preparation unavailable');
    const presetSetupStarted=performance.now();
    entry.drawing.refreshVisibleViewport();
    await initializeCurrentSurface(false,undefined,true);
    measureCanvasStage('prewarmed-editor-setup',presetSetupStarted);
    const storage=await storagePromise;
    if(!storage.ok)throw storage.error;
    foreground.bindDocumentPalette(controller.document.root.documentId);
    eyedropperSettings.refreshLayers();eyedropperSettings.apply();
    scheduleProjectionCheckpoint(CHECKPOINT_IDLE_MS);
    updatePersistenceDisplay();
    updateQa();
  }catch(error){
    await storagePromise;
    entry.drawing.destroy();
    surface=null;
    documentReady=false;
    controller=new EditorController();
    throw error;
  }finally{documentActivationPending=false;app.inert=priorInert;c06ClipboardUI?.refresh();if(!priorInert)scheduleLayerDrawingThumbnail();}
}
async function createDocument(width:number,height:number,name='新しい作品',background:'transparent'|'white'='transparent',dpi=72,author='',description='',emptyDrawingLayer=false,content?:TemplateContent):Promise<boolean>{
  const createStarted=performance.now();
  const trigger=byId<HTMLButtonElement>('new');
  if(trigger.disabled||documentActivationPending||workSwitchBusy)return false;
  if(!Number.isSafeInteger(width)||!Number.isSafeInteger(height)||width<1||height<1||width>8192||height>8192){
    byId('status').textContent='幅と高さを1〜8192pxで指定してください。';return false;
  }
  trigger.disabled=true;
  if(!qaMode&&!(await prepareWorkSwitch())){trigger.disabled=false;return false;}
  measureCanvasStage('work-switch',createStarted);
  byId('status').textContent='キャンバスを準備しています。';
  try{
    const documentStarted=performance.now();
    const warm=emptyDrawingLayer||content?.guides?.length||content?.palette?null:matchedBlankWarmup(width,height,name,background,dpi,author,description);

    const blank=warm?{document:warm.controller.document,selected:warm.selectedLayerId,whiteSurfaceKey:warm.whiteSurfaceKey}:newBlankDocument(width,height,name,background,dpi,author,description,emptyDrawingLayer,content);
    const {document,selected,whiteSurfaceKey}=blank;
    measureCanvasStage('new-document-model',documentStarted);
    if(warm)await activateFirstPrewarmedBlank(warm);
    else {
      const optionalSections=content?.palette?[{id:DOCUMENT_PALETTE_SECTION,type:DOCUMENT_PALETTE_TYPE,
        required:false,bytes:new TextEncoder().encode(content.palette)}]:[];
      await activateOpened({document,selectedLayerId:selected,preserved:{manifestExtras:{},optionalSections},
        generationId:'new',snapshotRevisionId:document.head},false,null,whiteSurfaceKey);
    }
    if(!qaMode){void storeBlankThumbnail(document.root.documentId,document.head,background);void refreshWorks();}
    const selection=surface?.backendSelection as {fallbackUsed?:boolean;selected?:string;webgpu?:{stage?:string;error?:string|null}}|null;
    byId('status').textContent=persistence.state.protectionPending?'描画できます。':selection?.fallbackUsed?'描画できます。WebGPUを使えなかったためWebGL2に切り替えました。':'描画できます。作業内容は自動的に保護されます。';
    updateQa();measureCanvasStage('click-to-editable',createStarted);return true;
  }catch(error){
    const message=surface?.initializationError||(error instanceof Error?error.message:String(error));
    updateQa();byId('status').textContent='描画を開始できませんでした。'+message;return false;
  }finally{trigger.disabled=false;c06ClipboardUI?.refresh();}
}
byId<HTMLButtonElement>('new').onclick=()=>{
  if(homeUi&&!qaMode){homeUi.showNew();return;}
  void createDocument(Number(byId<HTMLInputElement>('newCanvasWidth').value)||512,Number(byId<HTMLInputElement>('newCanvasHeight').value)||384);
};
byId<HTMLButtonElement>('addLayer').onclick=()=>{if(!surface)return;if(surface.busy||historyPending){byId('status').textContent='今の操作が終わってからレイヤーを追加してください。';return;}try{const id=controller.addRasterLayer(),layer=controller.document.root.getLayer(id);surface.syncLayerStack();surface.discardRedoProjection();queueLatestCommit();renderLayers();updateHistoryButtons();byId('status').textContent=`${layer.name}を追加して選択しました。`;updateQa();}catch{byId('status').textContent='レイヤーを追加できませんでした。';}};

byId<HTMLButtonElement>('addLayerPage').onclick=()=>byId<HTMLButtonElement>('addLayer').click();

let historyPrepared=false;
historyNavigation=new HistoryNavigation({
  admit:direction=>{
    transformPanel?.invalidate();
    const selected=controller.selectedLayerId;
    const change=direction==='undo'?controller.undo():controller.redo();
    const entry:HistoryAdmission={change,selected};
    admittedHistoryChanges.push(entry);
    // Core already moved. A broken preview must follow the same rollback
    // path as a failed worker response, never escape the input handler.
    try{surface?.admitHistory(change);}
    catch(error){entry.previewError=error instanceof Error?error:Error(String(error));}
  },
  // Keep collecting structural commands while their preparation runs.
  // A worker ink batch takes ownership in the navigation call itself.
  prepare:async()=>{
    historyPrepared=!surface?.preparesInkInWorker||admittedHistoryChanges.some(c=>c.change.operations.some(op=>op.kind!=='brush.stroke'));
    if(historyPrepared)await surface?.prepareHistory();
  },
  apply:async directions=>{
    await applyHistoryBatch(directions);
    admittedHistoryChanges.splice(0,directions.length);
  },
  recover:async error=>{
    historyPrepared=false;
    const changes=admittedHistoryChanges.splice(0);
    const selected=changes[0]?.selected;
    console.warn('History presentation failed',error,changes.length);
    // Undo only admissions not yet displayed, including those made during
    // the failed batch. Never move an unrelated edit or replace Core.
    for(const {change} of changes.reverse()){
      if(!change.changed)continue;
      if(controller.document.head!==change.toRevision)throw Error('履歴の位置が変わりました。');
      const inverse=change.direction==='undo'?controller.redo():controller.undo();
      if(inverse.toRevision!==change.fromRevision)throw Error('元の履歴と一致しません。');
    }
    if(selected&&controller.document.root.hasLayer(selected))controller.selectLayer(selected);
    try{await reloadGeometryProjection('fresh');}
    catch(restore){
      console.warn('Retrying history on CPU',restore);
      await reloadGeometryProjection('cpu');
    }
  },
  state:()=>{
    const pending=historyNavigation?.pending??false;
    if(historyPending!==pending){historyPending=pending;byId('studioTarget')?.setAttribute('aria-busy',String(pending));c06ClipboardUI?.refresh();}
    surface?.setInputBarrier(historyPending);if(!historyPending)surface?.resumeHistory();
    updateHistoryButtons();updatePersistenceDisplay();updateQa();
  },
  failed:(message,unprocessed)=>{
    byId('status').textContent=message+(unprocessed?'（未反映 '+unprocessed+'件）':'');
  },
},perfMode);
async function applyHistoryBatch(directions:readonly HistoryDirection[]){
    const changes:EditorHistoryChange[]=[];
    for(const [index,direction] of directions.entries()){
      const entry=admittedHistoryChanges[index];
      if(entry?.previewError)throw entry.previewError;
      const change=entry?.change;
      if(!change||change.direction!==direction)throw new Error('履歴操作の順序が一致しません。');
      if(change.changed)changes.push(change);
    }
    if(!changes.length){byId('status').textContent='これ以上その方向へ履歴を移動できません。';return;}
    const macroViews=macroPresentations.get(controller.document);
    const viewBefore=macroViews?.size?macroPresentationSignature():null;
    updateQa();
    const operations=changes.flatMap(change=>change.operations);
    const inkOnly=operations.length>0&&operations.every(op=>op.kind==='brush.stroke');
    if(!historyPrepared&&!inkOnly)await surface?.prepareHistory();
    historyPrepared=false;
    if(operations.some(op=>['document.crop','document.canvas-resize','document.image-resize','document.history-restore'].includes(op.kind))){
      await reloadGeometryProjection();
    }else if(operations.some(op=>op.kind==='layer.delete'||op.kind==='layer.snapshot')){
      // Same canvas and worker. Rehydrate the changed raster without destroying
      // pointer listeners, navigation, the GPU device or the current tool.
      checkpointNeedsFullSeed=true;
      surface!.resumeHistory();
      await surface!.restoreDocumentProjection(undefined,changes.length===1?changes[0]!.fromRevision:undefined,changes);
    }else await surface!.syncHistoryBatch(changes);
    for(const change of changes){
      const backwards=change.direction==='undo',id=backwards?change.fromRevision:change.toRevision;
      const move=selectionMoves.get(id);
      if(move){
        const expected=(backwards?move.after:move.before).deref(),next=(backwards?move.before:move.after).deref();
        if(expected&&next&&c06Selection?.active()===expected)c06Selection.replaceActive(next);
      }
      const view=macroViews?.get(id);
      if(view){
        const expected=backwards?view.after:view.before,prepared=backwards?view.before:view.after;
        if(expected.signature===viewBefore||expected.signature===macroPresentationSignature())prepared.restore();
      }
    }
    undoCount+=changes.filter(c=>c.direction==='undo').length;redoCount+=changes.filter(c=>c.direction==='redo').length;
    if(inkOnly&&previousLayerListDocument===controller.document&&!macroViews?.size){
      if(wetResult&&!reuseWet(controller.document,controller.selectedLayer.id))wetResult=null;
      syncHistoryBrush();scheduleLayerDrawingThumbnail();updateContextBar();
    }else renderLayers();
    if(activeCanvasTool==='transform'||activeCanvasTool==='move')resumeSelection();
    persistence.noteNavigation(controller.document);noteCheckpointOperations(operations);
    const last=changes.at(-1)!;byId('status').textContent=last.direction==='undo'?'前の状態に戻しました。':'取り消した操作をやり直しました。';

}
// A burst stores only its final raster. On crossing an unrendered release,
// rebuild that one pose from the same frozen source, never from a rotated
// result. The resulting sibling revision is reused by subsequent Undo/Redo.
const affineNavigation:HistoryDirection[]=[];
let expandingAffine=false;
function deferredPose(){
  const doc=controller.document,revision=doc.currentRevision,run=affineRun(revision);
  if(!run||!doc.canUndo||doc.previousHistoryId!==revision.parentIds[0])return;
  const final='steps' in run?revision.id:run.final;
  const record=affineRun(doc.revision(final));
  if(!record||!('steps' in record))return;
  const index=('steps' in run?run.steps.length:run.index)-1;
  if(index<0)return;
  const id=revision.command?.operations[0]?.targetEntityIds[0],step=record.steps[index];
  if(!id||!step)return;
  return {doc,revision,final,index,id,step};
}
async function restoreAffinePose(request:NonNullable<ReturnType<typeof deferredPose>>){
  const {doc,revision,final,index,id,step}=request;
  if(historyPending)await historyNavigation!.barrier();
  if(doc!==controller.document||doc.head!==revision.id||!surface)throw Error('履歴の位置が変わりました。');
  transformPanel?.invalidate();
  await withClipboardAccess(async drawing=>{
    const layer=doc.root.getLayer(id),saved=layer.deformation;
    if(saved?.mode!=='affine'||saved.linkedMask||saved.postPaint?.length)throw Error('変形の履歴を復元できません。');
    const {interpolation,dx,dy,sx,sy,angle,shear,cx,cy}=step;
    const affine={dx,dy,sx,sy,angle,shear,cx,cy};
    const settings={...initialTransform,...affine,interpolation};
    const {width,height}=doc.root;
    const original=doc.revision(saved.sourceRevision).root.getLayer(saved.sourceLayerId??id);
    const selection=saved.selection?readSelectionMask(saved.selection,width,height):null;
    const input=await originalTransformPixels(doc,original,saved.sourceRevision);
    const details:import('./transform/affineDetails').AffineDetails={};
    const path=interpolation==='area'?undefined:Uint32Array.from(centers(doc,original,
      await linePixels(doc,original,input,saved.sourceRevision),saved.sourceRevision));
    const pixels=await runTransform({pixels:input,width,height,settings,selection,outputWidth:width,outputHeight:height,
      ...(selection?{moveBounds:saved.bounds}:{}),...(path?.length?{path}:{})},undefined,details);
    const ink=await transformInk(doc,original,saved.sourceRevision,input,pixels,settings,selection,[],details.centers);
    if(doc!==controller.document||surface!==drawing||doc.head!==revision.id)throw Error('履歴の位置が変わりました。');
    const tx=doc.beginAdjustment(revision.id,revision.command!.label);
    const deformation={...saved,interpolation,affine};
    if(saved.sourceRevision===tx.baseRevision)tx.replaceLayerRaster(id,pixels,undefined,undefined,deformation);
    else tx.replaceLayerDeformation(id,pixels,deformation);
    tx.setAffineRun(Object.freeze({final,next:revision.id,index}));
    if(ink)tx.setFillInk(id,ink);
    controller.lastPersistenceHandoff=tx.commit().persistence;
    const pair=selectionMoves.get(revision.id),moved=details.selection;
    if(pair&&moved){
      const ref=new WeakRef(moved);
      selectionMoves.set(doc.head,{before:pair.before,after:ref});
      selectionMoves.set(revision.id,{before:ref,after:pair.after});
      if(c06Selection?.active()===pair.after.deref())c06Selection?.replaceActive(moved,details.bounds);
    }
    undoCount++;
    return 'edit';
  });
  byId('status').textContent='前の変形に戻しました。';
}
const afterPaintHistory:HistoryDirection[]=[];
function performHistory(direction:HistoryDirection){
  // Touch and keyboard shortcuts bypass the click navigation barrier.
  // Wait for this gesture's history entry, never undo an earlier edit.
  if(expandingAffine){affineNavigation.push(direction);return 'accepted';}
  if(transformPanel?.afterTransform(()=>performHistory(direction)))return 'accepted';
  if(!documentReady||!surface||geometryBusy)return 'not-ready';if(surface.inputActive&&!historyPending)return 'active-input';
  if(surface.paintPending){
    if(afterPaintHistory.length>=64)return 'capacity-or-fault';
    afterPaintHistory.push(direction);
    if(afterPaintHistory.length===1){
      const drawing=surface;
      void drawing.settlePaint().then(()=>{
        const batch=afterPaintHistory.splice(0);
        if(surface===drawing)for(const action of batch)performHistory(action);
      }).catch(error=>{afterPaintHistory.length=0;showStorageError(error);});
    }
    return 'accepted';
  }
  if(hasDraftPreview()){
    if(direction==='redo'||!cancelDraftPreview())return 'no-target';
    byId('status').textContent='プレビューを取り消しました。';updateHistoryButtons();return 'accepted';
  }
  const step=direction==='undo'?deferredPose():undefined;
  if(step){
    expandingAffine=true;
    void restoreAffinePose(step).catch(error=>{
      affineNavigation.length=0;
      byId('status').textContent='変形を復元できませんでした。'+String(error);
    }).finally(()=>{
      expandingAffine=false;
      if(controller.document===step.doc)for(const d of affineNavigation.splice(0))performHistory(d);
      else affineNavigation.length=0;
    });
    return 'accepted';
  }
  const available=historyPending||(direction==='undo'?surface.canUndo:surface.canRedo);if(!available)return 'no-target';
  if(surface.navigatePending(direction)){if(direction==='undo')undoCount++;else redoCount++;byId('status').textContent=direction==='undo'?'線を取り消しました。':'取り消した線をやり直します。';updateHistoryButtons();updatePersistenceDisplay();updateQa();return 'accepted';}
  return historyNavigation!.enqueue(direction)?'accepted':'capacity-or-fault';
}
function bindHistoryButton(id:string,direction:'undo'|'redo'){
  const button=byId<HTMLButtonElement>(id);let press:number|null=null,touchHandled:number|null=null;
  button.style.touchAction='manipulation';
  button.addEventListener('pointerdown',event=>{press=button.disabled?null:event.pointerId;touchHandled=null;traceHistoryInput(button,direction,'down',event);});
  button.addEventListener('pointercancel',event=>{press=null;traceHistoryInput(button,direction,'cancel',event);});
  // Touch/pen releases are commands immediately, before a delayed compatibility
  // click. Each press owns its admission; keyboard activation stays native.
  button.addEventListener('pointerup',event=>{
    traceHistoryInput(button,direction,'up',event);if(event.pointerType==='mouse'||press!==event.pointerId||button.disabled)return;
    const target=document.elementFromPoint(event.clientX,event.clientY);if(!target||!button.contains(target)){press=null;return;}
    touchHandled=event.pointerId;const result=performHistory(direction);traceHistoryInput(button,direction,result==='accepted'?'accepted':'rejected',event,result);
  });
  button.onclick=event=>{
    // Chromium/Android can assign a different pointerId to the synthesized
    // click than to the pen's pointerup. A handled pen/touch release always
    // consumes its following compatibility click, regardless of click pointerId.
    // A genuinely new physical press resets touchHandled in pointerdown.
    if(event.detail>0&&touchHandled!==null){touchHandled=null;press=null;event.preventDefault();traceHistoryInput(button,direction,'compatibility-click',event);return;}
    if(event.detail>0&&press===null){blockedHistoryGhostClicks++;event.preventDefault();traceHistoryInput(button,direction,'rejected',event,'outside-press');updateQa();return;}
    press=null;const result=performHistory(direction);traceHistoryInput(button,direction,result==='accepted'?'accepted':'rejected',event,result);
  };
}
bindHistoryButton('undo','undo');bindHistoryButton('compactUndo','undo');bindHistoryButton('redo','redo');bindHistoryButton('compactRedo','redo');

function isTextEditingTarget(target:EventTarget|null){if(!(target instanceof HTMLElement))return false;if(target.closest('[role=combobox]')||target.isContentEditable||target instanceof HTMLTextAreaElement||target instanceof HTMLSelectElement)return true;if(target instanceof HTMLInputElement){return !['button','checkbox','radio','range','submit','reset'].includes(target.type);}return false;}
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&e.defaultPrevented)return;
  if(isTextEditingTarget(e.target)||e.altKey)return;
  const primary=e.ctrlKey||e.metaKey;if(!primary)return;const key=e.key.toLowerCase();
  const undo=key==='z'&&!e.shiftKey,redo=(key==='z'&&e.shiftKey)||(key==='y'&&e.ctrlKey&&!e.metaKey);
  if(!undo&&!redo)return;const direction=undo?'undo':'redo',available=direction==='undo'?surface?.canUndo:surface?.canRedo;
  if(!documentReady||!surface||(surface.inputActive&&!historyPending)||geometryBusy||(!available&&!historyPending))return;e.preventDefault();performHistory(direction);
});

const recentWet=new Map<string,string>();
let penWet='';
function roleOf(id:string){
 const m=wetPresets.find(p=>p.id===id)?.settings.mode;
 return m==='smudge'?'fingerDrag':m==='blur'?'softBlur':m==='mix'?'smudge':'paint';
}
function currentWet(){return activeCanvasTool==='smudge'?wetTools?.recipe()??'':'';}
function wetPaintControls(){
 return currentWet()?wetTools?.controls():undefined;
}
function drawingSizePreset(p:FoundationPreset){
 const wet=wetPaintControls();
 return wet?{...p,size:wet.size,limits:{...p.limits,size:[1,256] as [number,number]},uiSizeRange:[1,256] as [number,number]}:p;
}
function syncDrawingSliders(){
 const p=surface?.preset;if(!p)return;
 const wet=wetPaintControls(),id=currentWet();
 wetState(id);
 const number=byId<HTMLInputElement>('sizeNumber');
 number.step=wet?'1':'any';
 syncBrushSize(byId<HTMLInputElement>('size'),number,drawingSizePreset(p));
 const range=byId<HTMLInputElement>('brushOpacity'),numeric=byId<HTMLInputElement>('brushOpacityNumber');
 const name=wet?'強さ':'不透明度',value=String(wet?.strength??Math.round(p.opacity*100));
 const label=range.labels?.[0];
 if(label&&label.textContent!==name){
  label.textContent=name;
  const row=range.closest('.drawing-opacity');
  row?.querySelector('.workspace-range-minus')?.setAttribute('aria-label',name+'を減らす');
  row?.querySelector('.workspace-range-plus')?.setAttribute('aria-label',name+'を増やす');
 }
 numeric.ariaLabel=name+'の数値';
 range.min=numeric.min=wet?'1':'0';
 range.value=value;
 if(document.activeElement!==numeric)numeric.value=value;
 byId<HTMLOutputElement>('brushOpacityValue').value=value+'%';
}
const {render:renderBrushCatalog,details:brushDetailPane,preview:previewBrush,wetState}=installBrushCatalogView(byId('brush'),id=>{brushUsage.toggleFavorite(id);refreshBrushOptions();},id=>brushUsage.isFavorite(id),applyBrushChange,(id,target)=>{brushUsage.move(id,target);refreshBrushOptions();},()=>{const id=previousPaint();if(id)chooseLibraryBrush(id);},()=>commonStabilization);
function chooseLibraryBrush(id:string,fromTool=false){
 if(!surface||surface.inputActive)return;
 if(wetPresets.some(w=>w.id===id)){
  const role=roleOf(id);
  selectCanvasTool('smudge',()=>{
   recentWet.set(role,id);if(role==='paint'){penWet=id;selectedTool=lastDrawingTool='brush';}
   wetTools?.openPreset(id);brushUsage.markUsed(id);
   const group=byId<HTMLSelectElement>('brushGroup');
   if(fromTool)group.value='tool';
   else if(group.value==='tool'&&role==='paint')group.value='all';
   else if(group.value==='basic'&&role==='paint')group.value='cat:'+wetPresets.find(p=>p.id===id)!.category;
   shellUi.openBox('brushBox');brushDetailPane.show(false);refreshBrushOptions();reflectRailTool();
  },true);
 }else selectPreset(id);
}
let lastBrushList:{source:readonly FoundationPreset[];signature:string}|undefined;
function refreshBrushOptions(){
 if(!surface)return;
 showPrevious();
 const group=byId<HTMLSelectElement>('brushGroup').value as BrushCatalogGroup|'tool';
 const search=group==='tool'?'':byId<HTMLInputElement>('brushSearch').value;
 const wetId=currentWet(),selected=wetId||surface.preset?.id||'';
 // Wet tools are display records only. Never persist them as dry brush presets.
 const model=surface.brushes[0];
 const library=model?[...surface.brushes,...wetPresets.map(w=>({...model,id:w.id,name:w.name,category:w.category,purpose:w.category+' '+w.name}))]:surface.brushes;
 const family=roleOf(wetId);
 if(group==='tool'&&family==='paint')byId<HTMLSelectElement>('brushGroup').value='all';
 const toolOnly=group==='tool';
 const pool=family==='paint'||!toolOnly||search?library:library.filter(b=>roleOf(b.id)===family);
 const matches=filterBrushCatalog(pool,{query:search,group:toolOnly?'all':group,isUser:id=>brushPresets.isUser(id),favoriteIds:brushUsage.favoriteIds,recentIds:brushUsage.recentIds});
 const picker=byId<HTMLSelectElement>('brush');
 const active=library.find(p=>p.id===selected);
 const outside=Boolean(active&&!matches.some(p=>p.id===selected));
 // Preserve all row canvases across documents if filtering, names,
 // selection and favorite marks have not changed.
 const signature=JSON.stringify([group,selected,search,brushUsage.favoriteIds,matches.map(p=>p.id)]);
 if(lastBrushList?.source!==surface.brushes||lastBrushList.signature!==signature||
    picker.options.length!==matches.length+Number(outside)){
   const options=matches.map(preset=>new Option((brushUsage.isFavorite(preset.id)?'★ ':'')+preset.name+
     (brushPresets.isUser(preset.id)?' · 自作':''),preset.id));
   if(active&&outside)options.unshift(new Option('選択中 · '+active.name,active.id));
   picker.replaceChildren(...options);
   if(selected)picker.value=selected;
   renderBrushCatalog(library);
   lastBrushList={source:surface.brushes,signature};
 }else if(selected)picker.value=selected;
 syncDrawingSliders();
 if(wetId)byId('brushBoxSummary').textContent=active?.name??'';
 byId('brushCatalogCount').textContent=matches.length+'本が該当します。'+(outside?'選択中のブラシは引き続き使用できます。':'');
 const favorite=byId<HTMLButtonElement>('brushFavorite');favorite.disabled=!selected;
 favorite.setAttribute('aria-pressed',String(brushUsage.isFavorite(selected)));
 favorite.textContent=brushUsage.isFavorite(selected)?'★ お気に入りを解除':'☆ お気に入り';
}
function refreshBrushCatalog(selectId?:string){
 if(!surface)return;
 surface.setBrushes(currentBrushCatalog());
 refreshBrushOptions();
 if(selectId)selectPreset(selectId);else if(surface.preset)selectPreset(surface.preset.id,false);
}
function selectPreset(id:string,remember=true){
 if(remember){sampleReturn='';holdingColorKey=releasedColorHold=false;temporaryEraserReturn=null;eraseReturn='';}
 canvasToolRequest++;
 if(!surface||surface.inputActive)return;
 if(activeCanvasTool||byId('documentBoxBody').dataset.activeToolPanel==='stroke')leaveCanvasTool();
 surface.setSelectionMode(false);
 surface.panTool=false;byId('panView').setAttribute('aria-pressed','false');
 surface.setEyedropper(false);surface.selectById(id);if(surface.blendMode!=='erase')penWet='';if(remember)brushUsage.markUsed(surface.brushId);
 const pending=brushDrafts.get(id);if(pending)surface.applyPreset(pending);
 surface.setForegroundColor([foreground.current.r,foreground.current.g,foreground.current.b],foreground.opacity);
 const erasing=surface.blendMode==='erase';selectedTool=erasing?'eraser':'brush';
 if(erasing)lastEraserPresetId=surface.brushId;else lastBrushPresetId=surface.brushId;
 lastDrawingTool=selectedTool;refreshBrushOptions();byId<HTMLSelectElement>('brush').value=surface.brushId;
 byId('erase').setAttribute('aria-pressed',String(erasing));byId('paint').setAttribute('aria-pressed',String(!erasing));
 syncPreset();reflectRailTool();
 if(remember)rememberWorkBrush();
}
let brushNotice=0;
function brushMessage(message:string){
 const status=byId('brushLibraryStatus');status.textContent=message;
 clearTimeout(brushNotice);
 brushNotice=window.setTimeout(()=>{status.textContent='';},4500);
}
function bindBrushNumber(input:HTMLInputElement,current:()=>number,apply:(value:number)=>void){
 const applyInput=()=>{
  const value=input.valueAsNumber;
  if(Number.isFinite(value)&&!input.validity.rangeUnderflow&&!input.validity.rangeOverflow&&value!==current())apply(value);
 };
 const reflect=()=>{input.value=String(current());};
 input.addEventListener('input',applyInput);
 input.addEventListener('change',()=>{applyInput();reflect();});
 input.addEventListener('blur',reflect);
 input.addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();input.blur();}});
}
function editBrushParameter(controlId:string,change:(value:number)=>boolean){
 const input=byId<HTMLInputElement>(controlId);
 const changeValue=(number:number)=>{
  if(controlId==='brushOpacity'&&wetPaintControls()){
   if(!surface?.inputActive)wetTools?.adjust(1,number);
   syncDrawingSliders();return;
  }
  if(!Number.isFinite(number)||number<0||number>100||!change(number/100))syncPreset();
 };
 input.addEventListener('input',()=>changeValue(input.valueAsNumber));
 const number=document.getElementById(controlId+'Number') as HTMLInputElement|null;
 if(number)bindBrushNumber(number,()=>input.valueAsNumber,changeValue);
}
for(const [id,change] of [
 ['brushOpacity',(p:FoundationPreset,v:number)=>{p.opacity=v;}],
 ['brushFlow',(p:FoundationPreset,v:number)=>{p.flow=v;}],
 ['brushSpacing',(p:FoundationPreset,v:number)=>{p.spacing.value=v;}],
 ['brushPressure',(p:FoundationPreset,v:number)=>{p.pressure.smoothing=v;}],
 ['brushTexture',(p:FoundationPreset,v:number)=>{p.texture.paper.strength=v;}]
] as const)editBrushParameter(id,value=>applyBrushChange(p=>change(p,value)));
editBrushParameter('brushStabilization',value=>{
 if(surface?.preset?.stabilization.scope!=='common')return applyBrushChange(p=>{p.stabilization.constant=value;});
 if(surface.inputActive){brushMessage('描画中は設定を変更できません。線を離してから調整してください。');return false;}
 commonStabilization=value;
 surface.setCommonStabilization(value);
 rememberWorkBrush();
 try{localStorage.setItem('illustro.common-stabilization.v1',String(value));}catch{}
 syncPreset();
 return true;
});
for(const [id,key] of [['brushAzimuth','azimuth'],['brushTwist','twist']] as const){
 byId<HTMLInputElement>(id).addEventListener('change',event=>{
  if(!applyBrushChange(p=>{p.tip[key]=(event.target as HTMLInputElement).checked;}))syncPreset();
 });
}
const brushHooks={
 getPreset:()=>surface?.preset??null,
 edit:applyBrushChange,
 message:brushMessage
};
advancedBrushEditor=installBrushAdvancedEditor(brushHooks);
dynamicsEditor=installBrushDynamicsEditor(brushHooks);
byId<HTMLSelectElement>('brushStabilizationScope').onchange=event=>{
 const choice=(event.target as HTMLSelectElement).value;
 if(!applyBrushChange(p=>{p.stabilization.scope=choice==='common'?'common':'brush';}))syncPreset();
};
const devicePressureInput=byId<HTMLInputElement>('devicePressureSensitivity');
devicePressureInput.value=String(Math.round(devicePressureSensitivity*100));
const pressureLabel=byId<HTMLOutputElement>('devicePressureSensitivityValue');
pressureLabel.textContent=devicePressureSensitivity===0.5?'標準':Math.round(devicePressureSensitivity*100)+'%';
devicePressureInput.oninput=()=>{
 devicePressureSensitivity=Math.max(0,Math.min(1,Number(devicePressureInput.value)/100));
 pressureLabel.textContent=devicePressureSensitivity===0.5?'標準':Math.round(devicePressureSensitivity*100)+'%';
 surface?.setPressureCalibration(devicePressureSensitivity);
 try{localStorage.setItem('illustro.device-pressure-midpoint.v1',String(devicePressureSensitivity));}catch{}
};
byId<HTMLButtonElement>('brushReset').onclick=()=>{
 const current=surface?.preset;if(!current||surface?.inputActive)return;
 brushDrafts.delete(current.id);
 selectPreset(current.id);
 brushMessage('保存済みのブラシ設定に戻しました。');
};
byId<HTMLInputElement>('brushSearch').addEventListener('input',refreshBrushOptions);
byId<HTMLSelectElement>('brushGroup').addEventListener('change',refreshBrushOptions);
byId<HTMLButtonElement>('brushFavorite').onclick=()=>{
 const id=surface?.preset?.id;if(!id)return;
 const active=brushUsage.toggleFavorite(id);refreshBrushOptions();
 brushMessage(active?'お気に入りに登録しました。':'お気に入りを解除しました。');
};
// BRU-004: recover the actual saved Foundation brush, not its current catalog version.
byId<HTMLButtonElement>('brushRecoverLast').onclick=()=>{
 if(!documentReady){brushMessage('作品を開いてから使用してください。');return;}
 let recovered:FoundationPreset|null=null;
 const operations=controller.document.operationsTo();
 for(let i=operations.length-1;i>=0;i--){
  const operation=operations[i]!;
  if(operation.kind!=='brush.stroke'||operation.parameters.seamlessCopy===true)continue;
  const record=operation.parameters.strokeRecord as {preset?:{__foundation?:{preset?:FoundationPreset}}}|undefined;
  if(record?.preset?.__foundation?.preset){recovered=record.preset.__foundation.preset;break;}
 }
 if(!recovered){brushMessage('この作品には取り出せるブラシの線がありません。');return;}
 try{
  const restored=brushPresets.duplicate(recovered,recovered.name+'（作品から）');
  refreshBrushCatalog(restored.id);
  brushMessage('直前に描いた線のブラシ設定を、自作ブラシとして保存しました。');
 }catch(error){brushMessage('ブラシを取り出せません: '+String(error));}
};
byId<HTMLButtonElement>('brushDuplicate').onclick=()=>{
 if(!surface?.preset)return;
 try{const copy=brushPresets.duplicate(surface.preset,surface.preset.name+' のコピー');refreshBrushCatalog(copy.id);brushMessage('自作ブラシを保存しました。この端末で使用できます。');}
 catch(error){brushMessage('複製できません: '+String(error));}
};
byId<HTMLButtonElement>('brushSave').onclick=()=>{
 if(!surface?.preset)return;
 try{
  if(!brushPresets.isUser(surface.preset.id)){
   const created=brushPresets.duplicate(surface.preset,surface.preset.name+' のコピー');
   brushDrafts.delete(surface.preset.id);brushDrafts.delete(created.id);refreshBrushCatalog(created.id);
  }else{const id=surface.preset.id;brushPresets.save(surface.preset);brushDrafts.delete(id);refreshBrushCatalog(id);}
  byId('brushSave').dispatchEvent(new Event('brush-saved'));brushMessage('自作ブラシに保存しました。');
 }catch(error){brushMessage('保存できません: '+String(error));}
};
byId<HTMLButtonElement>('brushRename').onclick=async()=>{
 const preset=surface?.preset;
 if(!preset||!brushPresets.isUser(preset.id))return;
 const title=await appPrompt('ブラシの名前',preset.name,{required:true,maxLength:100});if(title===null)return;
 if(surface?.preset?.id!==preset.id)return;
 try{const draft=structuredClone(preset);draft.name=title.trim();brushPresets.save(draft);refreshBrushCatalog(draft.id);brushMessage('名前を変更しました。');}
 catch(error){brushMessage('名前を変更できません: '+String(error));}
};
byId<HTMLButtonElement>('brushDelete').onclick=async()=>{
 const preset=surface?.preset;
 if(!preset||!brushPresets.isUser(preset.id))return;
 if(surface?.preset?.id!==preset.id)return;
 try{const id=preset.id,saved=brushPresets.userPresets.find(item=>item.id===id)!;
   const draft=brushDrafts.get(id);brushPresets.remove(id);brushDrafts.delete(id);refreshBrushCatalog('foundation-g-pen');brushMessage('自作ブラシを削除しました。');
   const undo=document.createElement('button');undo.type='button';undo.textContent=saved.name+'を元に戻す';undo.dataset.restoreBrush=id;
   undo.onclick=()=>{try{brushPresets.restoreRemoved(saved);if(draft)brushDrafts.set(id,draft);refreshBrushCatalog(id);undo.remove();brushMessage('自作ブラシを元に戻しました。');}catch(error){brushMessage('復元できません: '+String(error));}};
   byId('brushLibraryStatus').after(undo);
 }
 catch(error){brushMessage('削除できません: '+String(error));}
};
byId<HTMLButtonElement>('brushImport').onclick=()=>byId<HTMLInputElement>('brushImportFile').click();
byId<HTMLInputElement>('brushImportFile').onchange=async event=>{
 const input=event.target as HTMLInputElement,file=input.files?.[0];input.value='';if(!file)return;
 try{if(file.size>32*1024*1024)throw Error('ファイルが大きすぎます');const count=brushPresets.importPack(await file.text());refreshBrushCatalog();brushMessage(count+'本のブラシを読み込みました。');}
 catch(error){brushMessage('読み込めません: '+String(error));}
};
byId<HTMLButtonElement>('brushExport').onclick=()=>{
 try{const json=brushPresets.exportPack(),url=URL.createObjectURL(new Blob([json],{type:'application/json'})),anchor=document.createElement('a');
 anchor.href=url;anchor.download='illustro-brushes.json';anchor.click();window.setTimeout(()=>URL.revokeObjectURL(url),1000);brushMessage('自作ブラシを書き出しました。');}
 catch(error){brushMessage('書き出せません: '+String(error));}
};
byId<HTMLSelectElement>('brush').onchange=e=>chooseLibraryBrush((e.target as HTMLSelectElement).value);
const sizeSlider=byId<HTMLInputElement>('size'),sizeNumber=byId<HTMLInputElement>('sizeNumber');
const changeBrushSize=(size:number)=>{
 if(wetPaintControls()){
  if(!surface?.inputActive)wetTools?.adjust(0,size);
  syncDrawingSliders();return;
 }
 if(!applyBrushChange(p=>{p.size=size;}))syncPreset();
};
const sizePreview=byId('brushSizePreview'),sizeCircle=sizePreview.querySelector<HTMLElement>('i')!,sizeLabel=sizePreview.querySelector('output')!;
let sizePreviewTimer:number|undefined,sizePointer:number|null=null;
function hideSizePreview(){window.clearTimeout(sizePreviewTimer);sizePreview.hidden=true;}
function showSizePreview(){
 const view=surface?.viewState;if(!surface||!view)return;
 const size=wetPaintControls()?.size??surface.brushSize,diameter=size*view.zoom,limit=Math.min(view.cssWidth,view.cssHeight)*.72;
 sizeCircle.style.width=sizeCircle.style.height=Math.min(diameter,limit)+'px';
 sizeLabel.textContent=size+' px'+(diameter>limit?'（表示を縮小）':'');
 sizePreview.hidden=false;
 window.clearTimeout(sizePreviewTimer);
 if(sizePointer===null)sizePreviewTimer=window.setTimeout(hideSizePreview,650);
}
sizeSlider.addEventListener('pointerdown',event=>{sizePointer=event.pointerId;showSizePreview();});
const finishSizePreview=(event:PointerEvent)=>{
 if(event.pointerId!==sizePointer)return;
 sizePointer=null;window.setTimeout(()=>{if(sizePointer===null)hideSizePreview();},0);
};
window.addEventListener('pointerup',finishSizePreview);
window.addEventListener('pointercancel',finishSizePreview);
window.addEventListener('blur',()=>{sizePointer=null;hideSizePreview();});
sizeSlider.addEventListener('blur',hideSizePreview);
sizeSlider.addEventListener('input',()=>{
 const preset=surface?.preset;if(!preset)return;
 changeBrushSize(sliderSize(drawingSizePreset(preset),sizeSlider.valueAsNumber));
 showSizePreview();
});
bindBrushNumber(sizeNumber,()=>wetPaintControls()?.size??surface?.preset?.size??sizeSlider.valueAsNumber,changeBrushSize);
for(const [id,handler] of Object.entries({fitView:()=>surface?.fitView(),zoomOut:()=>surface?.zoomView(1/1.25),zoomIn:()=>surface?.zoomView(1.25),view100:()=>surface?.viewAt100(),actualPixels:()=>surface?.actualPixels(),resetRotation:()=>surface?.resetRotation(),flipH:()=>surface?.flipView('x'),flipV:()=>surface?.flipView('y')}))byId<HTMLButtonElement>(id).onclick=handler;
byId<HTMLInputElement>('zoomPercent').onchange=e=>{const n=Number((e.target as HTMLInputElement).value);surface?.setViewZoom(n/100);};
byId<HTMLInputElement>('angleDegree').onchange=e=>{const n=Number((e.target as HTMLInputElement).value);surface?.setViewRotation(n*Math.PI/180);};
// C02 BRU-012 / GST-004: hold E to temporarily use the eraser on PC.
// Preserve the active preset and drawing target, and never switch an in-progress stroke.
function restoreTemporaryEraser(){
 if(!temporaryEraserRestoreRequested)return;
 if(surface?.inputActive){window.setTimeout(restoreTemporaryEraser,32);return;}
 temporaryEraserRestoreRequested=false;
 const previous=temporaryEraserReturn;
 temporaryEraserReturn=null;
 const back=eraseReturn;eraseReturn='';
 if(previous&&!activeCanvasTool&&surface&&documentReady&&selectedTool==='eraser'&&surface.brushes.some(brush=>brush.id===previous)){
  selectPreset(previous);
  if(back)restoreTool(back);
 }
}
document.addEventListener('keydown',event=>{
 if(event.key.toLowerCase()!=='e'||event.repeat||event.altKey||event.ctrlKey||event.metaKey||app.inert||document.querySelector('dialog[open]')
   ||isTextEditingTarget(event.target)||temporaryEraserReturn||!documentReady||!surface
   ||surface.inputActive||(!activeCanvasTool&&selectedTool!=='brush')||(activeCanvasTool&&!rememberTemporaryTool()))return;
 const active=surface.brushId;
 if(!surface.brushes.some(brush=>brush.id===active))return;
 event.preventDefault();
 eraseReturn=rememberTemporaryTool();temporaryEraserReturn=active;
 const brushSize=surface.brushSize;
 try{
  selectPreset(lastEraserPresetId,false);
  if(inputPreferences.eraserSizeLink&&surface.preset){surface.applyPreset({...surface.preset,size:brushSize});syncPreset();}
 }catch{temporaryEraserReturn=null;}
});
const releaseTemporaryEraser=()=>{
 if(!temporaryEraserReturn||temporaryEraserRestoreRequested)return;
 temporaryEraserRestoreRequested=true;restoreTemporaryEraser();
};
document.addEventListener('keyup',event=>{
 if(event.key.toLowerCase()==='e')releaseTemporaryEraser();
});
window.addEventListener('blur',releaseTemporaryEraser);
function updateSeamlessSettings(){
 surface?.setSeamless(byId<HTMLInputElement>('seamless').checked,Number(byId<HTMLSelectElement>('seamlessCount').value));
}
byId<HTMLInputElement>('seamless').onchange=updateSeamlessSettings;
byId<HTMLSelectElement>('seamlessCount').onchange=updateSeamlessSettings;
// C02 BRU-010: ruler changes affect the next stroke, not strokes already in progress.
const directionMode=document.createElement('select');directionMode.id='guideDirectionMode';
for(const [id,label] of [['free','自由な方向'],['snap','水平・垂直・斜めに吸着'],['fixed','指定した角度']])directionMode.add(new Option(label,id));
directionMode.value=guidePreferences.kind==='straight'?(guidePreferences.directionMode??'snap'):guidePreferences.enabled?'fixed':'free';
const directionLabel=document.createElement('label');
directionLabel.append('直線の方向',directionMode);
byId('guideEnabled').closest('label')!.after(directionLabel);
directionMode.onchange=refreshGuideSettings;
byId('guideAngle').addEventListener('input',()=>{directionMode.value='fixed';});
function refreshGuideSettings(){
 guidePreferences=normalizeGuideSettings({
  ...(directionMode.value!=='fixed'?{kind:'straight' as const,directionMode:directionMode.value==='snap'?'snap' as const:'free' as const}:{}),
  enabled:byId<HTMLInputElement>('guideEnabled').checked,
  angle:Number(byId<HTMLInputElement>('guideAngle').value),
  strength:Number(byId<HTMLInputElement>('guideStrength').value)/100,
  applyEraser:byId<HTMLInputElement>('guideApplyEraser').checked
 });
 byId<HTMLOutputElement>('guideStrengthValue').textContent=Math.round(guidePreferences.strength*100)+'%';
 surface?.setGuideSettings(guidePreferences);
 try{localStorage.setItem('illustro.guide-settings.v1',JSON.stringify(guidePreferences));}catch{}
}
byId<HTMLInputElement>('guideEnabled').checked=guidePreferences.enabled;
byId<HTMLInputElement>('guideAngle').value=String(Math.round(guidePreferences.angle));
byId<HTMLInputElement>('guideStrength').value=String(Math.round(guidePreferences.strength*100));
byId<HTMLInputElement>('guideApplyEraser').checked=guidePreferences.applyEraser;
byId<HTMLOutputElement>('guideStrengthValue').textContent=Math.round(guidePreferences.strength*100)+'%';
for(const id of ['guideEnabled','guideAngle','guideStrength','guideApplyEraser'])
 byId<HTMLInputElement>(id).addEventListener('input',refreshGuideSettings);
const referenceToggle=document.getElementById('referencePattern') as HTMLInputElement|null;if(referenceToggle)referenceToggle.onchange=()=>surface?.setReferencePattern(referenceToggle.checked);
byId<HTMLInputElement>('force').onchange=e=>{if(!applyBrushChange(p=>{if(p.forceFade)p.forceFade.enabled=(e.target as HTMLInputElement).checked;}))syncPreset();updateQa();};for(const id of Object.keys(inputPreferences) as (keyof typeof inputPreferences)[]){
 const input=byId<HTMLInputElement>(id);
 input.checked=inputPreferences[id];
 input.onchange=()=>{
  inputPreferences[id]=input.checked;if(surface)applyInputPreferences(surface);
  if(id==='brushCursorEnabled'&&!input.checked)hideBrushCursor();
  if(id==='paintBehind')updateContextBar();
  try{localStorage.setItem('illustro.input-preferences.v1',JSON.stringify(inputPreferences));}catch{}
  updateQa();
 };
}
byId('erase').onclick=()=>selectPreset(lastEraserPresetId);byId('paint').onclick=()=>penWet?chooseLibraryBrush(penWet):selectPreset(lastBrushPresetId);
byId('switchDrawingTool').onclick=()=>byId(lastDrawingTool==='eraser'?'paint':'erase').click();
installWorkspaceControls();
installEditSessions((id,ready)=>{
  if(id==='paint'&&penWet||!surface||surface.inputActive||historyPending||geometryBusy)return false;
  return transformPanel?.prepareInk(ready)??false;
});
document.addEventListener('illustro-draft-change',updateHistoryButtons);
function toggleSelectionMode(){
 if(!surface||!documentReady)return;
 if(selectedTool==='eyedropper')restoreDrawingTool();
 surface.setEyedropper(false);
 surface.panTool=false;byId<HTMLButtonElement>('panView').setAttribute('aria-pressed','false');
 surface.setSelectionMode(!surface.selectingRectangle);
}
function selectCanvasTool(id:string,start?:()=>void,quiet=false){
 const request=++canvasToolRequest,drawing=surface,deadline=performance.now()+15000;
 const open=()=>{
   if(request!==canvasToolRequest||!drawing||surface!==drawing||!documentReady)return;
   if(drawing.inputActive||historyPending||geometryBusy||((id==='move'||id==='transform')&&(transformPanel?.isBusy()||c06Selection?.isPending()))){
     if(performance.now()<deadline)window.setTimeout(open,25);
     else byId('status').textContent='描画が終わってから道具を選び直してください。';
     return;
   }
   if(openCanvasTool(id,quiet))start?.();
 };
 open();
}
byId<HTMLButtonElement>('selection').onclick=()=>selectCanvasTool('selection',()=>c06Selection?.open());
for(const id of ['smudge','softBlur','fingerDrag'])byId(id).onclick=()=>chooseLibraryBrush(recentWet.get(id)??wetPresets.find(w=>roleOf(w.id)===id)!.id,true);
byId('repairInk').onclick=()=>openRepairTool('heal');
byId('brush').addEventListener('wet-edit',()=>{
 if(!currentWet())return;
 shellUi.openBox('documentBox');byId('documentBoxBody').dataset.activeToolPanel='smudge';
 wetTools?.open();
});
function openRepairTool(kind:'clone'|'heal'|'patch'){
  selectCanvasTool('smudge',()=>{wetTools?.openRepair(kind);refreshBrushOptions();reflectRailTool();});
}
byId('smudge').addEventListener('illustro:repair',event=>{
  const kind=(event as CustomEvent<string>).detail;
  if(kind==='clone'||kind==='heal'||kind==='patch')openRepairTool(kind);
});
byId('smartFill').onclick=()=>selectCanvasTool('smartFill',()=>fillPanel?.open());
for(const id of ['transform','move'])byId(id).onclick=()=>selectCanvasTool(id,
 ()=>transformPanel?.open(Boolean(c06Selection?.active()),id==='move'));
byId('rulers').onclick=()=>selectCanvasTool('rulers');
byId('shapes').onclick=()=>studioCommand('shapes');
byId<HTMLButtonElement>('selectionStart').onclick=toggleSelectionMode;
byId<HTMLButtonElement>('selectionClear').onclick=()=>{
 if(c06Selection)c06Selection.clear();
 else surface?.clearRectangleSelection();
 if(surface)byId<HTMLElement>('status').textContent='選択範囲を解除しました。';
};
refreshSelectionControls();

byId<HTMLButtonElement>('open').onclick=()=>{if(homeUi&&!qaMode){homeUi.showNew('file');return;}byId<HTMLInputElement>('openFile').click();};
const workFileInput=byId<HTMLInputElement>('openFile');
workFileInput.multiple=true;
workFileInput.accept+=',.png,.jpg,.jpeg,.webp,.psd,.psb,.ora,.tif,.tiff,.avif,.exr,.heif,.heic,.svg,image/svg+xml';
let openingWorkFiles=false;
workFileInput.onchange=async ()=>{
  const files=Array.from(workFileInput.files??[]);
  workFileInput.value='';
  if(!files.length||openingWorkFiles)return;
  openingWorkFiles=true;
  try{
    if(files.length===1){await openWorkFile(files[0]!);return;}
    if(!await appConfirm(files.length+'件の作品を復元します。同じ作品がある場合は別作品として保存します。続けますか？'))return;
    const failed:string[]=[];
    for(const file of files)if(!await openWorkFile(file,true))failed.push(file.name);
    const summary=(files.length-failed.length)+'件を復元しました。'+
      (failed.length?' 復元できなかったファイル（'+failed.length+'件）：'+failed.join('、'):'');
    byId('status').textContent=summary;
    if(failed.length)homeUi?.notify(summary);
  }finally{openingWorkFiles=false;}
};
async function chooseImportProfile(source:Awaited<ReturnType<typeof importExchange>>){
  const body=document.createElement('div'),label=document.createElement('label'),file=document.createElement('input');
  const status=document.createElement('output'),preview=document.createElement('div');
  status.setAttribute('role','status');file.type='file';file.accept='.icc,.icm';
  let assigned:Uint8Array<ArrayBuffer>|undefined,version=0;
  file.onchange=async()=>{
    const ticket=++version;
    assigned=undefined;preview.replaceChildren();
    try{
      const selected=file.files?.[0];
      if(!selected||selected.size>ICC_LIMIT)throw Error('4MB以内のRGB ICCを選んでください。');
      status.textContent='色を計算しています。';
      const bytes=new Uint8Array(await selected.arrayBuffer()),comparison=await exchangeProfileComparison(source,bytes);
      if(ticket!==version)return;
      assigned=bytes;
      if(comparison)preview.replaceChildren(comparison);
      status.textContent='色を確認し、使う場合は「この色で開く」を押してください。';
    }catch(error){if(ticket===version)status.textContent=error instanceof Error?error.message:String(error);}
  };
  label.append('割り当てるRGB ICC',file);body.append(label,status,preview);
  const choice=await appChoose('読み込んだ画素をどのRGBの色として解釈するか指定できます。作品ではsRGBとして編集します。',
    [{value:'profile',label:'この色で開く'}],body);
  version++;
  if(!choice)return null;
  if(!assigned)throw Error(status.textContent||'有効なRGB ICCを選んでください。');
  return convertExchangeColors(source,true,assigned);
}
async function openWorkFile(file:File,batch=false){
  const exchange=exchangeFormat(file.name);
  if(exchange){
    try{
      let imported=await importExchange(file);
      if(imported.sourceIcc&&!imported.sourceIccBrowserConverted){
        let comparison:HTMLElement|null=null,profileError='';
        try{comparison=await exchangeProfileComparison(imported);}
        catch(error){profileError=error instanceof Error?error.message:String(error);}
        const choice=await appChoose(profileError?'埋め込みICCは保持します。色変換を開始できません。'+profileError:
          '埋め込みICCが見つかりました。見た目を保つためにsRGBへ変換するか、画素値を変えずsRGBとして扱うか選んでください。',[
          ...(profileError?[]:[{value:'convert' as const,label:'プロファイルに従って色を変換'}]),
          {value:'assign' as const,label:'画素値を変えずsRGBを割り当てる'},
          {value:'profile' as const,label:'別のRGB ICCを割り当てる'}],comparison??undefined);
        if(choice===null)return false;
        if(choice==='profile'){
          const result=await chooseImportProfile(imported);
          if(!result)return false;
          imported=result;
        }else imported=await convertExchangeColors(imported,choice==='convert');
      }
      let flatten=false;
      if(imported.warnings.length){
        const message='読み込み時の変更\n'+imported.warnings.slice(0,20).join('\n')+
          (imported.warnings.length>20?'\nほか '+(imported.warnings.length-20)+' 件':'');
        const choice=await appChoose(message,[{value:'layers',label:'編集用に開く'},
          ...(imported.layers.length&&imported.merged?[{value:'flat',label:'統合画像で開く'}]:[]),
          ...(!imported.sourceIcc&&!imported.assignedIcc?[{value:'profile',label:'RGB ICCを割り当てる'}]:[])]);
        if(choice===null)return false;
        if(choice==='profile'){
          const result=await chooseImportProfile(imported);
          if(!result)return false;
          imported=result;
        }
        flatten=choice==='flat';
      }
      if(!qaMode&&!(await prepareWorkSwitch()))return false;
      const {artwork,selected}=createExchangeDocument(imported,flatten);
      const profile=imported.sourceIcc;
      const optionalSections=[
        ...(imported.position?[{id:IMAGE_POSITION_SECTION,type:'application/json',required:false,
          bytes:new TextEncoder().encode(JSON.stringify(imported.position))}]:[]),
        ...(profile&&profile.length<=ICC_LIMIT?[{id:ICC_ORIGINAL_SECTION,type:ICC_ORIGINAL_TYPE,required:false,bytes:profile}]:[]),
        ...(imported.assignedIcc?[{id:ICC_ASSIGNED_SECTION,type:ICC_ORIGINAL_TYPE,required:false,bytes:imported.assignedIcc}]:[]),
        ...(profile||imported.assignedIcc?[{id:ICC_IMPORT_ACTION,type:'text/plain',required:false,
          bytes:new TextEncoder().encode(imported.sourceProfileAction??'decoder-to-srgb')}]:[]),
      ];
      await activateOpened({document:artwork,selectedLayerId:selected,preserved:{manifestExtras:{},optionalSections},
        generationId:'exchange',snapshotRevisionId:artwork.head});
      homeUi?.showEditor();byId('status').textContent='交換用ファイルを新しい作品として開きました。';
      if(!qaMode){scheduleWorkThumbnail();void refreshWorks();}
      return true;
    }catch(error){
      const message='交換用ファイルを開けません。'+(error instanceof Error?error.message:String(error));
      homeUi?.notify(message);byId('status').textContent=message;return false;
    }
  }

  byId('status').textContent='作品ファイルを確認しています。';let opened:PortableOpenResult;
  let migrationCopy=false;
  let migrationSource:(()=>Promise<FrozenExport>)|null=null,migrationNotices:readonly string[]=[];
  try{
    if(await isLegacyStrokeFile(file)){
      const migrated=await convertLegacyStrokeFile(file);
      opened=await persistence.decodePortable(migrated.bytes);
      migrationNotices=migrated.notices;
      if(!await appConfirm('旧Illustroの描線ファイルを別の作品として取り込みます。\n'+migrationNotices.join('\n')+'\n続けますか？'))return;
      migrationCopy=true;
      const converted=opened.document;
      migrationSource=()=>legacySourcePreview(file,converted);
    }else opened=await persistence.decodePortable(new Uint8Array(await file.arrayBuffer()));
  }catch(error){const message='この作品ファイルは安全に読み込めませんでした。'+(error instanceof Error?error.message:String(error));byId('status').textContent=message;homeUi?.notify(message);updateQa();return;}
  if(opened.legacyEditorState){
    const source=opened.legacyEditorState.version===0?'編集状態なし':'編集状態 v1';
    const explanation=opened.legacyEditorState.notices.join('\n');
    const decision=await appConfirm('旧形式の作品です（'+source+' → 編集状態 v2）。\n'+explanation+
      '\n\n元ファイルを変更せず、別の作品として取り込みます。新しい作品ファイルは「別名で保存」から作れます。続けますか？');
    if(!decision)return;
    const original=opened.document;
    migrationSource=async()=>captureExport(original);
    migrationNotices=opened.legacyEditorState.notices;
    const openedCopy=copyOpened(opened,opened.document.root.name.slice(0,4060)+'（形式移行）');
    opened={...openedCopy,preserved:{...openedCopy.preserved,manifestExtras:{
      ...openedCopy.preserved.manifestExtras,legacyMigration:{format:'illustro.container.v1',editorStateVersion:opened.legacyEditorState.version}
    }}};
    migrationCopy=true;
  }
  try{
    if(!qaMode){
      if(!(await prepareWorkSwitch()))return;
      const same=await getWork(opened.document.root.documentId);
      if(same&&batch){
        opened=copyOpened(opened,opened.document.root.name.slice(0,100)+'（バックアップ復元）');
      }else if(same){
        const copyChoice={value:'copy',label:'別作品として複製'} as const;
        const decision=await appChoose(
          '同じ識別番号の作品が'+(same.trashedAt?'ごみ箱に':'マイ作品に')+'あります。\n'
          +'既存の作品と元のファイルはそのまま残ります。',
          same.trashedAt?[copyChoice]:[{value:'existing',label:'既存作品を開く'},copyChoice],
        );
        if(decision===null){byId('status').textContent='作品ファイルの読み込みを取り消しました。';return;}
        if(decision==='existing'){await openWork(same.documentId);return;}
        if(!(await prepareWorkSwitch()))return;
        opened=copyOpened(opened,opened.document.root.name.slice(0,120-'（読み込み）'.length)+'（読み込み）');
      }
    }
    byId('status').textContent='作品を表示しています。';
    await activateOpened(opened,false);
    byId('status').textContent=migrationCopy
      ?'旧形式から移行コピーを開きました。元ファイルは変更していません。新形式を残すには「別名で保存」を押してください。'
      :'作品ファイルを開きました。自動保存を開始しました。';
    homeUi?.showEditor();
    if(migrationSource&&!batch)showMigrationDetails(migrationSource,opened.document,migrationNotices);
    if(!qaMode){scheduleWorkThumbnail();void refreshWorks();}
  }
  catch(error){const message='作品ファイルは正常ですが、表示の復元に失敗しました。'+(error instanceof Error?error.message:String(error));byId('status').textContent=message;homeUi?.notify(message);return false;}
  updateQa();return true;
}
function showMigrationDetails(source:()=>Promise<FrozenExport>,converted:CoreDocument,notices:readonly string[]){
  const dialog=document.createElement('dialog'),section=document.createElement('section');
  const title=document.createElement('h2'),message=document.createElement('p'),status=document.createElement('output');
  title.textContent='旧形式から移行した作品';
  message.textContent='元ファイルは変更されていません。移行コピーを新しい作品ファイルとして保存できます。';
  const details=document.createElement('ul');
  for(const notice of notices){const item=document.createElement('li');item.textContent=notice;details.append(item);}
  const compare=document.createElement('button'),save=document.createElement('button'),close=document.createElement('button');
  compare.type=save.type=close.type='button';
  compare.textContent='移行前後の絵を見比べる';
  save.textContent='新形式で別名保存';
  close.textContent='閉じる';
  const previews=document.createElement('div'),urls:string[]=[],views:Array<()=>void>=[];
  previews.className='artwork-history-previews';
  status.setAttribute('aria-live','polite');
  close.onclick=()=>dialog.close();
  save.onclick=()=>{dialog.close();if(controller.document===converted)void saveWork(true);};
  compare.onclick=async()=>{
    compare.disabled=true;
    status.textContent='移行前後の色・透明度を含む全画素を比較しています。';
    try{
      const fingerprints:VisualFingerprint[]=[];
      for(const [capture,label] of [[source,'移行前'],[async()=>captureExport(converted),'移行コピー']] as const){
        if(!dialog.open)return;
        const frozen=await capture();
        // Render only once for both the visual preview and exact pixel checksum.
        // Keep the first full-size buffer out of scope before replaying the next.
        const output=await (async()=>{
          const pixels=await renderFrozenArtwork(frozen);
          const fingerprint=await fingerprintRenderedPixels(pixels,frozen.width,frozen.height);
          const blob=await encodePng(pixels,frozen.width,frozen.height);
          return {blob,fingerprint,width:frozen.width,height:frozen.height};
        })();
        if(!dialog.open)return;
        fingerprints.push(output.fingerprint);
        const url=URL.createObjectURL(output.blob);urls.push(url);
        const view=createHistoryComparison(url,label,output.width,output.height);
        previews.append(view.figure);views.push(view.dispose);
      }
      status.textContent=fingerprints.length===2&&sameRenderedPixels(fingerprints[0]!,fingerprints[1]!)
        ?'描き出した画像の全画素（色・透明度）が一致しました。元ファイルと移行コピーの比較結果です。'
        :'移行前後の画像データに差があります。両方の絵を見比べ、元ファイルは残してください。';
    }catch(error){
      if(dialog.open)status.textContent='比較を完了できませんでした。'+(error instanceof Error?error.message:'');
    }
  };
  section.append(title,message,details,compare,save,close,status,previews);
  dialog.className='export-dialog artwork-history-dialog';
  dialog.setAttribute('aria-label','旧形式の移行結果');
  dialog.append(section);document.body.append(dialog);
  dialog.addEventListener('close',()=>{for(const dispose of views)dispose();for(const url of urls)URL.revokeObjectURL(url);dialog.remove();},{once:true});
  dialog.showModal();
}
function showExternalSaveConflict(error:ExternalFileConflict,local:CoreDocument){
  const dialog=document.createElement('dialog'),section=document.createElement('section'),title=document.createElement('h2');
  const details=document.createElement('p'),status=document.createElement('output'),previews=document.createElement('div');
  title.textContent='保存先に別の版があります';
  details.textContent=error.changedFile.name+' · '+new Date(error.changedFile.lastModified).toLocaleString(uiLocale());
  status.setAttribute('aria-live','polite');
  previews.className='artwork-history-previews';
  dialog.className='export-dialog artwork-history-dialog';dialog.setAttribute('aria-label',title.textContent);
  const save=document.createElement('button'),compare=document.createElement('button'),close=document.createElement('button');
  save.type=compare.type=close.type='button';
  save.textContent='別名で保存';compare.textContent='版を見比べる';close.textContent='閉じる';
  close.onclick=()=>dialog.close();
  save.onclick=()=>{dialog.close();if(controller.document===local)void saveWork(true);};
  const urls:string[]=[],views:Array<()=>void>=[];
  compare.onclick=async()=>{
    compare.disabled=true;status.textContent='比較画像を準備しています。';
    try{
      const external=await persistence.decodePortable(new Uint8Array(await error.changedFile.arrayBuffer()));
      for(const [artwork,label] of [[local,'作業中の作品'],[external.document,'保存先の作品']] as const){
        if(!dialog.open)return;
        const result=await exportImage(captureExport(artwork),'png');
        if(!dialog.open)return;
        const url=URL.createObjectURL(result.blob);urls.push(url);
        const view=createHistoryComparison(url,label,result.width,result.height);
        previews.append(view.figure);views.push(view.dispose);
      }
      status.textContent='';
    }catch(cause){
      if(dialog.open)status.textContent='比較できませんでした。'+(cause instanceof Error?cause.message:'');
    }
  };
  section.append(title,details,save,compare,close,status,previews);
  dialog.append(section);document.body.append(dialog);
  dialog.addEventListener('close',()=>{
    for(const dispose of views)dispose();
    for(const url of urls)URL.revokeObjectURL(url);
    dialog.remove();
  },{once:true});
  dialog.showModal();
}

async function saveWork(asCopy=false,rescue=false){
  if(!documentReady||!surface)return;
  if(persistence.state.saving){byId('status').textContent='保存中です。';return;}
  const drawing=surface,document=controller.document,layer=controller.selectedLayerId;
  const pending=historyPending
    ? historyNavigation!.barrier().then(()=>drawing.saveBoundary())
    : drawing.hasUncommittedInput?drawing.saveBoundary():undefined;
  byId('status').textContent='作品ファイルを作成しています。';
  try{
    const result=await persistence.save(document,layer,asCopy,pending,drawing.selectedRectangle,step=>{
      byId('saveState').dataset.step=step;
    },rescue);
    byId('status').textContent=explicitSaveStatus(result.output,result.verified,asCopy,formatFileSize(result.byteLength));
    accessibilityFeedback();
  }catch(error){
    if(error instanceof ExternalFileConflict)showExternalSaveConflict(error,document);
    byId('status').textContent=error instanceof DOMException&&error.name==='AbortError'
      ?'保存をキャンセルしました。':(rescue?'救出できませんでした。画像の書き出しで見た目だけを保存できます。':'作品ファイルを保存できませんでした。')+(error instanceof Error?error.message:String(error));
  }
  finally{delete byId('saveState').dataset.step;}
  updateQa();
}
byId('save').onclick=()=>{void saveWork();};
byId('saveCopy').onclick=()=>{void saveWork(true);};

let openingExchange=false;
async function showExchange(artwork:CoreDocument,proof=false){
  if(openingExchange)return;
  openingExchange=true;
  try{
    const {openExchangePanel}=await import('./export/exchangePanel');
    if(!documentReady||controller.document!==artwork||app.inert)return;
    openExchangePanel(artwork,()=>documentReady&&controller.document===artwork,c06Download,savedImagePosition(),proof);
  }catch(error){byId('status').textContent='書き出し画面を開けませんでした。'+String(error);}
  finally{openingExchange=false;}
}
byId<HTMLButtonElement>('exchangeExport').onclick=()=>{
  if(!documentReady)return;
  const artwork=controller.document;
  byId<HTMLDialogElement>('exportDialog').close();
  void showExchange(artwork);
};
const exportDialog=byId<HTMLDialogElement>('exportDialog'),exportFormat=byId<HTMLSelectElement>('exportFormat'),exportQuality=byId<HTMLInputElement>('exportQuality');
const losslessWebp=byId<HTMLInputElement>('exportLosslessWebp');
const exportIccFile=byId<HTMLInputElement>('exportColorProfile'),exportIncludeIcc=byId<HTMLInputElement>('exportIncludeIcc');
const rasterPresetSelect=byId<HTMLSelectElement>('rasterExportPreset'),comparisonHost=byId('exportRasterComparison');
function savedImagePosition(){
  return decodeSavedPosition(persistence.preservedData?.optionalSections.find(section=>section.id===IMAGE_POSITION_SECTION)?.bytes);
}
const includePosition=document.createElement('input');includePosition.type='checkbox';
const positionLabel=document.createElement('label'),positionText=document.createElement('span');
positionLabel.append(includePosition,positionText);
byId('exportPngMetadata').append(positionLabel);
function syncPositionLabel(reset=false){
  const position=savedImagePosition();
  positionLabel.hidden=!position;
  if(reset||!position)includePosition.checked=false;
  positionText.textContent=position?' 読み込み元の位置情報を含める（'+describePosition(position)+'）':'';
}
let outputIcc:Uint8Array|null=null,needsOutputIcc=false,compareGeneration=0,profileRequest=0;
function refreshRasterPresets(selected=''){
  rasterPresetSelect.replaceChildren(new Option('設定を選ぶ',''),...readRasterPresets(localStorage).map(item=>new Option(item.name,item.name)));
  rasterPresetSelect.value=selected;
  byId<HTMLButtonElement>('rasterExportPresetRemove').disabled=!rasterPresetSelect.value;
}
function clearRasterComparison(){compareGeneration++;comparisonHost.hidden=true;comparisonHost.replaceChildren();}
const lastRasterFormat='illustro.lastRasterFormat.v1';
for(const option of exportFormat.options){
  const b=document.createElement('button');b.type='button';b.dataset.format=option.value;
  b.textContent=option.value==='webp'?'WebP':option.value.toUpperCase();
  b.onclick=()=>{exportFormat.value=option.value;exportFormat.dispatchEvent(new Event('change',{bubbles:true}));};
  byId('exportKinds').append(b);
}
function updateExportOptions(){
  for(const b of byId('exportKinds').querySelectorAll('button'))b.ariaPressed=String(b.dataset.format===exportFormat.value);
  byId('exportRun').textContent=(exportFormat.value==='webp'?'WebP':exportFormat.value.toUpperCase())+'を書き出す';
  const f=exportFormat.value as ImageFormat,lossy=f!=='png'&&(f!=='webp'||!losslessWebp.checked);
  byId('exportWebpMode').hidden=f!=='webp';
  byId('exportQualityRow').hidden=!lossy;
  byId('exportDpiRow').hidden=controller.document.root.info.dpi===null;
  byId<HTMLOutputElement>('exportQualityValue').textContent=exportQuality.value+'%';
  byId('exportTransparencyInfo').textContent=f==='jpeg'
    ?'JPEGは透明部分を白にして書き出します。'
    :f==='png'?'PNGは透明度を保ちます。':losslessWebp.checked?'WebPは透明度を保ち、画素を変えずに圧縮します。':'WebPは透明度を保ち、画質を調整できます。';
}
for(const control of [exportFormat,losslessWebp])control.onchange=()=>{clearRasterComparison();updateExportOptions();};
exportQuality.oninput=()=>{updateExportOptions();clearRasterComparison();};
exportDialog.addEventListener('change',clearRasterComparison);
exportIccFile.onchange=async()=>{
  profileRequest++;
  const file=exportIccFile.files?.[0];
  outputIcc=null;needsOutputIcc=!!file;
  byId('exportProfileStatus').textContent='';
  if(!file)return;
  try{
    if(file.size>ICC_LIMIT)throw Error('出力用のICCは4MBまでです。');
    const bytes=new Uint8Array(await file.arrayBuffer());
    if(exportIccFile.files?.[0]!==file)return;
    if(!validIccBytes(bytes)||String.fromCharCode(...bytes.subarray(16,20))!=='RGB ')throw Error('RGBのICCファイルを選んでください。');
    outputIcc=bytes;needsOutputIcc=false;exportIncludeIcc.checked=true;
    byId('exportProfileStatus').textContent=file.name+' に合わせて色を変換してから、そのICCを埋め込みます。';
  }catch(error){
    if(exportIccFile.files?.[0]!==file)return;
    byId('exportProfileStatus').textContent=error instanceof Error?error.message:String(error);
  }
};
rasterPresetSelect.onchange=async()=>{
  const request=++profileRequest;
  const preset=readRasterPresets(localStorage).find(item=>item.name===rasterPresetSelect.value);
  byId<HTMLButtonElement>('rasterExportPresetRemove').disabled=!preset;
  if(!preset)return;
  exportFormat.value=preset.format;exportQuality.value=String(preset.quality);losslessWebp.checked=preset.lossless;
  byId<HTMLInputElement>('exportPixelScale').value=String(preset.scale);
  byId<HTMLInputElement>('exportDpi').checked=preset.dpi;
  byId<HTMLInputElement>('exportIncludeAuthor').checked=preset.author;
  includePosition.checked=!positionLabel.hidden&&preset.position===true;
  byId<HTMLInputElement>('exportCopyright').value=preset.copyright;
  exportIccFile.value='';outputIcc=null;needsOutputIcc=preset.icc==='custom';
  exportIncludeIcc.checked=preset.icc!=='none';
  byId('exportProfileStatus').textContent=needsOutputIcc?'出力用RGB ICCを選んでください。':'';
  updateExportOptions();
  if(preset.icc==='custom'&&preset.profileKey){
    try{
      const stored=await readSavedExportProfile(preset.profileKey);
      if(request!==profileRequest||!exportDialog.open)return;
      if(!stored||!validIccBytes(stored))throw Error('保存したICCを読み込めません。ファイルをもう一度選んでください。');
      outputIcc=stored;needsOutputIcc=false;
      byId('exportProfileStatus').textContent='設定に保存されたICCを使用します。';
    }catch(error){
      if(request===profileRequest)byId('exportProfileStatus').textContent=error instanceof Error?error.message:String(error);
    }
  }
};
byId<HTMLButtonElement>('rasterExportPresetSave').onclick=async()=>{
  const name=await appPrompt('書き出し設定の名前',rasterPresetSelect.value,{required:true,maxLength:80});
  if(!name||!exportDialog.open)return;
  try{
    const scale=byId<HTMLInputElement>('exportPixelScale');
    if(!scale.value||!scale.validity.valid)throw Error('整数倍の拡大率を1〜8で指定してください。');
    const old=readRasterPresets(localStorage).find(item=>item.name===name.trim());
    const profileKey=exportIncludeIcc.checked&&outputIcc?crypto.randomUUID():undefined;
    if(profileKey&&outputIcc)await saveExportProfile(profileKey,outputIcc);
    try{writeRasterPreset(localStorage,{name,format:exportFormat.value as ImageFormat,quality:exportQuality.valueAsNumber,
      scale:scale.valueAsNumber,lossless:losslessWebp.checked,dpi:byId<HTMLInputElement>('exportDpi').checked,
      icc:exportIncludeIcc.checked?(outputIcc||needsOutputIcc?'custom':'srgb'):'none',
      author:byId<HTMLInputElement>('exportIncludeAuthor').checked,position:includePosition.checked,
      copyright:byId<HTMLInputElement>('exportCopyright').value,
      ...(profileKey?{profileKey}:{})});}
    catch(error){if(profileKey)void deleteExportProfile(profileKey).catch(()=>{});throw error;}
    if(old?.profileKey)void deleteExportProfile(old.profileKey).catch(()=>{});
    refreshRasterPresets(name.trim());
    byId('exportStatus').textContent='書き出し設定を保存しました。';
  }catch(error){byId('exportStatus').textContent=error instanceof Error?error.message:String(error);}
};
byId<HTMLButtonElement>('rasterExportPresetRemove').onclick=()=>{
  try{
    const old=readRasterPresets(localStorage).find(item=>item.name===rasterPresetSelect.value);
    removeRasterPreset(localStorage,rasterPresetSelect.value);refreshRasterPresets();
    if(old?.profileKey)void deleteExportProfile(old.profileKey).catch(()=>{});
  }
  catch(error){byId('exportStatus').textContent=error instanceof Error?error.message:String(error);}
};
updateExportOptions();
function showStudioExport(){
  if(!documentReady)return;
  byId('exportStatus').textContent='';
  clearRasterComparison();refreshRasterPresets();profileRequest++;
  let last:string|null=null;
  try{last=localStorage.getItem(lastRasterFormat);}catch{/* Local preferences unavailable. */}
  exportFormat.value=last&&['png','jpeg','webp'].includes(last)?last:'png';
  exportIncludeIcc.checked=exportIncludeIcc.defaultChecked;
  byId<HTMLInputElement>('exportPixelScale').value='1';
  for(const section of exportDialog.querySelectorAll('details'))section.open=false;
  exportIccFile.value='';outputIcc=null;needsOutputIcc=false;
  byId('exportProfileStatus').textContent='';
  byId<HTMLInputElement>('exportIncludeAuthor').checked=false;
  byId<HTMLInputElement>('exportCopyright').value='';
  const inspected=surface?.inspectedLayer;
  const scope=byId<HTMLSelectElement>('exportLayerScope');
  scope.value='artwork';
  const soloOption=byId<HTMLOptionElement>('exportSoloOption');
  soloOption.disabled=!inspected;
  soloOption.textContent=inspected?inspected.name+'だけ':'単独表示レイヤーだけ';
  byId<HTMLOptionElement>('exportSelectionOption').disabled=!c06Selection?.active();
  byId<HTMLOptionElement>('exportActiveLayer').textContent=controller.selectedLayer.name+'だけ';
  updateExportOptions();
  syncPositionLabel(true);
  exportDialog.showModal();
};
byId<HTMLButtonElement>('exportImage').onclick=showStudioExport;
const exportSeparateLayers=document.createElement('button');exportSeparateLayers.type='button';
exportSeparateLayers.textContent='層ごと';exportSeparateLayers.ariaLabel='レイヤーを別々の画像に書き出す';
byId('exchangeExport').textContent='PSDなど';
byId('exportPurpose').append(exportSeparateLayers,byId('exchangeExport'));
byId('exportSingle').onclick=()=>byId('exportKinds').querySelector<HTMLButtonElement>('[aria-pressed=true]')?.focus();
byId('exportLayerScopeRow').before(byId('exportTransparencyInfo'));
byId('exportDpiRow').after(byId('exportWebpMode'),byId('exportQualityRow'));
exportSeparateLayers.onclick=async()=>{
  if(!documentReady||exportBusy||!exportDialog.open)return;
  const artwork=controller.document;
  try{
    const [{openLayerBatch}]=await Promise.all([import('./export/layerBatch'),historyNavigation?.barrier()]);
    if(controller.document!==artwork||!exportDialog.open)return;
    const ids=new Set<LayerId>(layerBatchIds);if(!ids.size)ids.add(controller.selectedLayerId);
    openLayerBatch(artwork,ids);
    exportDialog.close();
  }catch(error){byId('exportStatus').textContent=error instanceof Error?error.message:String(error);}
};
byId<HTMLButtonElement>('exportCancel').onclick=()=>{if(!exportBusy)exportDialog.close();};
// Freeze the committed raster, never the display canvas. Bound readback
// memory and retain deterministic replay on unsupported/complex scenes.
async function liveSnapshot(doc:CoreDocument,drawing:BrushSurface,solo?:LayerId):Promise<FrozenExport|null>{
  const revision=doc.head,root=doc.root,{width,height}=root;
  if(drawing.backend!=='WebGL2'||drawing.busy||drawing.hasUncommittedInput||root.colorProfileId!=='srgb'||width*height<262144)return null;
  const layers=captureExportLayers(root,solo);
  if(layers.some(l=>l.clipSurfaceId||l.mask||l.isolation||l.blend?.effect?.enabled||l.blend?.adjustment||l.blend?.gradientMap))return null;
  const plan=doc.rasterReplayPlan(revision);
  if(plan.followsGeometry)return null;
  const occupied=new Set(plan.seededLayers);
  for(const op of plan.operations)if(op.kind==='brush.stroke'&&op.targetEntityIds[0])occupied.add(op.targetEntityIds[0]);
  const ids=root.rootLayerIds.filter(id=>occupied.has(id)&&(!solo||id===solo)&&!root.getLayer(id).baseColor);
  if(!ids.length||width*height*4*ids.length>128*1024*1024)return null;
  const images=await drawing.captureDocumentLayers(new Set(ids));
  if(doc.head!==revision||surface!==drawing||drawing.busy||drawing.hasUncommittedInput)throw Error('作品が変わったため、もう一度実行してください。');
  return {revision,width,height,name:root.name,colorProfileId:root.colorProfileId,layers,strokes:[],
    basePixels:ids.map(id=>({surfaceId:root.getLayer(id).surface.descriptor.surfaceId,pixels:images.get(id)!}))};
}

async function captureRasterExport(){
  const artwork=controller.document,format=exportFormat.value as ImageFormat,quality=exportQuality.valueAsNumber/100;
  const scope=byId<HTMLSelectElement>('exportLayerScope').value;
  const scale=byId<HTMLInputElement>('exportPixelScale');
  if(!scale.value||!scale.validity.valid)throw Error('整数倍の拡大率は1〜8で指定してください。');
  if(exportIncludeIcc.checked&&needsOutputIcc&&!outputIcc)throw Error('出力用のRGB ICCを選んでください。');
  const drawing=surface;
  await historyNavigation?.barrier();
  if(drawing?.hasPendingStrokes)await drawing.settleStrokes();
  if(surface!==drawing||controller.document!==artwork||!exportDialog.open)throw Error('書き出し対象が変わりました。');
  const solo=surface?.inspectedLayer;
  if(scope==='solo'&&!solo)throw Error('単独表示を切り替えたため、書き出し範囲を選び直してください。');
  const selection=scope==='selection'?c06Selection?.active():null;
  if(scope==='selection'&&!selection)throw Error('書き出す範囲を選んでください。');
  const layer=scope==='active'?controller.selectedLayer.id:scope==='solo'?solo?.id:undefined;
  const dpi=artwork.root.info.dpi,position=includePosition.checked?savedImagePosition():undefined;
  const options:ImageExportOptions={pixelScale:scale.valueAsNumber,losslessWebp:losslessWebp.checked,
    ...(selection?{selection}:{}),...(dpi!==null&&byId<HTMLInputElement>('exportDpi').checked?{dpi}:{}),
    pngMetadata:{includeIcc:exportIncludeIcc.checked,...(position?{position}:{}),...(exportIncludeIcc.checked&&outputIcc?{iccProfile:outputIcc}:{}),
      ...(byId<HTMLInputElement>('exportIncludeAuthor').checked?{author:artwork.root.info.author}:{}),
      copyright:byId<HTMLInputElement>('exportCopyright').value}};
  const fixed=drawing?await liveSnapshot(artwork,drawing,layer):null;
  return {fixed:fixed??captureExport(artwork,layer),format,quality,options};
}
const compareRaster=byId<HTMLButtonElement>('exportCompareRaster'),runRaster=byId<HTMLButtonElement>('exportRun');
compareRaster.onclick=async()=>{
  if(!exportDialog.open||compareRaster.disabled||runRaster.disabled)return;
  clearRasterComparison();
  const generation=compareGeneration;
  compareRaster.disabled=runRaster.disabled=true;
  byId('exportStatus').textContent='比較用に画像を作っています。';
  try{
    const {fixed,format,quality,options}=await captureRasterExport();
    const result=await exportImage(fixed,format,quality,{...options,comparison:(original,compressed)=>{
      if(generation!==compareGeneration||!exportDialog.open)return;
      for(const [label,pixels] of [['元の絵',original],['書き出した画像',compressed]] as const){
        const item=document.createElement('figure'),caption=document.createElement('figcaption'),canvas=document.createElement('canvas');
        item.style.cssText='margin:0;overflow:auto';caption.textContent=label;
        canvas.width=pixels.width;canvas.height=pixels.height;canvas.setAttribute('aria-label',label);
        canvas.getContext('2d')?.putImageData(pixels,0,0);item.append(caption,canvas);comparisonHost.append(item);
      }
      comparisonHost.hidden=false;
    }});
    if(generation===compareGeneration&&exportDialog.open)
      byId('exportStatus').textContent='中央を原寸で比較しています。画像全体は '+result.width+' × '+result.height+
        ' px、'+formatFileSize(result.blob.size)+' です。';
  }catch(error){if(generation===compareGeneration)byId('exportStatus').textContent=error instanceof Error?error.message:String(error);}
  finally{compareRaster.disabled=runRaster.disabled=false;}
};
runRaster.onclick=async()=>{
  if(exportBusy||!documentReady||runRaster.disabled)return;
  runRaster.disabled=true;
  let job:Awaited<ReturnType<typeof captureRasterExport>>;
  try{job=await captureRasterExport();}
  catch(error){runRaster.disabled=false;byId('exportStatus').textContent=error instanceof Error?error.message:String(error);return;}
  const {fixed,format,quality,options}=job;
  const filename=exportFileName(fixed.name,format);
  exportBusy=true;exportError=null;byId<HTMLButtonElement>('exportRun').disabled=true;byId<HTMLButtonElement>('exportCancel').disabled=true;
  // A modal dialog would block canvas input during encoding; close it before heavy work.
  exportDialog.close();byId('status').textContent='画像を書き出しています。描画は続けられます。';
  byId('exportStatus').textContent='画像を書き出しています。描画は続けられます。';updateQa();
  try{
    const result=await exportImage(fixed,format,quality,options);
    // Download works on Android and on browsers without the File System Access API.
    const url=URL.createObjectURL(result.blob),anchor=document.createElement('a');
    anchor.href=url;anchor.download=filename;anchor.hidden=true;document.body.append(anchor);anchor.click();anchor.remove();
    window.setTimeout(()=>URL.revokeObjectURL(url),60000);
    try{localStorage.setItem(lastRasterFormat,format);}catch{/* Download is independent from preferences. */}
    const {blob,...evidence}=result;lastExport={...evidence,downloadBytes:blob.size};exportCount++;
    byId('exportStatus').textContent=filename+' を作成しました（'+result.width+'×'+result.height+'ピクセル、'+formatFileSize(blob.size)+'）。作品ファイルの保存状態は変わりません。';
    byId('status').textContent='画像を書き出しました（'+result.width+'×'+result.height+'ピクセル、'+formatFileSize(blob.size)+'）。引き続き描画できます。';
    accessibilityFeedback();
  }catch(error){
    exportError=error instanceof Error?error.message:String(error);
    byId('exportStatus').textContent='画像を書き出せませんでした。'+exportError;
    byId('status').textContent='書き出しに失敗しました。作品は変更されていません。';
  }finally{
    exportBusy=false;byId<HTMLButtonElement>('exportRun').disabled=false;byId<HTMLButtonElement>('exportCancel').disabled=false;updateQa();
  }
};

async function recoverCandidate(candidate:Candidate):Promise<boolean>{
  if(!qaMode&&!(await prepareWorkSwitch()))return false;
  byId('status').textContent='作業途中の状態を確認しています。';
  try{
    const recovered=await persistence.recover(candidate);
    const artwork=qaMode?recovered.document:recovered.document.forkCopy(recovered.document.root.name.slice(0,4070)+'（復元コピー）');
    const opened:PortableOpenResult={document:artwork,selectedLayerId:recovered.selectedLayerId,preserved:{manifestExtras:{},optionalSections:[]},
      generationId:'recovery',snapshotRevisionId:artwork.head,selection:recovered.selection,...(recovered.projectionCache?{projectionCache:recovered.projectionCache}:{})};
    await activateOpened(opened,true);
    if(!qaMode){await refreshWorks();void refreshRecoveryCandidates();}
    else recoveryCandidates=[];
    byId('status').textContent=qaMode?'自動保存された最新の作業状態へ戻しました。':'復元した状態を別の作品として開きました。';
    updatePersistenceDisplay();updateQa();return true;
  }catch(error){
    const message='作業途中の状態を戻せませんでした。'+(error instanceof Error?error.message:String(error));
    byId('status').textContent=message;homeUi?.notify(message);updatePersistenceDisplay();updateQa();return false;
  }
}
byId<HTMLButtonElement>('recover').onclick=()=>{
  if(homeUi&&!qaMode){homeUi.showRecovery();return;}
  const candidate=recoveryCandidates.find(item=>BigInt(item.protectedThrough)>0n);
  if(candidate)void recoverCandidate(candidate);
};
async function refreshRecoveryCandidates(){
  try{const values=await persistence.listRecoveryCandidates();recoveryCandidates=values;updatePersistenceDisplay();homeUi?.setRecoveryCandidates(values);if(recoveryCandidates.some(candidate=>BigInt(candidate.protectedThrough)>0n)&&!documentReady)byId('status').textContent='自動保存から戻せる作業があります。';}catch{}
}
function showStorageError(error:unknown){
 const detail=error instanceof Error?error.message:String(error);
 const text=/no space|quota|short OPFS/i.test(detail)?'保存容量が不足しています。作品を閉じずに救出してください。':
   detail.includes('stored block collision')?'保存データが一致しません。上書きを止めました。作品ファイルに救出してください。':
   'アプリ内に保存できませんでした。'+detail;
 if(persistenceState?.storageError===detail)lastStorageNotice=text;
 byId('status').textContent=text;homeUi?.notify(text);}
async function refreshWorks(){try{const result=await persistence.listWorks();works=result.works;lastWorkId=result.lastWorkId;homeUi?.setWorks(works,lastWorkId);scheduleThumbnailRepair();}catch(error){showStorageError(error);}}
// Missing previews for closed artworks are rebuilt from verified saved tiles,
// 16 at a time, while Home is visible. The input/UI path always takes priority.
function scheduleThumbnailRepair(delay=750){
  if(qaMode||!app.inert||thumbnailRepairRunning||thumbnailRepairTimer!==null)return;
  const candidate=works.find(w=>w.thumbnailRevision!==w.revisionId&&
    !thumbnailRepairSkipped.has(w.documentId+':'+w.revisionId));
  if(!candidate)return;
  thumbnailRepairTimer=window.setTimeout(()=>{
    thumbnailRepairTimer=null;
    if(!app.inert)return;
    if(document.hidden||surface?.busy||historyPending||geometryBusy||workSwitchBusy||
      document.querySelector('dialog[open]')||!works.some(w=>w.documentId===candidate.documentId&&w.revisionId===candidate.revisionId&&w.thumbnailRevision!==w.revisionId)){
      scheduleThumbnailRepair(800);return;
    }
    thumbnailRepairRunning=true;
    void persistence.repairThumbnail(candidate.documentId).then(result=>{
      if(result.state==='unavailable')thumbnailRepairSkipped.add(candidate.documentId+':'+candidate.revisionId);
      if(result.state==='complete'||result.state==='current')void refreshWorks();
    }).catch(error=>{thumbnailRepairSkipped.add(candidate.documentId+':'+candidate.revisionId);console.warn('Saved preview repair deferred:',error);})
      .finally(()=>{thumbnailRepairRunning=false;if(app.inert)scheduleThumbnailRepair(60);});
  },delay);
}
function copyOpened(opened:PortableOpenResult,name:string):PortableOpenResult{
  const snapshot=opened.document.capturePersistenceSnapshot(),document=CoreDocument.restore({snapshot:namedSnapshot(snapshot,name,crypto.randomUUID()),blockPayloads:opened.document.persistenceBlockPayloads(snapshot)});
  return {...opened,document,snapshotRevisionId:document.head,generationId:'copy'};
}
// A new blank work needs no expensive full-resolution GPU readback.
// A pristine canvas is a solid color, so its preview never needs a new
// OffscreenCanvas/2D graphics context. On software GPUs that allocation was
// blocking the CREATE button for seconds, after the drawing host was ready.
// Both PNGs are exact, 1x1 RGBA images (white and transparent respectively).
const EMPTY_PREVIEW_PNG={
  white:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP4////fwAJ+wP99djxmgAAAABJRU5ErkJggg==',
  transparent:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNgYGBgAAAABQABeqhXUAAAAABJRU5ErkJggg=='
} as const;
async function storeBlankThumbnail(documentId:string,revisionId:string,background:'transparent'|'white'){
  try{
    const png=Uint8Array.from(atob(EMPTY_PREVIEW_PNG[background]),character=>character.charCodeAt(0));
    await persistence.storeThumbnail(documentId,revisionId,new Blob([png],{type:'image/png'}));
  }catch(error){console.warn('Initial thumbnail deferred:',error);}
}
async function createWorkThumbnail(){
  if(qaMode||!documentReady||!surface||surface.busy)return;
  const active=surface,doc=controller.document,revision=doc.head,documentId=doc.root.documentId;
  if(works.some(work=>work.documentId===documentId&&work.thumbnailRevision===revision))return;
  const blob=await active.captureWorkThumbnail();
  if(surface===active&&controller.document===doc&&doc.head===revision)await persistence.storeThumbnail(documentId,revision,blob);
}
// Never block opening or leaving a work on thumbnail generation. Retry busy GPU
// reads while Home is active, instead of silently abandoning the only attempt.
function scheduleWorkThumbnail(delay=120){
  if(qaMode||!documentReady||!surface)return;
  if(thumbnailTimer!==null)clearTimeout(thumbnailTimer);
  thumbnailTimer=window.setTimeout(()=>{
    thumbnailTimer=null;
    const retry=()=>{
      if(!app.inert||thumbnailRetryCount>=12)return;
      thumbnailRetryCount++;
      scheduleWorkThumbnail(Math.min(4000,250*2**Math.min(thumbnailRetryCount,4)));
    };
    const run=async()=>{
      if(!app.inert||!documentReady||!surface)return;
      if(documentActivationPending||workSwitchBusy||byId<HTMLDialogElement>('ihNewDialog').open||thumbnailInProgress||projectionCheckpointBusy||surface.busy){retry();return;}
      thumbnailInProgress=true;
      try{await createWorkThumbnail();thumbnailRetryCount=0;await refreshWorks();}
      catch(error){console.warn('Thumbnail update deferred:',error);retry();}
      finally{thumbnailInProgress=false;}
    };
    const idle=(window as Window&{requestIdleCallback?:(callback:()=>void,options?:{timeout:number})=>number}).requestIdleCallback;
    if(idle)idle(()=>{void run();},{timeout:1500});else void run();
  },delay);
}
async function prepareWorkSwitch(){
  if(!documentReady)return true;
  if(persistence.state.saving){homeUi?.notify('作品ファイルの保存が終わってから切り替えてください。描画は続けられます。');return false;}
  if(surface?.busy||historyPending||geometryBusy){homeUi?.notify('描いている線や操作が終わってから切り替えてください。');return false;}
  const wasInert=app.inert;app.inert=true;
  try{librarySaving=true;flushBrushStateWrites();await persistence.barrier();return true;}
  catch(error){showStorageError(error);return false;}finally{app.inert=wasInert;librarySaving=false;updatePersistenceDisplay();}
}
async function openWork(id:string):Promise<boolean>{
  const started=performance.now();
  if(workSwitchBusy||documentActivationPending||byId<HTMLButtonElement>('new').disabled)return false;workSwitchBusy=true;
  try{if(documentReady&&controller.document.root.documentId===id){homeUi?.showEditor();measureCanvasStage('same-work-return',started);return true;}
    if(!(await prepareWorkSwitch()))return false;
    const loaded=await persistence.loadWork(id);
    try{await activateOpened(loaded.opened,false,loaded.entry.writerEpochId,null,!loaded.fallback);}
    catch(error){
      showStorageError(error);
      const version=loaded.fallback?'前の正常な保存':'読み込めた保存内容';
      let preview:HTMLElement|undefined;
      try{
        const scene=captureExport(loaded.opened.document);
        const scale=Math.min(1,680/scene.width,540/scene.height);
        const w=Math.max(1,Math.round(scene.width*scale)),h=Math.max(1,Math.round(scene.height*scale));
        preview=artworkComparison(w,h,[{label:version+'（閲覧のみ）',pixels:await artworkPreviewPixels(scene,w,h)}]);
      }catch{/* A missing preview must not prevent export of the verified document. */}
      const choice=await appChoose('編集を開始できません。'+version+'をレイヤー付きで書き出せます。',[
        {value:'export',label:'作品ファイルに救出'},{value:'back',label:'ホームへ戻る'}
      ],preview);
      if(choice==='export'){
        await persistence.exportLoadedWork(loaded.opened);
        homeUi?.notify('ダウンロードを開始しました。保存先で作品ファイルを確認してください。');
      }
      return false;
    }
    homeUi?.showEditor();measureCanvasStage('open-to-editable',started);window.setTimeout(()=>void refreshWorks(),0);
    if(loaded.fallback)homeUi?.notify('最新の保存を読み込めなかったため、前の正常な保存から開きました。');return true;
  }catch(error){showStorageError(error);return false;}finally{workSwitchBusy=false;}
}
if(!qaMode){
  // The editor is inert while Home is active. Keep the native file picker outside
  // that subtree so a genuine Home button press may open the OS picker.
  document.body.append(byId<HTMLInputElement>('openFile'));
  homeUi=installHomeShell(app,{
    createDocument,
    onBlankDraftChange:(w,h,title,background,dpi,author,description)=>beginBlankWarmup(w,h,title,background,dpi,author,description),
    onEditorVisible:()=>{surface?.refreshVisibleViewport();scheduleLayerDrawingThumbnail();},
    openFile:()=>byId<HTMLInputElement>('openFile').click(),
    resume:async(documentId,writerEpochId)=>{
      if(!(await prepareWorkSwitch()))return false;
      const candidate=recoveryCandidates.find(item=>item.documentId===documentId&&item.writerEpochId===writerEpochId);
      return candidate?recoverCandidate(candidate):false;
    },
    prepareHome:async()=>{thumbnailRetryCount=0;thumbnails.update(null);scheduleWorkThumbnail();void refreshWorks();
      const priorSurface=surface;
      // Start durable protection after the Home screen has had a chance to paint.
      window.setTimeout(()=>{
        if(surface!==priorSurface||documentActivationPending||workSwitchBusy)return;
        void persistence.barrier().then(()=>{
          if(surface!==priorSurface||documentActivationPending||!app.inert)return;
          if(!byId<HTMLDialogElement>('ihNewDialog').open)void createProjectionCheckpoint();
          return refreshWorks();
        }).catch(showStorageError);
      },40);
      return true;},
    listWorks:async()=>{const result=await persistence.listWorks();works=result.works;lastWorkId=result.lastWorkId;return {works,lastWorkId};},
    openWork,
    exportWorks:entries=>void import('./export/batchExport').then(({openBatchExport})=>openBatchExport(entries,async id=>{
      if(documentReady&&controller.document.root.documentId===id){
        await persistence.barrier();
        if(controller.document.root.documentId===id)return controller.document;
      }
      return (await persistence.loadWork(id)).opened.document;
    })).catch(error=>homeUi?.notify('書き出し画面を開けませんでした。'+String(error))),
    readThumbnail:(id,revisionId)=>persistence.readThumbnail(id,revisionId),
    previewRecovery:async(documentId,writerEpochId)=>{
      const candidate=recoveryCandidates.find(item=>item.documentId===documentId&&item.writerEpochId===writerEpochId);
      if(!candidate)throw new Error('作業の復元元が見つかりません。');
      const {document}=await persistence.recover(candidate,true);
      return historyThumbnail(document,document.head);
    },
    renameWork:async(id,name)=>{
      const isOpen=documentReady&&controller.document.root.documentId===id;
      if(isOpen&&!(await prepareWorkSwitch()))throw new Error('現在の操作が終わってから名前を変更してください。');
      await persistence.renameWork(id,name);
      if(isOpen){const loaded=await persistence.loadWork(id);await activateOpened(loaded.opened,false,loaded.entry.writerEpochId);}
      await refreshWorks();
    },
    duplicateWork:async(id,defer)=>{
      if(!(await prepareWorkSwitch()))throw new Error('現在の作品を保存できませんでした。');
      if(documentReady&&controller.document.root.documentId===id)
        await c05References.flush();
      const loaded=await persistence.loadWork(id);
      let copy=copyOpened(loaded.opened,loaded.entry.name+' のコピー');
      // Copy the latest reference placements BEFORE exposing the new work.
      // Keep the image bytes in the shared asset library: they are not
      // deleted by a placement removal or by ordinary artwork duplication.
      const copied=await copyReferenceBoard(id,copy.document.root.documentId);
      if(copied>0){
        // A stale embedded board from a previous file import must not pop up
        // and replace the newer local placements we just copied.
        copy={...copy,preserved:{...copy.preserved,optionalSections:
          copy.preserved.optionalSections.filter(section=>section.id!=='c05.reference-board')}};
      }
      await activateOpened(copy);
      if(copied>0)homeUi?.notify(copied+'枚の参考資料を含めて作品を複製しました。');
      if(!defer)await refreshWorks();
    },
    deleteWork:async(id,defer)=>{
      if(documentReady&&controller.document.root.documentId===id){
        if(!(await prepareWorkSwitch()))throw Error('現在の作品を保存してからゴミ箱へ移してください。');
      }
      await persistence.deleteWork(id);
      if(documentReady&&controller.document.root.documentId===id){
        surface?.destroy();surface=null;documentReady=false;resetCheckpointTracking();
      }
      if(!defer)await refreshWorks();
    },
    listTrashedWorks:async()=>(await listLocalWorks(true)).filter(work=>!!work.trashedAt),
    restoreWork:async id=>{await persistence.restoreWork(id);await refreshWorks();},
    purgeWork:async id=>{await persistence.purgeWork(id);await refreshWorks();},
    updateWorkCatalog:async(id,changes,defer)=>{await updateLocalCatalog(id,changes);if(!defer)await refreshWorks();},
    resetWorks:async()=>{
      if(workSwitchBusy||!(await prepareWorkSwitch()))throw new Error('現在の操作が終わってから初期化してください。');
      workSwitchBusy=true;
      try{
        if(thumbnailTimer!==null){clearTimeout(thumbnailTimer);thumbnailTimer=null;}
        if(thumbnailRepairTimer!==null){clearTimeout(thumbnailRepairTimer);thumbnailRepairTimer=null;}
        surface?.destroy();surface=null;documentReady=false;resetCheckpointTracking();
        await persistence.resetWorks();
        works=[];lastWorkId=null;recoveryCandidates=[];thumbnailRetryCount=0;thumbnailRepairSkipped.clear();
        homeUi?.setRecoveryCandidates([]);await refreshWorks();updateHistoryButtons();
      }finally{workSwitchBusy=false;}
    },
    hasDocument:()=>documentReady,
  });
  byId<HTMLButtonElement>('home').onclick=()=>{void homeUi?.showHome();};
  // Warm exactly the size saved in the new-work dialog, not a hard-coded
  // 512×384 document. High-resolution users would otherwise compile a throwaway
  // renderer before the 4000×4000 renderer was even requested.
  window.setTimeout(()=>{
    // Other home routes and an open size chooser have their own load path.
    // Do not race a gallery/library restore or an in-flight draft change.
    if(initialBlankWarmup||location.hash!=='#home'||byId<HTMLDialogElement>('ihNewDialog').open||document.hidden)return;
    try{
      const unit=byId<HTMLSelectElement>('ihNewUnit').value as 'px'|'mm';
      const selected=resolveDocumentDimensions(
        Number(byId<HTMLInputElement>('ihNewWidth').value),
        Number(byId<HTMLInputElement>('ihNewHeight').value),
        unit,Number(byId<HTMLInputElement>('ihNewDpi').value));
      beginBlankWarmup(selected.width,selected.height,
        byId<HTMLInputElement>('ihNewName').value,
        byId<HTMLSelectElement>('ihNewBackground').value as 'transparent'|'white',
        selected.dpi,
        byId<HTMLInputElement>('ihNewAuthor').value.trim(),
        byId<HTMLTextAreaElement>('ihNewDescription').value.trim());
    }catch{/* Invalid saved preferences do not block the new-work dialog. */}
  },0);
}
void refreshRecoveryCandidates();if(!qaMode)void refreshWorks();
if('serviceWorker' in navigator){const build=encodeURIComponent(import.meta.env.VITE_COMMIT_SHA??'dev');void navigator.serviceWorker.register('./sw.js?build='+build,{scope:'./'}).catch(()=>{});}

if(qaMode){
  const out=byId<HTMLPreElement>('qaGpuReport');
  byId<HTMLButtonElement>('qaDiagInitial').onclick=async()=>{
    out.textContent='GPUの状態を確認しています…';
    try{out.textContent=JSON.stringify(await surface?.inspectRendering(),null,2);}
    catch(e){out.textContent='診断失敗: '+String(e);}
  };
  byId<HTMLButtonElement>('qaDiagCopy').onclick=async()=>{
    const result={commit:(import.meta.env.VITE_COMMIT_SHA??'unknown'),
      gpu:await surface?.inspectRendering(),qa:JSON.parse(byId('qaAuto').textContent||'{}')};
    const txt=JSON.stringify(result,null,2);out.textContent=txt;
    try{await navigator.clipboard.writeText(txt);byId('qaDiagCopy').textContent='診断結果をコピーしました';}
    catch{byId('qaDiagCopy').textContent='下の結果を長押ししてコピーしてください';}
  };
}
if(qaMode){const state=byId<HTMLSelectElement>('qaState'),noteLabel=byId<HTMLLabelElement>('qaNoteLabel'),note=byId<HTMLTextAreaElement>('qaNote');const sync=()=>{const problem=state.value==='problem';noteLabel.hidden=!problem;note.disabled=!problem;updateQa();};state.onchange=sync;sync();byId<HTMLButtonElement>('qaCopy').onclick=async()=>{const result={result:state.value,note:state.value==='problem'?note.value:'',automatic:JSON.parse(byId('qaAuto').textContent||'{}')};try{await navigator.clipboard.writeText(JSON.stringify(result,null,2));byId('qaCopy').textContent='コピーしました';}catch{byId('qaCopy').textContent='コピーできませんでした';}};}
updateHistoryButtons();updatePersistenceDisplay();updateQa();addEventListener('resize',updateQa);document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden'&&documentReady){if(projectionCheckpointTimer!==null)clearTimeout(projectionCheckpointTimer);projectionCheckpointTimer=null;void createProjectionCheckpoint();}});addEventListener('pagehide',event=>{
  if(projectionCheckpointTimer!==null)clearTimeout(projectionCheckpointTimer);
  projectionCheckpointTimer=null;
  // A cached page resumes with the same surface and input listeners.
  if(!event.persisted)surface?.destroy();
});

function formatFileSize(bytes:number){if(!Number.isFinite(bytes)||bytes<0)return 'サイズ不明';if(bytes<1024)return Math.round(bytes)+' B';if(bytes<1024*1024)return (bytes/1024).toFixed(bytes<10*1024?1:0)+' KB';return (bytes/(1024*1024)).toFixed(bytes<10*1024*1024?1:0)+' MB';}
function qaM09Markup(){return '<p class="qa-m09-full-app"><a id="m09FullApp" href="./app/">ホーム画面・マイ作品も確認する →</a></p>'+'<details id="qaPanel" class="qa-panel" open><summary>色の選択と保存の確認</summary><ol>'+[
'色の輪から自然に色を選べるか',
'明るさや鮮やかさを細かく調整しやすいか',
'数字を入れて正確な色にできるか',
'選んだ色ですぐ描けるか',
'スポイトでキャンバス上の色を正しく取れるか',
'最近使った色へすぐ戻れるか',
'パレットへ色を保存しやすいか',
'パレットの色を並べ替え・削除できるか',
'パレットを保存してもう一度読み込めるか',
'ペンや指で使いやすいか',
'色を操作中もキャンバスが重くならないか',
'今までの描画とキャンバス操作が壊れていないか',
'結果を「問題なし」または「問題あり」から選んでください'
].map(x=>'<li>'+x+'</li>').join('')+'</ol><details class="qa-auto"><summary>問題の調査用</summary><button id="qaDiagInitial" type="button">状態を記録する</button><button id="qaDiagCopy" type="button">結果をコピーする</button><pre id="qaGpuReport"></pre></details><label>結果<select id="qaState"><option value="unchecked">まだ確認していない</option><option value="ok">問題なし</option><option value="problem">問題あり</option></select></label><label id="qaNoteLabel">気になったこと<textarea id="qaNote" rows="3"></textarea></label><button id="qaCopy" type="button">確認結果をコピー</button><details class="qa-auto"><summary>詳しい動作記録</summary><pre id="qaAuto"></pre></details></details>';}
function qaM08Markup(){return '<details id="qaPanel" class="qa-panel" open><summary>キャンバスの操作と画質の確認</summary><ol>'+[
'指で用紙を動かしても、白い四角形だけが元の場所に残らないか',
'2本指で用紙を拡大・縮小して、用紙の枠と絵がずれないか',
'2本指で用紙を回して、枠と絵が一緒に回るか',
'左右・上下反転で、用紙の枠と絵がずれないか',
'100%表示で、線や細かい模様がぼやけないか',
'拡大・縮小・回転を繰り返しても、画質が不自然に崩れないか',
'描いている途中と、ペンを離した後で線の見た目が変わりすぎないか',
'右の作業欄を閉じても、描いた線がすぐ表示されるか',
'切り抜きで、作品の表示範囲が正しく変わるか',
'キャンバスのサイズ変更で、絵が勝手に引き伸ばされないか',
'画像のサイズ変更で、絵も指定した大きさに変わるか',
'端がつながるモードで、上下左右の境界をまたいで描けるか',
'元に戻す・やり直すが正常に動くか',
'保存して開き直しても、絵と変更内容が残っているか',
'2000〜3000pxの大きな作品でも操作が重くならないか',
'Androidなどの高密度画面でも線が粗く見えないか',
'問題なし、または問題ありを選んでください'
].map(x=>'<li>'+x+'</li>').join('')+'</ol><label class="checkbox-line"><input id="referencePattern" type="checkbox"> 画質確認用の細かい模様を表示（作品には影響しません）</label><details class="qa-auto"><summary>問題の調査用</summary><button id="qaDiagInitial" type="button">状態を記録する</button><button id="qaDiagCopy" type="button">結果をコピーする</button><pre id="qaGpuReport"></pre></details><label>結果<select id="qaState"><option value="unchecked">まだ確認していない</option><option value="ok">問題なし</option><option value="problem">問題あり</option></select></label><label id="qaNoteLabel">気になったこと<textarea id="qaNote" rows="3"></textarea></label><button id="qaCopy" type="button">確認結果をコピー</button><details class="qa-auto"><summary>詳しい動作記録</summary><pre id="qaAuto"></pre></details></details>';}
function qaMarkup(){return '<details id="qaPanel" class="qa-panel" open><summary>使いやすさと描画の確認</summary><ol>'+
['左のツール欄は見やすいですか？','ブラシと消しゴムをすぐ切り替えられますか？','右側が邪魔にならず描けますか？','右側の幅を簡単に変えられますか？','レイヤーボタンからレイヤー画面を開けますか？','その画面を開いたままでも描けますか？','元に戻す・やり直しはすぐ使えますか？','保存と画像書き出しへ迷わず行けますか？','ペンや指でボタンを押しやすいですか？','明るい見た目で制作に集中できますか？','右側を開閉しても描画が止まりませんか？','重くなっていませんか？'].map(x=>'<li>'+x+'</li>').join('')+
'</ol><details class="qa-auto"><summary>問題があるときの動作確認</summary><button id="qaDiagInitial" type="button">状態を記録する</button><button id="qaDiagCopy" type="button">結果をコピーする</button><pre id="qaGpuReport"></pre></details><label>結果<select id="qaState"><option value="unchecked">まだ確認していない</option><option value="ok">問題なし</option><option value="problem">問題あり</option></select></label><label id="qaNoteLabel">気になったこと<textarea id="qaNote" rows="3" placeholder="具体的に教えてください"></textarea></label><button id="qaCopy" type="button">確認結果をコピー</button><details class="qa-auto"><summary>詳しい動作記録</summary><pre id="qaAuto"></pre></details></details>';}

// C04 command entries forward to the installed real controls; do not duplicate their logic.
installFocusMode();
// These synchronous controls return from their real handler; history exposes
// its queue barrier instead of treating DOM click dispatch as completion.
const macroSynchronousControls=new Set(['paint','erase','eyedropper','fitView','view100','actualPixels',
  'resetRotation','flipH','flipV','zoomIn','zoomOut','panView','selection','selectionClear',
  'layer','colorPage','brushPage','workspaceToggle','c04FocusToggle','layerSoloToggle','layerAlphaLock','layerClipping']);
function macroExecutor(id:string):(()=>void|Promise<void>)|null{
  const ready=()=>{
    if(!documentReady||!surface||surface.busy||historyPending||geometryBusy||documentActivationPending)
      throw Error('今の操作が終わってから操作セットを実行してください。');
  };
  if(id==='undo'||id==='redo')return async()=>{
    ready();const drawing=surface!,artwork=controller.document;
    if(performHistory(id)!=='accepted')throw Error('この履歴操作は現在実行できません。');
    await historyNavigation!.barrier();await drawing.settleStrokes();
    if(controller.document!==artwork||surface!==drawing)throw Error('作品が切り替わりました。');
  };
  if(id.startsWith('brush:'))return ()=>{
    // A released stroke owns its preset and may still be presenting. Use the
    // same input gate as the brush picker, without blocking on those GPU jobs.
    if(!documentReady||!surface||surface.inputActive||historyPending||geometryBusy||documentActivationPending)
      throw Error('今の操作が終わってからブラシを切り替えてください。');
    const preset=id.slice(6);
    if(!surface.brushes.some(brush=>brush.id===preset))throw Error('このブラシはもうありません。');
    selectPreset(preset);
    if(surface.brushId!==preset)throw Error('ブラシを切り替えられませんでした。');
  };
  if(id==='guideEnabled')return ()=>{
    ready();const field=byId<HTMLInputElement>(id);field.checked=!field.checked;refreshGuideSettings();
  };
  if(!macroSynchronousControls.has(id))return null;
  return ()=>{
    ready();const control=byId<HTMLButtonElement>(id),handler=control.onclick;
    if(!handler)throw Error('この操作はまだ準備できていません。');
    const head=controller.document.head;
    const result=handler.call(control,new PointerEvent('click')) as unknown;
    if(result instanceof Promise)return result;
    if((id==='layerAlphaLock'||id==='layerClipping')&&controller.document.head===head)
      throw Error(byId('status').textContent||'レイヤーを変更できませんでした。');
  };
}
const c04Commands=installCommandPalette(shellUi,foreground,{
  layers:()=>{
    if(!documentReady)return [];
    const root=controller.document.root;
    return root.rootLayerIds.map(id=>{
      const layer=root.getLayer(id);
      return {id,name:layer.name,visible:root.isLayerVisible(id)};
    });
  },
  selectLayer:async id=>{
    if(!documentReady||!controller.document.root.hasLayer(id as LayerId))
      throw new Error('選ぼうとしたレイヤーが現在の作品にありません。');
    const selectedId=id as LayerId,root=controller.document.root,layer=root.getLayer(selectedId);
    shellUi.setLayerPage(true);
    if(layer.baseColor==='white'&&layer.visible&&!layer.locked){
      await materializeAndSelectWhiteLayer(selectedId);
      return;
    }
    controller.selectLayer(selectedId);
    renderLayers();updateHistoryButtons();updateQa();
    byId('status').textContent=layer.name+(root.isLayerVisible(selectedId)
      ?'を選びました。':'を選びました。描くにはレイヤーを表示してください。');
    if(!qaMode)await persistence.selectWorkLayer(selectedId);
  },
},{resolve:macroExecutor,contextKey:()=>documentReady&&!documentActivationPending?controller.document:null});
async function artworkPreviewPixels(scene:FrozenExport,width:number,height:number,
  options?:Readonly<{replacement:{surfaceId:string;pixels:Uint8ClampedArray};signal:AbortSignal}>){
  const small=await renderFrozenArtworkTiledPreview(scene,width,height,options);
  if(small)return small;
  const replacement=options?.replacement,surfaceId=replacement?.surfaceId;
  const full=await renderFrozenArtwork(replacement?{
    ...scene,basePixels:[...(scene.basePixels??[]).filter(item=>item.surfaceId!==surfaceId),{surfaceId:replacement.surfaceId,pixels:new Uint8Array(replacement.pixels)}],
    strokes:scene.strokes.filter(item=>item.surfaceId!==surfaceId),
  }:scene);
  options?.signal.throwIfAborted();
  return new Uint8ClampedArray(resizeImagePixels(full,scene.width,scene.height,width,height,'auto'));
}
type MacroPresentation=Readonly<{signature:string;restore:()=>void}>;
const macroPresentations=new WeakMap<CoreDocument,Map<RevisionId,Readonly<{before:MacroPresentation;after:MacroPresentation}>>>();
let lastViewMacro:Readonly<{artwork:CoreDocument;before:MacroPresentation;after:MacroPresentation}>|null=null;
function macroPresentationSignature(){
  return JSON.stringify([surface?.viewState,surface?.brushId,selectedTool,surface?.panTool,activeCanvasTool,
    surface?.inspectedLayer?.id,surface?.selectedRectangle,foreground.current,foreground.opacity,
    byId<HTMLInputElement>('guideEnabled').checked,shellUi.layerPageOpen(),byId('workspaceToggle').getAttribute('aria-expanded'),
    byId('c04FocusToggle').getAttribute('aria-pressed'),
    Array.from(app.querySelectorAll<HTMLElement>('.workspace-box .box-toggle')).map(item=>item.getAttribute('aria-expanded'))]);
}
function captureMacroPresentation(artwork:CoreDocument):MacroPresentation{
  const view=surface?.viewState,brush=surface?.brushId,wasEyedropper=selectedTool==='eyedropper',wasPan=surface?.panTool;
  const solo=surface?.inspectedLayer?.id??null,selection=c06Selection?.active()??null,rect=surface?.selectedRectangle??null;
  const guide=byId<HTMLInputElement>('guideEnabled'),guideEnabled=guide.checked,tool=activeCanvasTool;
  const focus=byId('c04FocusToggle').getAttribute('aria-pressed'),resetShell=shellUi.checkpoint();
  const resetLayout=c04WorkspaceService?.checkpoint(),resetColor=foreground.checkpoint();
  return {signature:macroPresentationSignature(),restore:()=>{
    const current=surface;
    if(!current||controller.document!==artwork)return;
    resetColor();resetLayout?.();
    if(brush)selectPreset(brush);
    if(wasEyedropper)activateEyedropper();
    else if(tool==='selection')byId('selection').click();
    else if(tool)openCanvasTool(tool);
    current.panTool=!!wasPan;byId('panView').setAttribute('aria-pressed',String(!!wasPan));
    current.setSoloLayer(solo&&artwork.root.hasLayer(solo)?solo:null);
    if(selection&&selection.width===artwork.root.width&&selection.height===artwork.root.height)
      c06Selection?.replaceActive(selection);
    else c06Selection?.clear();
    current.restoreRectangleSelection(rect);
    if(view)current.restoreView(view);
    guide.checked=guideEnabled;refreshGuideSettings();
    resetShell();
    if(byId('c04FocusToggle').getAttribute('aria-pressed')!==focus)byId('c04FocusToggle').click();
    renderLayers();reflectRailTool();
  }};
}
async function commitMacroRestore(artwork:CoreDocument,tx:ReturnType<CoreDocument['begin']>){
  const layer=controller.selectedLayerId,order=artwork.root.rootLayerIds,prior=artwork.historyNavigationState();
  const priorHandoff=controller.lastPersistenceHandoff,committed=tx.commit();
  controller.lastPersistenceHandoff=committed.persistence;
  controller.restoreEditHistory(order);checkpointNeedsFullSeed=true;
  try{
    await reloadGeometryProjection();
  }catch(error){
    if(controller.document===artwork&&artwork.discardUnpublishedHistoryRestore(committed.revision.id,prior)){
      controller.lastPersistenceHandoff=priorHandoff;controller.restoreEditHistory(order);
      if(artwork.root.hasLayer(layer))controller.selectLayer(layer);
      try{await reloadGeometryProjection();}catch{/* The original Core revision remains available for reopening. */}
    }
    throw error;
  }
  queueLatestCommit();persistence.noteNavigation(artwork);
  return committed;
}
const c04MacroService=installSimpleMacros(c04Commands,{
  layers:()=>{
    if(!documentReady)return [];
    const root=controller.document.root;
    return root.rootLayerIds.filter(id=>!root.getLayer(id).baseColor&&!root.isLayerLocked(id))
      .map(id=>({id,name:root.getLayer(id).name,opacity:root.getLayer(id).opacity,active:id===controller.selectedLayerId}));
  },
  applyLegacy:async(steps,name,signal)=>{
    const drawing=surface,artwork=controller.document,head=artwork.head,layer=controller.selectedLayerId;
    const valid=()=>controller.document===artwork&&artwork.head===head&&surface===drawing&&
      documentReady&&!documentActivationPending&&!geometryBusy&&!historyPending&&!drawing?.busy;
    if(!drawing||!valid()||drawing.hasCanvasEditPreview||c06Selection?.isPending())
      throw Error('今の操作が終わってから操作セットを実行してください。');
    const plan=previewLegacyMacro(artwork,layer,steps),original=artwork.revision(plan.revision).root;
    const changed=plan.revision!==head||plan.flags.some(flag=>{
      const item=original.getLayer(flag.id);
      return !!item.alphaLocked!==flag.alphaLocked||(item.clipSourceId??null)!==flag.clipSourceId;
    });
    if(!changed&&!plan.views.length){
      if(plan.failed)throw Error(plan.failed.index+'番目の操作で停止しました。'+plan.failed.reason);
      return false;
    }
    const before=captureExport(artwork),after={...captureExport(artwork,undefined,plan.revision),layers:captureExportLayers(plan.root)};
    const ratio=Math.min(1,290/Math.max(before.width,before.height,after.width,after.height));
    const w=Math.max(1,Math.round(Math.max(before.width,after.width)*ratio));
    const h=Math.max(1,Math.round(Math.max(before.height,after.height)*ratio));
    const compare=async(scene:FrozenExport)=>{
      const width=Math.max(1,Math.round(scene.width*ratio)),height=Math.max(1,Math.round(scene.height*ratio));
      const pixels=await artworkPreviewPixels(scene,width,height);signal.throwIfAborted();
      const result=new Uint8ClampedArray(w*h*4);
      for(let y=0;y<height;y++)result.set(pixels.subarray(y*width*4,(y+1)*width*4),y*w*4);
      return result;
    };
    const beforePixels=await compare(before);
    const detail=artworkComparison(w,h,[{label:'変更前',pixels:beforePixels},
      {label:'操作セットの候補',pixels:changed?await compare(after):beforePixels}]);
    const issue=plan.failed?plan.failed.index+'番目で停止しました。'+plan.failed.reason+'。ここまでを適用する場合は選んでください。':'操作セット「'+name+'」を適用しますか？';
    if(await appChoose(issue,[{value:'apply',label:plan.failed?'ここまでを適用':'適用'}],detail)!=='apply')
      throw new DOMException('実行を取り消しました。','AbortError');
    if(!valid()||controller.selectedLayerId!==layer)throw Error('作品や履歴が変更されました。');
    signal.throwIfAborted();
    const previous=captureMacroPresentation(artwork);
    const progress=document.createElement('dialog'),message=document.createElement('p'),cancel=document.createElement('button');
    progress.className='illustro-app-dialog';progress.setAttribute('aria-label','操作セットを実行中');
    message.setAttribute('role','status');cancel.textContent='操作を取り消す';
    const cancelPlayback=new AbortController();
    const stop=()=>cancelPlayback.abort();
    cancel.onclick=stop;progress.oncancel=event=>{event.preventDefault();stop();};
    const previousFocus=document.activeElement;
    progress.append(message,cancel);document.body.append(progress);showEditorDialog(progress);
    try{
      for(const [index,step] of plan.views.entries()){
        signal.throwIfAborted();cancelPlayback.signal.throwIfAborted();
        if(!valid())throw Error('作品が変更されたため中止しました。');
        message.textContent=(index+1)+' / '+plan.views.length+' 表示・道具設定を反映中';
        const result=await c04Commands.invokeAsync(step);
        if(!result.ok||!result.settled)throw Error('「'+(c04Commands.list().find(command=>command.id===step)?.label??step)+'」を実行できません。 '+(result.reason??''));
      }
      signal.throwIfAborted();cancelPlayback.signal.throwIfAborted();
      if(!valid())throw Error('作品が変更されたため中止しました。');
      if(changed){
        cancel.disabled=true;message.textContent='作品に反映しています。';
        const tx=artwork.begin(name);
        if(tx.restoreRevision(plan.revision,plan.flags)){
          const viewResult=plan.views.length?captureMacroPresentation(artwork):null;
          geometryBusy=true;drawing.setInputBarrier(true);
          try{
            const committed=await commitMacroRestore(artwork,tx);
            if(viewResult){
              viewResult.restore();
              const effects=macroPresentations.get(artwork)??new Map();
              effects.set(committed.revision.id,{before:previous,after:captureMacroPresentation(artwork)});
              if(effects.size>24)effects.delete(effects.keys().next().value!);
              macroPresentations.set(artwork,effects);
            }
          }finally{
            geometryBusy=false;surface?.setInputBarrier(historyPending);updateHistoryButtons();updateQa();
          }
        }else tx.cancel();
      }
      if(!changed&&plan.views.length)lastViewMacro={artwork,before:previous,after:captureMacroPresentation(artwork)};
      return changed||plan.views.length>0;
    }catch(error){
      if(controller.document===artwork&&artwork.head===head)previous.restore();
      throw error;
    }finally{
      progress.close();progress.remove();
      if(previousFocus instanceof HTMLElement&&previousFocus.isConnected)previousFocus.focus({preventScroll:true});
    }
  },
  undoPresentation:()=>{
    const saved=lastViewMacro;
    if(!saved||saved.artwork!==controller.document||!surface||surface.busy||geometryBusy||historyPending||
      saved.after.signature!==macroPresentationSignature())return false;
    lastViewMacro=null;saved.before.restore();return true;
  },
  applyHistory:async(steps,name,signal)=>{
    const drawing=surface,artwork=controller.document,head=artwork.head;
    if(!documentReady||!drawing||drawing.busy||historyPending||geometryBusy||documentActivationPending)
      throw Error('今の操作が終わってから操作セットを実行してください。');
    const next=artwork.previewHistoryNavigation(steps);
    if(next===head)return false;
    const before=captureExport(artwork),after=captureExport(artwork,undefined,next);
    const ratio=Math.min(1,290/Math.max(before.width,before.height,after.width,after.height));
    const w=Math.max(1,Math.round(Math.max(before.width,after.width)*ratio));
    const h=Math.max(1,Math.round(Math.max(before.height,after.height)*ratio));
    const compare=async(scene:FrozenExport)=>{
      const width=Math.max(1,Math.round(scene.width*ratio)),height=Math.max(1,Math.round(scene.height*ratio));
      const pixels=await artworkPreviewPixels(scene,width,height);signal.throwIfAborted();
      const result=new Uint8ClampedArray(w*h*4);
      for(let y=0;y<height;y++)result.set(pixels.subarray(y*width*4,(y+1)*width*4),y*w*4);
      return result;
    };
    const details=artworkComparison(w,h,[
      {label:'変更前',pixels:await compare(before)},{label:'履歴の操作後',pixels:await compare(after)}
    ]);
    const path=steps.map(step=>step==='undo'?'元に戻す':'やり直す').join(' → ');
    if(await appChoose('「'+name+'」を実行しますか？\n'+path,[{value:'apply',label:'適用'}],details)!=='apply')return false;
    signal.throwIfAborted();
    if(artwork.head!==head||controller.document!==artwork||surface!==drawing||historyPending||geometryBusy||drawing.busy)
      throw Error('作品や履歴が変更されたため、実行を取り消しました。');
    geometryBusy=true;drawing.setInputBarrier(true);
    try{
      const tx=artwork.begin(name);
      if(!tx.restoreRevision(next)){tx.cancel();return false;}
      await commitMacroRestore(artwork,tx);
      return true;
    }finally{
      geometryBusy=false;surface?.setInputBarrier(historyPending);updateHistoryButtons();updateQa();
    }
  },
  applyLayer:async(target,steps,name,signal)=>{
    let changed=false;
    await withClipboardAccess(async drawing=>{
      signal.throwIfAborted();
      const artwork=controller.document,revision=artwork.head,root=artwork.root,id=target as LayerId;
      if(!root.hasLayer(id)||root.getLayer(id).baseColor||root.isLayerLocked(id))
        throw Error('対象レイヤーが見つからないか、ロックされています。');
      const layer=root.getLayer(id);
      let alpha=!!layer.alphaLocked,clip=!!layer.clipSourceId,opacity=layer.opacity,layerName=layer.name;
      let pixels:Uint8Array|undefined,mask=layer.vectorMask??null;
      const {width,height}=root;
      for(const [index,{id:step,value,artwork:action,offset}] of steps.entries()){
        signal.throwIfAborted();
        if(action){
          if(root.isLayerContentLocked(id)||layer.editable||layer.imageLink||layer.deformation||layer.lineRegions||
             layer.blend?.adjustment||layer.blend?.gradientMap||alpha||action.kind==='affine'&&root.isLayerPositionLocked(id))
            throw Error((index+1)+'番目の手順には、内容と位置を編集できる描画レイヤーが必要です。');
          const dx=offset?.[0]??0,dy=offset?.[1]??0;
          if(!Number.isFinite(dx)||!Number.isFinite(dy)||Math.abs(dx)>8192||Math.abs(dy)>8192)throw Error('位置の指定を確認してください。');
          pixels??=(await drawing.captureDocumentLayers(new Set([id]))).get(id);
          if(!pixels)throw Error('対象レイヤーの画素が取得できません。');
          if(action.kind==='stroke'){
            const records=action.records.map(record=>moveRecordedBrush(record,dx,dy));
            pixels=await replayBrushPasses([{selection:null,records}],width,height,pixels);
          }else{
            const settings={...initialTransform,...action.affine,dx,dy};
            const output=await runTransform({pixels,width,height,settings,selection:null,outputWidth:width,outputHeight:height},signal);
            pixels=new Uint8Array(output);
            if(mask?.linked!==false&&mask)mask=transformLinkedMask(mask,settings,width,height);
          }
        }else if(step==='layerAlphaLock')alpha=!alpha;
        else if(step==='layerClipping'){
          if(!clip&&!root.availableClippingSource(id))throw Error((index+1)+'番目の手順に必要な下のレイヤーがありません。');
          clip=!clip;
        }else if(step==='layerOpacityAtRun'){
          if(typeof value!=='number'||!Number.isFinite(value)||value<0||value>100)throw Error('不透明度を0〜100で指定してください。');
          opacity=value/100;
        }else if(step==='layerNameAtRun'){
          if(typeof value!=='string'||!value.trim()||value.length>4096)throw Error('レイヤー名を確認してください。');
          layerName=value;
        }else throw Error('まとめて適用できない操作が含まれます。');
      }
      signal.throwIfAborted();
      if(controller.document!==artwork||artwork.head!==revision||surface!==drawing)throw Error('操作セットの実行先が変わりました。');
      if(!pixels&&alpha===!!layer.alphaLocked&&clip===!!layer.clipSourceId&&opacity===layer.opacity&&layerName===layer.name)return 'read';
      const frozen=captureExport(artwork),surfaceId=layer.surface.descriptor.surfaceId;
      const clipSurfaceId=clip?root.availableClippingSource(id)?.surface.descriptor.surfaceId:undefined;
      const next={...frozen,layers:frozen.layers.map(item=>{
        if(item.surfaceId!==surfaceId)return item;
        const {clipSurfaceId:previousClip,mask:previousMask,...other}=item;
        return {...other,opacity,...(clipSurfaceId?{clipSurfaceId}:{}),...(mask?.enabled?{mask}:{})};
      })};
      const ratio=Math.min(1,300/Math.max(width,height)),w=Math.max(1,Math.round(width*ratio)),h=Math.max(1,Math.round(height*ratio));
      const before=await artworkPreviewPixels(frozen,w,h);
      signal.throwIfAborted();
      const after=await artworkPreviewPixels(next,w,h,pixels?{replacement:{surfaceId,pixels:new Uint8ClampedArray(pixels)},signal}:undefined);
      signal.throwIfAborted();
      const details=artworkComparison(w,h,[{label:'変更前',pixels:before},{label:'操作セットの候補',pixels:after}]);
      const beforeName=layerName!==layer.name?' レイヤー名を「'+layerName+'」に変更します。':'';
      if(await appChoose('操作セット「'+name+'」を適用しますか？'+beforeName,
        [{value:'apply',label:'適用'}],details)!=='apply')throw new DOMException('実行を取り消しました。','AbortError');
      signal.throwIfAborted();
      if(controller.document!==artwork||artwork.head!==revision||surface!==drawing)throw Error('操作セットの実行先が変わりました。');
      const tx=artwork.begin(name);
      if(pixels){
        tx.replaceLayerRaster(id,pixels);
        tx.activateDrawingLayer(id);
        if(mask!==(layer.vectorMask??null))tx.setVectorLayerMask(id,mask);
      }
      if(alpha!==!!layer.alphaLocked)tx.setLayerAlphaLocked(id,alpha);
      if(clip!==!!layer.clipSourceId)tx.setLayerClipping(id,clip);
      if(opacity!==layer.opacity)tx.setLayerOpacity(id,opacity);
      if(layerName!==layer.name)tx.renameLayer(id,layerName);
      controller.lastPersistenceHandoff=tx.commit().persistence;changed=true;
      return 'edit';
    });
    return changed;
  },
  share:async(json,name,asAsset)=>{
    const blob=new Blob([json],{type:'application/json'});
    if(asAsset)await addAsset({kind:'macro',name,data:blob});
    else c06Download(blob,(name.replace(/[\/:*?"<>|]/g,'_')||'操作セット')+'.illustro-macro.json');
  },
});
activeMacroService=c04MacroService;
installEditorHelp();
const c04FloatingPanels=installFloatingPanels();
const c04Toolbar=installToolbarSettings();
const c04WorkspaceService=installWorkspaceProfiles(c04FloatingPanels,c04Toolbar);
installInputDeviceProfiles(()=>surface,range=>{pressureRange=range;surface?.setPressureRange(range);});
const deviceProfile=document.querySelector<HTMLElement>('.c04-device-profile');
if(deviceProfile)document.getElementById('studioInput')?.append(deviceProfile);
installStrokeComparison(byId('workspaceBoxBody'),listener=>{
  strokeComparisonListener=listener;
  if(surface)surface.onStrokeComparison=listener;
});

installGestureShortcuts();
const openAccessibility=installAccessibility(byId('workspaceBoxBody'));
const openDeviceCapabilities=installDeviceCapabilities(byId('workspaceBoxBody'),()=>({
  renderer:documentReady?surface?.backend??null:null,
  drawMs:surface?.lastCommitMs??null,
  saveMs:persistence.state.saveDurationMs,
  exportMs:lastExport?.totalMs??null,
  protectedLocally:persistence.state.storagePersisted,
}));
c04Commands.registerProvider(()=>[{
  id:'deviceCapabilities',label:'端末で使える操作と処理時間',category:'設定',aliases:'GPU ペン キーボード 保存 容量 性能',
  availability:()=>null,execute:()=>{shellUi.openBox('workspaceBox');openDeviceCapabilities();},
}]);

c04Commands.registerProvider(()=>[{
  id:'editorAccessibility',label:'画面の見やすさを調整',category:'設定',aliases:'文字 コントラスト グレー 動き アクセシビリティ',
  availability:()=>null,execute:()=>{shellUi.openBox('workspaceBox');openAccessibility();},
}]);

installShortcutSettings(c04Commands,()=>!surface||!surface.inputActive);

// C05: personal asset vault and reference board remain independent of raster history.
const c05References=installReferenceBoard({
  getDocumentId:()=>documentReady?controller.document.root.documentId:null,
  color:foreground,
  getSampling:()=>{
    const {diameter,transparency}=eyedropperSettings.options();
    return {diameter,transparency};
  },
  onPickColor:async(assetId,item)=>{
    const documentId=controller.document.root.documentId;
    const entry=await getAsset(assetId);
    if(!documentReady||controller.document.root.documentId!==documentId)throw Error('作品が切り替わりました。');
    if(!entry||entry.deleted||!entry.mime.startsWith('image/'))throw Error('参考画像が見つかりません。');
    await eyedropperSettings.reference.openBlob(entry.data,{assetId:entry.id,boardItemId:item.id,documentId,name:entry.name,origin:[entry.origin,item.notes].filter(Boolean).join('\n')});
  }
});
c05ReferenceBoard=c05References;
const pickReference=document.createElement('input'),addReference=document.createElement('button');
pickReference.type='file';pickReference.accept='image/*';pickReference.hidden=true;
addReference.type='button';addReference.title=addReference.ariaLabel='資料を追加';addReference.innerHTML=icon('plus');
addReference.onclick=()=>pickReference.click();
pickReference.onchange=async()=>{
 const file=pickReference.files?.[0];if(!file)return;
 pickReference.value='';const doc=controller.document;
 try{
   const asset=await addAsset({kind:'reference',name:file.name,data:file});
   if(controller.document===doc)await c05References.add(asset.id);
 }catch(error){byId('status').textContent='資料を追加できません。'+String(error);}
};
byId('referenceBoxBody').prepend(addReference,pickReference);
installAssetPanel({
  openReference:assetId=>c05References.add(assetId),
  flushReferences:()=>c05References.flush(),
  applyBrushMaterial:async asset=>{
    const drawing=surface,source=drawing?.preset;
    if(!drawing||!source||drawing.busy)throw Error('描画が終わってからブラシを選んでください。');
    if(!['tip','paper','texture','pattern'].includes(asset.kind))throw Error('ブラシ用の素材ではありません。');
    const kind=asset.kind as BrushMaterialKind;
    const resource=await readBrushMaterial(asset.data,kind,asset.name);
    if(surface!==drawing||drawing.busy||drawing.preset!==source)
      throw Error('ブラシや作品が変わりました。もう一度適用してください。');
    const prepared=withBrushMaterial(source,kind,resource);
    const copy=brushPresets.duplicate(prepared,(source.name+' · '+asset.name).slice(0,100));
    refreshBrushCatalog(copy.id);
    brushMessage('素材を使う自作ブラシを保存しました。');
  },
  placeImage:async file=>{
    if(!documentReady||!surface)throw Error('作品を開いてください。');
    await c06Clipboard.importImage(file,file.name);
    await withClipboardAccess(async()=>{
      await c06Clipboard.paste(controller,'center');
      return 'edit';
    });
  },
  applyEditable:async asset=>{
    if(!documentReady||!surface)throw Error('作品を開いてください。');
    if(asset.data.size>1048576)throw Error('図形・グラデーションのデータが大きすぎます。');
    const content=validateEditableArtwork(JSON.parse(await asset.data.text()));
    if(!content)throw Error('素材に図形・グラデーションの編集データがありません。');
    if((asset.kind==='shape'&&content.kind!=='path')||
      (asset.kind==='gradient'&&content.kind!=='gradient'))
      throw Error('素材の種類と図形・グラデーションの内容が一致しません。');
    await artworkActions.save(content,asset.name);
  },
  importMacro:text=>{
    if(!c04MacroService)throw Error('操作セットの読み込み画面がありません。');
    return c04MacroService.importText(text);
  },
  importWorkspace:text=>{
    if(!c04WorkspaceService)throw Error('作業場設定の読み込み画面がありません。');
    return c04WorkspaceService.importText(text);
  }
});
document.querySelector('#referenceBoxBody')?.closest('.workspace-box')?.querySelector('.box-toggle')
  ?.addEventListener('click',()=>{void c05References.refreshIfChanged();});

// C06: copy/cut/paste operate through real Core transactions and one history step.
const c06Clipboard=new ArtworkClipboard();
async function withClipboardAccess(action:(drawing:BrushSurface)=>Promise<'edit'|'read'|'style'|'guides'>){
  const drawing=surface,artwork=controller.document;
  if(!drawing||!documentReady||drawing.busy||drawing.inputActive||geometryBusy||historyPending||documentActivationPending)
    throw Error('描画や保存の処理が終わってから実行してください。');
  // Prevent a second clipboard mutation while preserving independent UI navigation.
  geometryBusy=true;
  try{
    updateHistoryButtons();
    drawing.setInputBarrier(true);
    const head=artwork.head;
    const result=await action(drawing);
    if(drawing!==surface||artwork!==controller.document)throw Error('作品が切り替わったため中止しました。');
    if(result!=='read'){
      if(head===artwork.head)throw Error('編集内容が作品に反映されませんでした。');
      queueLatestCommit();checkpointNeedsFullSeed=true;
      if(result==='guides'){
        // Rulers change the overlay and history only. Replaying every stroke
        // here would block input for the duration of a full document restore.
        drawing.discardRedoProjection();
      }else if(result==='style'){
        drawing.discardRedoProjection();
        drawing.syncLayerStack();
        await drawing.finishStyleChange();
      }else await drawing.restoreDocumentProjection(undefined,head);
      renderLayers();updateHistoryButtons();updateQa();
    }
  }finally{
    geometryBusy=false;
    if(surface===drawing)drawing.setInputBarrier(false);
    // The edit path refreshed history while geometryBusy was still true.
    // Re-enable Undo/Redo only after releasing the mutation barrier.
    updateHistoryButtons();updatePersistenceDisplay();updateContextBar();updateQa();
    c06ClipboardUI?.refresh();
  }
}
const paintQueues=new WeakMap<BrushSurface,LivePaint>();
wetTools=installWetTools(byId('documentBoxBody'),{
  trialInput:()=>{
    let speed=false;
    try{speed=localStorage.getItem('illustro.speed-pressure')==='1';}catch{}
    return {stabilization:commonStabilization,midpoint:devicePressureSensitivity,speed};
  },
  onContext:updateContextBar,onBrushControls:syncDrawingSliders,
  activate:start=>selectCanvasTool('smudge',start),
  hasSelection:()=>!!c06Selection?.active(),
  current:()=>documentReady&&surface?{drawing:surface,documentId:controller.document.root.documentId,
    layerId:controller.selectedLayer.id,layerName:controller.selectedLayer.name,revisionId:controller.document.head,selectionKey:c06Selection?.active()??null}:null,
  sources:()=>documentReady?controller.layers.map(layer=>({id:layer.id,name:layer.name})):[],
  color:()=>[foreground.current.r,foreground.current.g,foreground.current.b].map(channel=>Math.round(channel*255)),
  left:()=>{if(activeCanvasTool==='smudge'){leaveCanvasTool();reflectRailTool();}},
  begin:stroke=>{
    const drawing=surface,artwork=controller.document,root=artwork.root,layer=controller.selectedLayer;
    const selection=c06Selection?.active()??null;
    const separate=(stroke.separate||stroke.reference==='merged')&&
      !(stroke.reference==='merged'&&reuseWet(artwork,layer.id));
    if(!drawing||!documentReady||geometryBusy||historyPending||documentActivationPending||
       stroke.documentId!==root.documentId||stroke.targetLayerId!==layer.id||stroke.targetRevision!==artwork.head||
       stroke.selectionKey!==selection||!root.isLayerVisible(layer.id)||root.groupsForLayer(layer.id).some(group=>group.locked)||
       !separate&&(root.isLayerContentLocked(layer.id)||layer.baseColor||layer.editable||layer.deformation||
         layer.imageLink||layer.lineRegions||layer.blend?.gradientMap||layer.blend?.adjustment))
      throw Error('表示中の描画レイヤーを選ぶか、新規レイヤーに結果を置いてください。');
    let paintQueue=paintQueues.get(drawing);
    if(!paintQueue?.busy||paintQueue.doc!==artwork){
      paintQueue=new LivePaint(drawing,artwork,layer.id,(id,head,delta,job,addLayer)=>{
        job.signal.throwIfAborted();
        if(surface!==drawing||controller.document!==artwork||artwork.head!==head||!artwork.root.hasLayer(id))
          throw Error('描画先が変わったため処理を中止しました。');
        const name=wetModes.find(([mode])=>mode===job.settings.mode)![1],tx=artwork.begin(name);
        const target=addLayer?tx.addRasterSnapshotAbove(id,{x:0,y:0,width:root.width,height:root.height,
          tileSize:TILE,tiles:delta.next},name):id;
        if(!addLayer){
          tx.patchLayerRasterTiles(id,delta.blocks,delta.next);
          tx.activateDrawingLayer(id);
        }
        const receipt=tx.commit();
        controller.lastPersistenceHandoff=receipt.persistence;
        if(addLayer&&controller.selectedLayerId===id)controller.selectLayer(target);
        const surfaceId=artwork.root.getLayer(target).surface.descriptor.surfaceId;
        if(!addLayer)drawing.rememberRasterChange(head,receipt.revision.id,surfaceId,delta);
        if(job.recipe){
          painted(job.recipe);
          const c=job.settings.color;
          if(['mix','water','oil','pastel'].includes(job.settings.mode))foreground.used(rgb(c[0]!/255,c[1]!/255,c[2]!/255));
        }
        wetResult=job.reference==='merged'&&activeCanvasTool==='smudge'?{doc:artwork,head:artwork.head,layer:target}:null;
        queueLatestCommit();checkpointNeedsFullSeed=true;
        return {target,shown:()=>{
          if(surface!==drawing)return;
          if(addLayer||layer.implicitRaster){renderLayers();wetTools?.refresh();}
          else scheduleLayerDrawingThumbnail();
          updateHistoryButtons();updatePersistenceDisplay();updateQa();
        }};
      });
      paintQueues.set(drawing,paintQueue);
    }
    const settings={...stroke.settings,strength:stroke.settings.strength*foreground.opacity};
    return paintQueue.begin({...stroke,settings},selection,separate);
  },
  draw:async stroke=>{
    const artwork=controller.document,head=artwork.head,root=artwork.root,layer=controller.selectedLayer;
    const selection=c06Selection?.active()??null;
    let changed=false;
    await withClipboardAccess(async drawing=>{
      const valid=()=>!stroke.signal.aborted&&controller.document===artwork&&artwork.head===head&&
        root.documentId===stroke.documentId&&stroke.targetLayerId===layer.id&&stroke.targetRevision===head&&stroke.selectionKey===selection&&controller.selectedLayer.id===layer.id&&(c06Selection?.active()??null)===selection;
      if(!valid())return 'read';
      const reuse=stroke.reference==='merged'&&reuseWet(artwork,layer.id);
      const separate=!reuse&&(stroke.separate||stroke.reference==='merged');
      if(!root.isLayerVisible(layer.id)||root.groupsForLayer(layer.id).some(group=>group.locked)||
         !separate&&(root.isLayerContentLocked(layer.id)||layer.baseColor||layer.editable||layer.deformation||layer.imageLink||layer.lineRegions))
        throw Error('表示中の描画レイヤーを選ぶか、新規レイヤーに結果を置いてください。');
      const patch=await createWetPatch(artwork,drawing,layer.id,selection,stroke,reuse);
      if(!patch||!valid())return 'read';
      const name=wetModes.find(([id])=>id===stroke.settings.mode)?.[1]??'筆の加工';
      const tx=artwork.begin(name);
      const selected=patch.separate?tx.addRasterSnapshotAbove(layer.id,{...patch.area,pixels:patch.pixels},name):null;
      if(!patch.separate){
        const {blocks,tiles}=wetPatchTiles(patch.area,patch.pixels);
        tx.patchLayerRasterTiles(layer.id,blocks,tiles);
      }
      controller.lastPersistenceHandoff=tx.commit().persistence;
      if(selected)controller.selectLayer(selected);
      wetResult=stroke.reference==='merged'&&activeCanvasTool==='smudge'?{doc:artwork,head:artwork.head,layer:selected??layer.id}:null;
      changed=true;return 'edit';
    });
    wetTools?.refresh();
    return changed;
  },
});
c04Commands.registerProvider(()=>[
  {id:'repair:heal',label:'修復ブラシ',aliases:'修復 修正 ヒーリング Healing retouch'},
  {id:'repair:patch',label:'範囲パッチ',aliases:'パッチ Patch 範囲修復'},
  {id:'repair:clone',label:'クローン',aliases:'クローン スタンプ Clone clone stamp'},
].map(command=>({
  ...command,category:'補正・修復',
  availability:()=>documentReady?null:'先に作品を開いてください。',
  execute:()=>openRepairTool(command.id.slice(7) as 'clone'|'heal'|'patch'),
})));
const pixelPanel=document.createElement('details');pixelPanel.className='c06-clipboard-panel';pixelPanel.dataset.toolPanel='pixels';
const pixelTitle=document.createElement('summary');pixelTitle.textContent='1pxのドット絵';
const pixelPen=document.createElement('button'),pixelErase=document.createElement('button'),pixelStatus=document.createElement('output');
pixelPen.type=pixelErase.type='button';pixelPen.textContent='1pxで描く';pixelErase.textContent='1pxで消す';
pixelStatus.setAttribute('role','status');
const pixelActions=document.createElement('div');pixelActions.className='box-actions';pixelActions.append(pixelPen,pixelErase);
pixelPanel.append(pixelTitle,pixelActions,pixelStatus);byId('documentBoxBody').append(pixelPanel);
pixelPen.onclick=()=>selectCanvasTool('pixels',()=>startPixelTool(false));
pixelErase.onclick=()=>selectCanvasTool('pixels',()=>startPixelTool(true));
c04Commands.registerProvider(()=>[{
  id:'pixelPen',label:'1pxのドットペン',category:'描画',aliases:'ドット絵 ピクセル アンチエイリアス',
  availability:()=>documentReady?null:'先に作品を開いてください。',
  execute:()=>selectCanvasTool('pixels',()=>startPixelTool(false)),
}]);
let pixelGestureGeneration=0;
function startPixelTool(erase:boolean){
  const drawing=surface;
  if(!drawing)return;
  const generation=++pixelGestureGeneration,pixelFill=()=>erase?'#E75162':hex(foreground.current);
  pixelPen.setAttribute('aria-pressed',String(!erase));pixelErase.setAttribute('aria-pressed',String(erase));
  pixelStatus.textContent='画素のマスに合わせて'+(erase?'消します。':'描きます。')+'筆圧と手ぶれ補正は使用しません。';
  updatePixelGrid();
  drawing.setCanvasEditGesture({continuous:true,path:false,width:1,color:pixelFill(),pixelFill,
    end:()=>{if(activeCanvasTool==='pixels'&&generation===pixelGestureGeneration){
      pixelPanel.open=false;activeCanvasTool='';delete byId('documentBoxBody').dataset.activeToolPanel;
      updatePixelGrid();reflectRailTool();
    }},
    complete:points=>{
      const artwork=controller.document,root=artwork.root,head=artwork.head,layer=controller.selectedLayer;
      const selection=c06Selection?.active()??null,color=[foreground.current.r,foreground.current.g,foreground.current.b].map(v=>Math.round(v*255));
      void withClipboardAccess(async viewport=>{
        if(viewport!==drawing||activeCanvasTool!=='pixels'||layer.baseColor||layer.deformation||layer.editable||layer.lineRegions||layer.imageLink||
          !root.isLayerVisible(layer.id)||root.isLayerContentLocked(layer.id)||erase&&layer.alphaLocked)
          throw Error('表示中の、編集できる描画レイヤーを選んでください。');
        const {width,height}=root,blockSize=TILE*2,blocks=new Map<string,number[]>();
        for(const index of pixelStroke(points,width,height)){
          if(selection&&!selection.alpha[index])continue;
          const key=Math.floor(index%width/blockSize)+','+Math.floor(Math.floor(index/width)/blockSize);
          const cells=blocks.get(key);
          if(cells)cells.push(index);else blocks.set(key,[index]);
        }
        let full:Uint8Array|undefined;
        const changed:string[]=[],tiles:{key:string;pixels:Uint8Array}[]=[];
        for(const [key,cells] of blocks){
          const [bx=0,by=0]=key.split(',').map(Number),x=bx*blockSize,y=by*blockSize;
          const w=Math.min(blockSize,width-x),h=Math.min(blockSize,height-y);
          let pixels=await viewport.captureDocumentLayerRegion(layer.id,{x,y,width:w,height:h});
          if(!pixels){
            full??=(await viewport.captureDocumentLayers(new Set([layer.id]))).get(layer.id);
            if(!full)throw Error('画素を取得できません。');
            pixels=new Uint8ClampedArray(cropCanvas(full,width,height,x,y,w,h));
          }
          let edited=false;
          for(const index of cells){
            const at=((Math.floor(index/width)-y)*w+index%width-x)*4;
            edited=applyPixelCell(pixels,at,color,(selection?.alpha[index]??255)/255,erase,!!layer.alphaLocked)||edited;
          }
          if(!edited)continue;
          changed.push(key);
          for(let ty=0;ty*TILE<h;ty++)for(let tx=0;tx*TILE<w;tx++){
            const rgba=new Uint8Array(TILE*TILE*4),cols=Math.min(TILE,w-tx*TILE),rows=Math.min(TILE,h-ty*TILE);
            for(let row=0;row<rows;row++){
              const start=((ty*TILE+row)*w+tx*TILE)*4;
              rgba.set(pixels.subarray(start,start+cols*4),row*TILE*4);
            }
            tiles.push({key:(bx*2+tx)+','+(by*2+ty),pixels:rgba});
          }
        }
        if(artwork!==controller.document||artwork.head!==head||controller.selectedLayer.id!==layer.id||
          activeCanvasTool!=='pixels'||generation!==pixelGestureGeneration||(c06Selection?.active()??null)!==selection)return 'read';
        if(!changed.length)return 'read';
        const tx=artwork.begin(erase?'1pxの消しゴム':'1pxのドットペン');
        tx.patchLayerRasterTiles(layer.id,changed,tiles);
        controller.lastPersistenceHandoff=tx.commit().persistence;
        return 'edit';
      }).catch(error=>{pixelStatus.textContent=error instanceof Error?error.message:String(error);});
    },
  });
}
const c06Download=(blob:Blob,fileName:string)=>{
  const url=URL.createObjectURL(blob),link=document.createElement('a');
  link.href=url;link.download=fileName;document.body.append(link);link.click();link.remove();
  window.setTimeout(()=>URL.revokeObjectURL(url),1000);
};
timeline=installTimeline(byId('workspaceBoxBody'),()=>documentReady&&!documentActivationPending?controller.document:null,c06Download);
c04Commands.registerProvider(()=>[{
  id:'workTimeline',label:'制作記録を開く',category:'作品',aliases:'タイムラプス 動画',
  availability:()=>documentReady?null:'先に作品を開いてください。',
  execute:()=>{shellUi.openBox('workspaceBox');timeline?.open();}
}]);

c06Selection=installSelectionWorkbench({
  getSurface:()=>documentReady?surface:null,
  getDocument:()=>documentReady?{
    id:controller.document.root.documentId,
    width:controller.document.root.width,
    height:controller.document.root.height
  }:null,
  onMaskChanged:mask=>{
    c06Clipboard.setSelectionMask(mask);
    if((activeCanvasTool==='transform'||activeCanvasTool==='move')&&!geometryBusy){
      transformPanel?.invalidate();
      selectCanvasTool('selection',()=>c06Selection?.open());
    }
    studioRefresh?.();
    c06ClipboardUI?.refresh();
    // Free-form selection changes do not necessarily update BrushSurface.selectedRectangle.
    // Refresh the actual selection-mask action immediately.
    updateVectorMaskControls();
  },
  capturePixels:async source=>{
    const drawing=surface,artwork=controller.document,revision=artwork.head;
    if(!documentReady||!drawing||drawing.busy||drawing.inputActive||historyPending||geometryBusy)
      throw Error('描画が終わってから色による選択を実行してください。');
    const width=artwork.root.width,height=artwork.root.height;
    let result:Uint8Array|Uint8ClampedArray;
    if(source==='merged')result=await renderFrozenArtwork(captureExport(artwork));
    else{
      const layerId=controller.selectedLayer.id;
      const captured=await drawing.captureDocumentLayers(new Set([layerId]));
      const bytes=captured.get(layerId);
      if(!bytes)throw Error('選んだレイヤーを読み込めませんでした。');
      result=bytes;
    }
    if(drawing!==surface||artwork!==controller.document||artwork.head!==revision)
      throw Error('計算中に作品が変更されました。もう一度選択してください。');
    if(result.length!==width*height*4)throw Error('作品の画素が不足しています。');
    return new Uint8ClampedArray(result);
  },
  moveContent:async(dx,dy)=>{
    await withClipboardAccess(async drawing=>{
      await c06Clipboard.moveContent(controller,drawing,dx,dy);
      return 'edit';
    });
  }
});
persistence.setSaveAttachmentProvider(()=>{
  const preserved=persistence.preservedData;
  const state=snapshotWorkBrush();
  let brushSection;
  try{if(!state)throw Error('ブラシ設定がありません。');brushSection=encodeWorkBrushState(state);}
  catch(error){brushSection={id:WORK_BRUSH_SECTION,type:WORK_BRUSH_TYPE,required:false,bytes:new Uint8Array()};const message='ブラシ設定を保存できませんでした。絵は保存します。'+String(error);brushMessage(message);homeUi?.notify(message);}
  const documentPalette=foreground.exportDocumentPaletteSection();
  const recording=timeline?.exportNative(controller.document);
  const wetSettings=wetTools?.exportNative();
  const symmetry={id:SYMMETRY_SECTION,type:SYMMETRY_TYPE,required:false,bytes:new TextEncoder().encode(JSON.stringify(symmetrySettings))};
  const referenceDocumentId=controller.document.root.documentId;
  const safeReference=c05References.exportNative().catch(reason=>{
    // References are optional. An unreadable sidecar must never prevent the
    // artwork itself from being saved, but a stale old bundle must not survive.
    const warning='参考資料の書き出しに失敗しました。絵は保存しますが、このファイルの参考資料を復元できない可能性があります。'+
      (reason instanceof Error?reason.message:'');
    byId('status').textContent=warning;
    window.dispatchEvent(new CustomEvent('illustro:reference-save-warning',{
      detail:{message:warning,documentId:referenceDocumentId,omittedAssetIds:[]}
    }));
    return referenceUnavailableSection(referenceDocumentId);
  });
  const editingState=Promise.all([safeReference,c06Selection?.exportNative()??[]])
    .then(values=>({values}),error=>({error}));
  return async root=>{
    const result=await editingState;
    if('error' in result)throw result.error;
    const [reference,selections]=result.values,fonts=await exportFonts(root,preserved);
    return [...(reference?[reference]:[]),...selections,...fonts,...(documentPalette?[documentPalette]:[]),...(recording?[recording]:[]),...(wetSettings?[wetSettings]:[]),symmetry,brushSection];
  };
});
const unavailableImageLinks=new Set<string>();
function linkPreview(pixels:Uint8Array,width:number,height:number){
  const scale=Math.min(1,210/Math.max(width,height));
  const w=Math.max(1,Math.round(width*scale)),h=Math.max(1,Math.round(height*scale));
  const view=new Uint8ClampedArray(w*h*4);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const at=(Math.floor(height*y/h)*width+Math.floor(width*x/w))*4;
    view.set(pixels.subarray(at,at+4),(y*w+x)*4);
  }
  return new ImageData(view,w,h);
}
function pixelsInPlacement(artwork:CoreDocument,id:LayerId,link:LayerImageLink){
  const full=artwork.readBaseRasterPixels(id),{width:canvasWidth}=artwork.root;
  const {x,y,width,height}=link,local=new Uint8ClampedArray(width*height*4);
  for(let row=0;row<height;row++){
    const offset=((y+row)*canvasWidth+x)*4;
    local.set(full.subarray(offset,offset+width*4),row*width*4);
  }
  return new ImageData(local,width,height);
}
imageLinkPanel=installImageLinkPanel(byId('documentBoxBody'),{
  current:()=>{
    const layer=controller.selectedLayer,link=layer.imageLink??null;
    const missing=!!(link?.kind==='instance'&&!controller.document.root.layers.get(link.sourceId)?.imageLink||
      link?.kind==='linked'&&unavailableImageLinks.has(link.fileKey));
    return {name:layer.name,link,missing};
  },
  sources:()=>controller.layers.flatMap(layer=>layer.imageLink&&layer.imageLink.kind!=='instance'?[{id:layer.id,name:layer.name}]:[]),
  prepare:async(action,source,position)=>{
    if(!documentReady)throw Error('作品を開いてください。');
    const artwork=controller.document,head=artwork.head,root=artwork.root,selected=controller.selectedLayer;
    const {width,height}=root,existing=selected.imageLink;
    const fit=(w:number,h:number,x?:number,y?:number)=>{
      if(position&&(!Number.isSafeInteger(position.x)||!Number.isSafeInteger(position.y)))throw Error('配置座標は整数で指定してください。');
      const px=position?.x??x??Math.round((width-w)/2),py=position?.y??y??Math.round((height-h)/2);
      if(px<0||py<0||px+w>width||py+h>height)throw Error('画像がすべてキャンバスに収まる座標を指定してください。');
      return {x:px,y:py,width:w,height:h};
    };
    const placed=(image:ImageBitmap|ImageData,link:LayerImageLink)=>placedImage(width,height,image,link);
    const original=source&&root.layers.get(source);
    const create=action==='link'||action==='embed'||action==='instance';
    let edits:Array<{id:LayerId;pixels:Uint8Array;link:LayerImageLink}>=[];
    let fileToRemember:Parameters<typeof rememberImageHandle>|undefined;
    let staleFileKey:string|undefined;
    let needsManualUpdate=false;
    if(action==='instance'||action==='rebind'){
      const ref=original?.imageLink;
      if(!original||!ref||ref.kind==='instance'||original.id===selected.id&&action==='rebind')
        throw Error('リンクまたは埋め込みの元画像を選んでください。同じ画像を参照する複製は元にできません。');
      if(action==='rebind'&&existing?.kind!=='instance')throw Error('元を選び直す複製を選んでください。');
      const placement=fit(existing&&action==='rebind'?existing.width:ref.width,existing&&action==='rebind'?existing.height:ref.height,
        existing&&action==='rebind'?existing.x:ref.x,existing&&action==='rebind'?existing.y:ref.y);
      const link:LayerImageLink={kind:'instance',sourceId:original.id,name:ref.name,digest:ref.digest,...placement};
      edits=[{id:selected.id,pixels:placed(pixelsInPlacement(artwork,original.id,ref),link),link}];
    }else if(action==='move'){
      if(!existing||!position)throw Error('画像を選び、「配置する座標を指定」を有効にしてください。');
      const link={...existing,...fit(existing.width,existing.height)};
      edits=[{id:selected.id,pixels:placed(pixelsInPlacement(artwork,selected.id,existing),link),link}];
    }else{
      if(!create&&existing?.kind!=='linked')throw Error('外部リンクしている元画像のレイヤーを選んでください。');
      const update=existing?.kind==='linked'&&!create?existing:null;
      let opened;
      try{
        opened=action==='update'&&update?{file:await readLinkedFile(update.fileKey),handle:null}:await chooseLinkedImage();
      }catch(error){
        if(action==='update'&&update){unavailableImageLinks.add(update.fileKey);imageLinkPanel?.refresh();}
        throw error;
      }
      const loaded=await decodeLinkedImage(opened.file);
      try{
        if(action==='update'&&update?.digest===loaded.digest){unavailableImageLinks.delete(update.fileKey);imageLinkPanel?.refresh();return null;}
        // Only an automatic refresh may reuse the existing handle identity.
        // If the user picked a different file (or a browser input fallback),
        // use a new key so an older persisted handle cannot reopen it.
        const fileKey=nextLinkedImageFileKey(action==='update'?'update':action==='reselect'?'reselect':'link',
          update?.fileKey??null,()=>crypto.randomUUID());
        if(update&&fileKey!==update.fileKey)staleFileKey=update.fileKey;
        needsManualUpdate=action!=='embed'&&opened.handle===null;
        const natural=Math.min(1,width/loaded.bitmap.width,height/loaded.bitmap.height);
        const placement=update?{x:update.x,y:update.y,width:update.width,height:update.height}:
          fit(Math.max(1,Math.round(natural*loaded.bitmap.width)),Math.max(1,Math.round(natural*loaded.bitmap.height)));
        const common={name:loaded.name,digest:loaded.digest,...placement};
        const link:LayerImageLink=action==='embed'?{...common,kind:'embedded'}:{...common,kind:'linked',fileKey};
        if(opened.handle&&link.kind==='linked')fileToRemember=[fileKey,opened.handle];
        edits.push({id:selected.id,pixels:placed(loaded.bitmap,link),link});
        if(update){
          for(const layer of controller.layers){
            const related=layer.imageLink;
            if(related?.kind!=='instance'||related.sourceId!==selected.id)continue;
            const link:LayerImageLink={...related,name:loaded.name,digest:loaded.digest};
            edits.push({id:layer.id,pixels:placed(loaded.bitmap,link),link});
          }
        }
      }finally{loaded.bitmap.close();}
    }
    const first=edits[0]!;
    const old=create?null:linkPreview(artwork.readBaseRasterPixels(selected.id),width,height);
    const after=linkPreview(first.pixels,width,height);
    const description=(create?'画像を新しいレイヤーに配置します。':`${edits.length}枚の画像を更新します。`)+
      ' 元画像 '+first.link.name+'　版 '+first.link.digest.slice(0,10)+'。'+
      (needsManualUpdate?' このブラウザーでは元ファイルの自動更新ができません。変更したら「元ファイルを選び直す」を使ってください。':'');
    return {before:old,after,description,apply:async()=>{
      await withClipboardAccess(async()=>{
        if(artwork!==controller.document||artwork.head!==head||controller.selectedLayer.id!==selected.id)
          throw Error('作品が変わりました。候補を作り直してください。');
        const tx=artwork.begin(create?'参照画像を配置':'参照画像を更新');
        if(create){
          const id=tx.addRasterSnapshotAbove(selected.id,first.pixels,first.link.name);
          tx.setLayerImageLink(id,first.link);
          controller.lastPersistenceHandoff=tx.commit().persistence;
          controller.selectLayer(id);
        }else{
          for(const entry of edits)tx.updateLayerImagePixels(entry.id,entry.pixels,entry.link);
          controller.lastPersistenceHandoff=tx.commit().persistence;
        }
        if(first.link.kind==='linked'){
          if(needsManualUpdate)unavailableImageLinks.add(first.link.fileKey);
          else unavailableImageLinks.delete(first.link.fileKey);
        }
        return 'edit';
      });
      // The artwork has already been committed. A browser storage failure
      // must not convert a successful image edit into a misleading retry.
      if(fileToRemember){
        const saved=await rememberImageHandle(...fileToRemember);
        if(!saved)byId('status').textContent='参照画像を反映しました。この端末で元ファイルの参照を保存できなかったため、再起動後は元ファイルを選び直してください。';
      }
      if(staleFileKey){
        try{await forgetImageHandle(staleFileKey);}
        catch{byId('status').textContent='参照画像は更新しましたが、古いファイルの参照情報を片付けられませんでした。元画像へのリンクには新しい参照先を使います。';}
      }
    }};
  },
  finish:async action=>{
    const layer=controller.selectedLayer,link=layer.imageLink;
    if(!link)throw Error('リンク・埋め込み・複製の画像レイヤーを選んでください。');
    if(action==='embed'&&link.kind==='embedded')throw Error('この画像はすでに埋め込まれています。');
    const embedded:LayerImageLink={kind:'embedded',name:link.name,digest:link.digest,x:link.x,y:link.y,width:link.width,height:link.height};
    changeLayer(action==='embed'?'現在の画像を埋め込みました。':'独立した描画レイヤーに変換しました。',
      tx=>tx.setLayerImageLink(layer.id,action==='embed'?embedded:null));
  }
});
const layoutPanel=installLayoutPanel(byId('documentBoxBody'),async(groupOnly=false)=>{
  const artwork=controller.document,head=artwork.head,root=artwork.root,referenceId=controller.selectedLayer.id,drawing=surface;
  const ids=root.rootLayerIds.filter(id=>layerBatchIds.has(id));
  if(ids.length<2)throw Error('レイヤー画面で複数選択を開き、整列するレイヤーを2枚以上選んでください。');
  const captureIds=new Set(groupOnly?ids:[...ids,referenceId]);
  const pixels=new Map<LayerId,Uint8Array>();
  await withClipboardAccess(async viewport=>{
    for(const [id,rgba] of await viewport.captureDocumentLayers(captureIds))pixels.set(id,rgba);
    return 'read';
  });
  const {width,height}=root;
  const item=(id:LayerId)=>{
    const layer=root.getLayer(id),rgba=pixels.get(id);
    const bounds=rgba&&alphaBounds(rgba,width,height);
    if(!bounds)throw Error('「'+layer.name+'」には位置合わせできる絵がありません。');
    const fixed=root.isLayerContentLocked(id)||root.isLayerPositionLocked(id)||!!(layer.baseColor||layer.deformation||layer.lineRegions||layer.imageLink);
    return {id,name:layer.name,bounds,fixed};
  };
  const items=ids.map(item),reference=groupOnly?items[0]!:item(referenceId);
  const valid=()=>surface===drawing&&controller.document===artwork&&artwork.head===head&&controller.selectedLayer.id===referenceId&&
    ids.length===layerBatchIds.size&&ids.every(id=>layerBatchIds.has(id));
  return {items,reference,width,height,valid,applyGroup:async options=>{
    if(!valid())throw Error('作品または選択レイヤーが変更されました。');
    const {settings}=groupTransformPlan(items,width,height,options);
    const transformedInk=new Map<LayerId,FillInk>();
    const changes:Array<{
      id:LayerId;pixels:Uint8ClampedArray;deformation?:LayerDeformation;content?:EditableArtwork;
      mask:LayerMask|null
    }>=[];
    // Reject unsupported metadata before rendering or writing ANY selected layer.
    for(const item of items){
      const layer=root.getLayer(item.id),prefix='「'+layer.name+'」';
      if(root.isLayerContentLocked(item.id)||root.isLayerPositionLocked(item.id))throw Error(prefix+'のロックを解除してください。');
      if(layer.baseColor)throw Error(prefix+'は白背景です。描画レイヤーを選んでください。');
      if(layer.imageLink)throw Error(prefix+'は元画像の配置情報を持っています。参照先を保つため、画像の専用画面で個別に編集してください。');
      if(layer.lineRegions)throw Error(prefix+'は線画の領域番号を持っています。領域の対応を保つため、まとめて変形できません。');
      if(layer.editable)editableGroupTransform(layer.editable,settings);
    }
    // Compute one layer at a time. No flattened group image is created.
    for(const item of items){
      const layer=root.getLayer(item.id);
      const linked=!!(layer.vectorMask&&layer.vectorMask.linked!==false);
      const mask=linked?transformLinkedMask(layer.vectorMask!,settings,width,height):null;
      if(layer.editable){
        const content=editableGroupTransform(layer.editable,settings);
        const transformed=await runArtwork({content,width,height,outputWidth:width,outputHeight:height});
        if(!valid())throw Error('変形の計算中に作品または選択が変更されました。');
        changes.push({id:item.id,pixels:transformed,content,mask});continue;
      }
      const saved=layer.deformation;
      if(saved&&(saved.enabled===false||saved.mode!=='affine'||saved.selection||saved.postPaint?.length))
        throw Error('「'+layer.name+'」には範囲付き・ゆがみ・変形後の描画があります。個別に変形してください。');
      if(saved&&(saved.linkedMask!==linked||linked&&saved.maskDigest&&
        await digestLayerMask(layer.vectorMask!)!==saved.maskDigest))
        throw Error('「'+layer.name+'」のマスクが変形後に変更されています。先に個別の変形を確認してください。');
      const combined=saved?composeGroupAffine(savedTransformSettings(saved),settings):settings;
      const original=saved?artwork.revision(saved.sourceRevision).root.getLayer(saved.sourceLayerId??item.id):null;
      const input=saved&&original?await originalTransformPixels(artwork,original,saved.sourceRevision):pixels.get(item.id)!;
      const transformed=await runTransform({pixels:input,width,height,settings:combined,
        selection:null,outputWidth:width,outputHeight:height});
      if(!valid())throw Error('変形の計算中に作品または選択が変更されました。');
      const maskDigest=mask?await digestLayerMask(mask):undefined;
      const deformation:LayerDeformation={
        version:1,sourceRevision:saved?.sourceRevision??head,bounds:saved?.bounds??item.bounds,mode:'affine',
        ...(saved?.sourceLayerId?{sourceLayerId:saved.sourceLayerId}:{}),
        interpolation:settings.interpolation,selection:null,linkedMask:linked,
        affine:{dx:combined.dx,dy:combined.dy,sx:combined.sx,sy:combined.sy,
          angle:combined.angle,shear:combined.shear,cx:combined.cx,cy:combined.cy},
        ...(maskDigest?{maskDigest}:{})
      };
      const ink=await transformInk(artwork,original??layer,saved?.sourceRevision??head,input,transformed,combined,null);
      if(ink)transformedInk.set(item.id,ink);
      changes.push({id:item.id,pixels:transformed,deformation,mask});
    }
    // A transformed source also updates linked results outside the selection.
    const changedPaths=new Map(changes.flatMap(change=>change.content?.kind==='path'?[[change.id,change.content] as const]:[]));
    const first=changedPaths.entries().next().value;
    if(first){
      const dependents=await linkedBooleanUpdates(root.rootLayerIds.flatMap(id=>{
        const content=root.getLayer(id).editable;return content?.kind==='path'?[{id,content}]:[];
      }),first[0],first[1],changedPaths);
      for(const update of dependents){
        const mask=root.getLayer(update.id).vectorMask??null;
        changes.push({id:update.id,content:update.content,mask:null,pixels:await runArtwork({
          content:update.content,width,height,outputWidth:width,outputHeight:height,mask})});
      }
    }
    await withClipboardAccess(async()=>{
      if(!valid())throw Error('作品が変更されました。変形をやり直してください。');
      const tx=artwork.begin('複数レイヤーをまとめて変形');
      try{
        tx.replaceLayerDeformationsBatch(changes.map(({mask:_mask,...entry})=>entry));
        for(const [id,ink] of transformedInk)tx.setFillInk(id,ink);
        for(const change of changes)if(change.mask)tx.setVectorLayerMask(change.id,change.mask);
        controller.lastPersistenceHandoff=tx.commit().persistence;
      }catch(error){tx.cancel();throw error;}
      return 'edit';
    });
  },apply:async moves=>{
    const movedInk=new Map<LayerId,FillInk>();
    const updates=await Promise.all(moves.filter(move=>Math.abs(move.dx)+Math.abs(move.dy)>.01).map(async move=>{
      const {id}=move.item,layer=root.getLayer(id);
      if(move.item.fixed)throw Error('「'+layer.name+'」は移動できません。このレイヤーを基準にするかロックを解除してください。');
      const settings={...initialTransform,dx:move.dx,dy:move.dy};
      const rgba=await runTransform({pixels:pixels.get(id)!,width,height,settings,selection:null,outputWidth:width,outputHeight:height});
      const ink=await transformInk(artwork,layer,head,pixels.get(id)!,rgba,settings,null);
      if(ink)movedInk.set(id,ink);
      const editable=layer.editable?moveEditableArtwork(layer.editable,move.dx,move.dy):null;
      const mask=layer.vectorMask&&layer.vectorMask.linked!==false
        ?transformLayerMask(layer.vectorMask,1,1,move.dx,move.dy):layer.vectorMask??null;
      return {id,pixels:rgba,editable,mask};
    }));
    const movedPaths=new Map(updates.flatMap(update=>update.editable?.kind==='path'
      ?[[update.id,update.editable] as const]:[]));
    const first=movedPaths.entries().next().value;
    if(first){
      const dependents=await linkedBooleanUpdates(root.rootLayerIds.flatMap(id=>{
        const content=root.getLayer(id).editable;
        return content?.kind==='path'?[{id,content}]:[];
      }),first[0],first[1],movedPaths);
      for(const dependent of dependents){
        const mask=root.getLayer(dependent.id).vectorMask??null;
        updates.push({id:dependent.id,editable:dependent.content,mask,pixels:await runArtwork({
          content:dependent.content,width,height,outputWidth:width,outputHeight:height,mask})});
      }
    }
    await withClipboardAccess(async()=>{
      if(!valid())throw Error('計算中に作品が変わりました。');
      const tx=artwork.begin('レイヤーの整列・均等配置');
      tx.placeRasterLayers(updates);
      for(const [id,ink] of movedInk)tx.setFillInk(id,ink);
      controller.lastPersistenceHandoff=tx.commit().persistence;
      return 'edit';
    });
  }};
});
function savedTransformSettings(saved:NonNullable<ReturnType<CoreDocument['root']['getLayer']>['deformation']>):Transform{
  return {...initialTransform,mode:saved.mode,interpolation:saved.interpolation,
    ...('affine' in saved?saved.affine:'strokes' in saved?{liquify:saved.strokes}:
      'mesh' in saved?{mesh:{bounds:saved.bounds,controls:saved.mesh}}:
        {quadrilateral:{bounds:saved.bounds,corners:saved.corners}})};
}
// Reselecting a moved layer reuses the same immutable original revision.
type ActiveMask=NonNullable<ReturnType<NonNullable<typeof c06Selection>['active']>>;
const selectionMoves=new Map<RevisionId,{before:WeakRef<ActiveMask>;after:WeakRef<ActiveMask>}>();
let transformOriginal:{doc:WeakRef<CoreDocument>;revision:RevisionId;layer:LayerId;
  data:Uint8Array|NonNullable<ReturnType<typeof splitSource>>}|undefined;
async function originalTransformPixels(artwork:CoreDocument,original:ReturnType<CoreDocument['root']['getLayer']>,revision:RevisionId){
  if(transformOriginal?.doc.deref()===artwork&&transformOriginal.revision===revision&&transformOriginal.layer===original.id)
    return transformOriginal.data instanceof Uint8Array?transformOriginal.data.slice():
      joinSource(transformOriginal.data,artwork.revision(revision).root.width,artwork.revision(revision).root.height);
  const frozen=captureExport(artwork,original.id,revision),surfaceId=original.surface.descriptor.surfaceId;
  return new Uint8Array(await renderFrozenArtwork({...frozen,layers:[{surfaceId,visible:true,opacity:1}],
    strokes:frozen.strokes.filter(item=>item.surfaceId===surfaceId),
    basePixels:frozen.basePixels?.filter(item=>item.surfaceId===surfaceId)??[]}));
}
let copyTarget:{head:RevisionId;layer:LayerId;selection:WeakRef<ActiveMask>}|undefined;
function resumeSelection(){
 if(!c06Selection?.active())return;
 const quiet=byId('rightDock').dataset.panel!=='documentBox'||!byId('rightDock').classList.contains('open');
 selectCanvasTool('selection',()=>c06Selection?.open(),quiet);
}
let floatingPaste:{revision:RevisionId;layer:LayerId;base:Uint8Array;top:Uint8Array;initial?:Transform}|undefined;
document.addEventListener('illustro:transform-finished',()=>{
 if(activeCanvasTool!=='transform'&&activeCanvasTool!=='move')return;
 if(c06Selection?.active())selectCanvasTool('selection',()=>c06Selection?.open());
 else studioCommand(lastDrawingTool==='eraser'?'erase':'paint');
});
transformPanel=installTransformPanel(byId('documentBoxBody'),async target=>{
  const artwork=controller.document,head=artwork.head,layer=controller.selectedLayer;
  const {width,height}=artwork.root;
  const drawing=surface,activeSelection=c06Selection?.active()??null;
  if(!drawing)throw Error('作品を開いてください。');
  // A fresh selection must address the visible pixels even on a previously moved layer.
  if(floatingPaste&&floatingPaste.revision!==head)floatingPaste=undefined;
  // The pasted pixels are already masked. Follow their pose with the
  // outline only, without applying feathered alpha a second time.
  const copied=target==='layer'&&copyTarget?.head===head&&copyTarget.layer===layer.id&&copyTarget.selection.deref()===activeSelection?activeSelection:null;
  const floating=target==='layer'&&floatingPaste?.revision===head&&floatingPaste.layer===layer.id?floatingPaste:undefined;
  // A saved transform's source predates later drawing. A new move must
  // include those pixels in both the drag frame and the committed image.
  const rebase=target==='layer'&&!!layer.deformation&&(
    // Once the moved mask has been cleared or replaced, move the visible
    // layer as a whole. Never resurrect an old selection from its transform.
    (!!layer.deformation.selection&&(!activeSelection||selectionMoves.get(head)?.after.deref()!==activeSelection))||
    !!layer.deformation.postPaint?.length||artwork.rasterReplayPlan(head).operations.some(
      op=>op.kind==='brush.stroke'&&op.targetEntityIds[0]===layer.id));
  const saved=target==='layer'&&!rebase?layer.deformation:null;
  if(target!=='layer'&&!activeSelection)throw Error('先に範囲を選択してください。');
  if(target!=='boundary'&&(layer.baseColor==='white'||layer.editable||layer.imageLink||artwork.root.isLayerContentLocked(layer.id)||artwork.root.isLayerPositionLocked(layer.id)))
    throw Error('変形できる描画用レイヤーを選び、位置と内容のロックを解除してください。');
  const sourceRevision=saved?.sourceRevision??head;
  const original=artwork.revision(sourceRevision).root.getLayer(saved?.sourceLayerId??layer.id);
  const selection=saved?.selection?readSelectionMask(saved.selection,width,height):target==='layer'?null:activeSelection;
  let pixels:Uint8Array|undefined;
  const marks={x:[] as SnapMark[],y:[] as SnapMark[]};
  await withClipboardAccess(async viewport=>{
    if(target==='boundary'&&activeSelection){
      pixels=new Uint8Array(width*height*4);
      for(let i=0;i<activeSelection.alpha.length;i++){pixels[i*4]=255;pixels[i*4+1]=155;pixels[i*4+3]=activeSelection.alpha[i]!;}
    }else if(floating)pixels=floating.top;
    else if(saved)pixels=await originalTransformPixels(artwork,original,sourceRevision);
    else {
      pixels=(await viewport.captureDocumentLayers(new Set([layer.id]))).get(layer.id);
      if(pixels&&target==='layer'){
        // Preserve sparse originals for large rotations within the same
        // 16 MiB limit. Dense sources still use the frozen export on re-edit.
        const data=pixels.byteLength<=16*1024*1024?pixels.slice():splitSource(pixels,width,height);
        transformOriginal=data?{doc:new WeakRef(artwork),revision:head,layer:layer.id,data}:undefined;
      }
    }
    const otherLayers=artwork.root.rootLayerIds.filter(id=>id!==layer.id&&layerBatchIds.has(id));
    if(otherLayers.length){
      const frames=await viewport.captureDocumentLayers(new Set(otherLayers));
      for(const [id,rgba] of frames){
        const outline=alphaBounds(rgba,width,height),name=artwork.root.getLayer(id).name;
        if(!outline)continue;
        for(const value of [outline.x,outline.x+outline.width/2,outline.x+outline.width])marks.x.push({value,name});
        for(const value of [outline.y,outline.y+outline.height/2,outline.y+outline.height])marks.y.push({value,name});
      }
    }
    return 'read';
  });
  if(!pixels)throw Error('変形する絵を読み込めません。');
  // A floating paste contains only the pasted pixels, not the previous composite.
  const inputRaster=pixels;
  const initialRaster=!floating&&!saved&&target!=='boundary'?pixels:null;
  const knownBounds=selection&&selection===c06Selection?.active()?c06Selection.activeBounds?.():undefined;
  const bounds=saved?.bounds??(selection?(knownBounds===undefined?boundsOfSelection(selection):knownBounds):alphaBounds(pixels,width,height))??{x:0,y:0,width,height};
  const linkedMask=Boolean(!floating&&(saved?saved.linkedMask:target==='layer')&&layer.vectorMask&&layer.vectorMask.linked!==false);
  const replacementOpacity=transformPreviewReplacementOpacity(artwork.root,layer.id,target);
  let previewScene:FrozenExport|undefined;
  // A preview is not an edit. Immutable layer snapshots identify real
  // target mutations while allowing unrelated document revisions.
  const stamp={drawing,artwork,layer,width,height,selection:activeSelection,target};
  const continuousAffine=target!=='boundary'&&!floating&&!linkedMask&&!saved?.postPaint?.length;
  let centerInput:Promise<Uint32Array>|undefined;
  let committedHead=head;
  let encodedSelection=saved?.selection;
  let priorRaster=initialRaster;
  const valid=()=> (!copied||c06Selection?.active()===stamp.selection)&&transformTargetIsCurrent(stamp,{
    drawing:surface,artwork:controller.document,selectedLayerId:controller.selectedLayerId,
    selection:c06Selection?.active()??null
  });
  if(!valid())throw Error('読み込み中に変形する対象が変わりました。変形を開始し直してください。');
  return {
    lineCenters:()=>centerInput??=linePixels(artwork,original,inputRaster,sourceRevision)
      .then(ink=>Uint32Array.from(centers(artwork,original,ink,sourceRevision))),
    continuousAffine,width,height,bounds,name:layer.name,copy:!!copied,
    ...(floating?{initial:floating.initial,underlay:(image:Uint8ClampedArray,w:number,h:number)=>pasteOver(image,floating.base,width,height,w,h)}:{}),
    pixels,selection:target==='boundary'?null:selection,drawing,valid,objectSnap:marks,originalAlphaLocked:!!original.alphaLocked,...(layer.vectorMask?{maskLink:linkedMask}:{}),
    ...(replacementOpacity===null?{}:{replacementLayerId:layer.id,replacementOpacity}),
    ...(target!=='boundary'&&replacementOpacity===null?{compositePreview:async(settings:Transform,originalPixels:Uint8Array,signal:AbortSignal)=>{
      signal.throwIfAborted();
      if(!valid())throw Error('作品が変わったため変形の確認表示を終了しました。');
      previewScene??=captureExport(artwork,undefined,head);
      // Calculate final layer pixels off-thread only after a pause in handle
      // movement. Composite all layers tile by tile, then shrink the result.
      const result=await runTransform({pixels:originalPixels,width,height,settings,selection,
        outputWidth:width,outputHeight:height,...(saved?.postPaint?{postPaint:saved.postPaint}:{})},signal);
      if(floating)pasteOver(result,floating.base,width,height);
      const sourceMask=saved?original.vectorMask:layer.vectorMask;
      const mask=linkedMask&&sourceMask?transformLinkedMask(sourceMask,settings,width,height):layer.vectorMask;
      const surfaceId=layer.surface.descriptor.surfaceId;
      const scene={...previewScene,layers:previewScene.layers.map(item=>item.surfaceId===surfaceId
        ?{...item,...(mask?{mask}:{})}:item)};
      const rect=drawing.viewportRect;
      const {width:w,height:h}=progressiveTransformPreviewSize(width,height,rect.width,rect.height,window.devicePixelRatio,drawing.viewState?.zoom);
      const composite=await artworkPreviewPixels(scene,w,h,{replacement:{surfaceId,pixels:result},signal});
      if(!composite||!valid())throw Error('変形の重なりを表示できませんでした。');
      return new ImageData(new Uint8ClampedArray(composite),w,h);
    }}:{}),
    guides:guidePreferences.enabled?{
      x:[{value:guidePreferences.x??0,name:'定規の基準 X'}],y:[{value:guidePreferences.y??0,name:'定規の基準 Y'}]
    }:null,
    ...(saved?{initial:savedTransformSettings(saved),postPaint:saved.postPaint??[]}:{}),
    apply:async(settings,result,editedOriginal,details)=>{
      if(!valid())throw Error('変形を開始したときの対象から変更されています。');
      if(target==='boundary'){
        const alpha=new Uint8Array(width*height);
        for(let i=0;i<alpha.length;i++)alpha[i]=result[i*4+3]!;
        c06Selection?.replaceActive({width,height,alpha});
        return;
      }
      const quadrilateral=settings.quadrilateral;
      const mode=settings.mode;
      if(saved&&mode!=='affine'&&!cornerMode(mode)&&!meshMode(mode)&&mode!=='liquify')throw Error('元の絵と後から描いた線を保つには、移動・四隅・網・囲い・ゆがみを選んでください。');
      if(linkedMask&&saved?.maskDigest&&layer.vectorMask&&await digestLayerMask(layer.vectorMask)!==saved.maskDigest)
        throw Error('変形後にマスクを編集しています。編集したマスクを保つには、マスクのリンクを外してから変形してください。');
      const sourceMask=saved?original.vectorMask:layer.vectorMask;
      const mask=linkedMask&&sourceMask?transformLinkedMask(sourceMask,settings,width,height):null;
      const maskDigest=mask?await digestLayerMask(mask):null;
      let deformation:LayerDeformation|null=null;
      if(mode==='affine'||cornerMode(mode)||meshMode(mode)||mode==='liquify'){
        const base={version:1 as const,sourceRevision,bounds,interpolation:settings.interpolation,linkedMask,
          ...(saved?.sourceLayerId?{sourceLayerId:saved.sourceLayerId}:{}),
          ...(saved?.postPaint?{postPaint:saved.postPaint}:{}),
          selection:encodedSelection??(target==='selected'&&selection?(encodedSelection=selectionAsLayerMask(selection)):null),
          ...(maskDigest?{maskDigest}:{})
        };
        if(mode==='affine'){
          const {dx,dy,sx,sy,angle,shear,cx,cy}=settings;
          deformation={...base,mode,affine:{dx,dy,sx,sy,angle,shear,cx,cy}};
        }
        if(cornerMode(mode)&&quadrilateral)deformation={...base,mode,corners:quadrilateral.corners};
        if(meshMode(mode)&&settings.mesh)deformation={...base,mode,mesh:settings.mesh.controls};
        if(mode==='liquify')deformation={...base,mode,strokes:settings.liquify??[]};
      }
      const moved=copied?moveSelection(copied,settings):selection&&activeSelection&&(target==='selected'||saved?.selection&&selectionMoves.get(head)?.after.deref()===activeSelection)
        ?details?.selection??moveSelection(selection,settings,saved?undefined:bounds):null;
      const pixels=saved?.postPaint?.length?await replayBrushPasses(saved.postPaint,width,height,new Uint8Array(result)):result;
      const movedInk=floating?null:await transformInk(artwork,original,sourceRevision,inputRaster,pixels,settings,selection,saved?.postPaint,details?.centers,details?.signal);
      // A new drag can already be underway when the previous image arrives.
      // Never replace the pointer owner or commit against another document.
      while(continuousAffine&&drawing.inputActive&&valid()&&!details?.signal?.aborted)await new Promise<void>(resolve=>setTimeout(resolve,12));
      details?.signal?.throwIfAborted();
      await withClipboardAccess(async()=>{
        if(!valid())throw Error('作品が変更されました。');
        details?.signal?.throwIfAborted();
        if(details?.signal)transformPanel?.publishing();
        const previousHead=artwork.head;
        const previousSelection=stamp.selection;
        const tx=artwork.begin(target==='selected'?'選択した絵を変形':'レイヤーを変形');
        if(floating)tx.replaceLayerRaster(layer.id,pasteOver(result,floating.base,width,height));
        else if(rebase)tx.replaceLayerRaster(layer.id,pixels,undefined,undefined,deformation);
        else if(deformation)tx.replaceLayerDeformation(layer.id,pixels,deformation);
        else tx.replaceLayerRaster(layer.id,pixels);
        if(details?.steps)tx.setAffineRun(Object.freeze({steps:details.steps}));
        if(mask)tx.setVectorLayerMask(layer.id,mask);
        if(movedInk)tx.setFillInk(layer.id,movedInk);
        if(editedOriginal)tx.replaceDeformationOriginal(layer.id,editedOriginal,original.vectorMask??null);
        controller.lastPersistenceHandoff=tx.commit().persistence;
        drawing.prepareTransformCommit();
        if(priorRaster&&previousHead===committedHead&&!mask&&!editedOriginal&&pixels instanceof Uint8ClampedArray){
          const delta=fillTiles(priorRaster,pixels,width,height);
          if(delta)drawing.rememberRasterChange(previousHead,artwork.head,layer.surface.descriptor.surfaceId,delta);
        }
        if(floating)floatingPaste={...floating,revision:artwork.head,initial:settings};
        if(continuousAffine){
          stamp.layer=artwork.root.getLayer(layer.id);
          committedHead=artwork.head;
          priorRaster=new Uint8Array(pixels.buffer,pixels.byteOffset,pixels.byteLength);
        }
        if(moved&&previousSelection){
          stamp.selection=moved;
          c06Selection?.replaceActive(moved,details?.bounds);
          selectionMoves.set(artwork.head,{before:new WeakRef(previousSelection),after:new WeakRef(moved)});
          if(selectionMoves.size>128)selectionMoves.delete(selectionMoves.keys().next().value!);
        }
        activeMacroService?.recordArtwork(()=>target==='layer'&&deformation?.mode==='affine'&&!deformation.postPaint?.length
          ?{kind:'affine',affine:deformation.affine}:null);
        return 'edit';
      });
    }
  };
},async()=>{
  const artwork=controller.document,head=artwork.head,layer=controller.selectedLayer;
  if(!layer.deformation)throw Error('再編集できる変形を保持したレイヤーを選んでください。');
  await withClipboardAccess(async()=>{
    if(controller.document!==artwork||artwork.head!==head||controller.selectedLayer.id!==layer.id)
      throw Error('選んだレイヤーが変更されました。');
    const tx=artwork.begin('変形を画像に焼き込む');
    tx.bakeLayerDeformation(layer.id);
    controller.lastPersistenceHandoff=tx.commit().persistence;
    return 'edit';
  });
},async()=>{
  const artwork=controller.document,head=artwork.head,reference=controller.selectedLayer.id;
  await withClipboardAccess(async()=>{
    if(controller.document!==artwork||artwork.head!==head||controller.selectedLayer.id!==reference)
      throw Error('選んだレイヤーが変わりました。');
    const tx=artwork.begin('変形の上に描くレイヤーを追加');
    const id=tx.addRasterLayerAbove(reference);
    tx.renameLayer(id,'変形の上に描くレイヤー');
    controller.lastPersistenceHandoff=tx.commit().persistence;
    controller.selectLayer(id);return 'edit';
  });
},async remove=>{
  const artwork=controller.document,head=artwork.head,layer=controller.selectedLayer,saved=layer.deformation;
  if(!saved)throw Error('再編集できる変形を持つレイヤーを選んでください。');

  const original=artwork.revision(saved.sourceRevision).root.getLayer(saved.sourceLayerId??layer.id);
  const {width,height}=artwork.root;
  const settings=savedTransformSettings(saved),enable=!remove&&saved.enabled===false;
  const linked=!!(saved.linkedMask&&layer.vectorMask?.linked!==false&&original.vectorMask);
  if(linked&&saved.maskDigest&&layer.vectorMask&&await digestLayerMask(layer.vectorMask)!==saved.maskDigest)
    throw Error('変形後にマスクを編集しています。現在のマスクを保つにはリンクを外してください。');
  const mask=linked&&original.vectorMask?(enable?transformLinkedMask(original.vectorMask,settings,width,height):original.vectorMask):null;
  const digest=mask?await digestLayerMask(mask):undefined;
  const before=await originalTransformPixels(artwork,original,saved.sourceRevision);
  const transformed=enable?new Uint8Array(await runTransform({pixels:before,width,height,settings,
    selection:saved.selection?readSelectionMask(saved.selection,width,height):null,outputWidth:width,outputHeight:height})):before;
  const pixels=await replayBrushPasses(saved.postPaint??[],width,height,transformed);
  const toggledInk=await transformInk(artwork,original,saved.sourceRevision,before,pixels,enable?settings:null,
    saved.selection?readSelectionMask(saved.selection,width,height):null,saved.postPaint);
  await withClipboardAccess(async()=>{
    if(controller.document!==artwork||artwork.head!==head||controller.selectedLayer.id!==layer.id)
      throw Error('作品が変更されました。');
    const tx=artwork.begin(remove?'変形のみを取り除く':enable?'変形を有効にする':'変形を無効にする');
    tx.replaceLayerDeformation(layer.id,pixels,remove?null:{...saved,enabled:enable,...(digest?{maskDigest:digest}:{})});
    tx.setFillInk(layer.id,toggledInk);
    if(mask)tx.setVectorLayerMask(layer.id,mask);
    controller.lastPersistenceHandoff=tx.commit().persistence;return 'edit';
  });
  return remove?'元の絵に戻して変形を外しました。':enable?'変形を表示しました。':'変形を隠しました。設定と元の絵は保存されています。';
});
async function collectFillMask(mask:LayerMask,width:number,height:number,valid:()=>boolean){
  const alpha=new Uint8Array(width*height);
  for(let y=0;y<height;y+=TILE){
    const tileHeight=Math.min(TILE,height-y);
    for(let x=0;x<width;x+=TILE){
      const tileWidth=Math.min(TILE,width-x);
      const tile=layerMaskTile(mask,(x/TILE)+','+(y/TILE));
      for(let dy=0;dy<tileHeight;dy++){
        const offset=(y+dy)*width+x;
        if(typeof tile==='number')alpha.fill(tile,offset,offset+tileWidth);
        else alpha.set(tile.subarray(dy*TILE,dy*TILE+tileWidth),offset);
      }
    }
    await new Promise<void>(resolve=>setTimeout(resolve,0));
    if(!valid())throw Error('塗る対象が変わりました。');
  }
  return {width,height,alpha};
}
fillPanel=installFillPanel(byId('documentBoxBody'),{
  selection:()=>c06Selection?.active()??null,
  onContextChanged:updateContextBar,
  drawing:()=>documentReady?surface:null,
  color:()=>hex(foreground.current),
  documentId:()=>controller.document.root.documentId,
  targetId:()=>controller.selectedLayerId,
  imageKind:()=>controller.selectedLayer.fillInk?.image,
  extractInk:async()=>{
    await withClipboardAccess(async drawing=>{
      const artwork=controller.document,layer=controller.selectedLayer,head=artwork.head;
      const pixels=await drawing.fillReference(layer.id);
      if(!pixels||artwork.head!==head||layer!==controller.selectedLayer)throw Error('元の画像が変わりました。');
      const tx=artwork.begin('白背景から線画を抽出');
      const id=tx.addRasterSnapshotAbove(layer.id,removePaper(pixels),'抽出した線画');
      tx.setLayerVisibility(layer.id,false);
      controller.lastPersistenceHandoff=tx.commit().persistence;
      controller.selectLayer(id);
      return 'edit';
    });
  },
  targetName:()=>controller.selectedLayer.name,
  selectTargetForQueuedFill:id=>{
    if(!documentReady||!surface||!controller.document.root.hasLayer(id as LayerId))throw Error('元の塗り対象が見つかりません。');
    controller.selectLayer(id as LayerId);
    renderLayers();updateHistoryButtons();updateQa();
  },
  references:()=>controller.layers.filter(layer=>!layer.lineRegions).map(layer=>({id:layer.id,name:layer.name,
    vector:layer.editable?.kind==='path',visible:controller.document.root.isLayerVisible(layer.id)&&layer.opacity>0})),
  regionLayers:()=>controller.layers.flatMap(layer=>layer.lineRegions?[{id:layer.id,name:layer.name,data:layer.lineRegions}]:[]),
  saveRegion:async(data,id)=>{
    const artwork=controller.document,layer=controller.selectedLayer;
    let created=id;
    await withClipboardAccess(async()=>{
      if(controller.document!==artwork||!artwork.hasRevision(data.sourceRevision))throw Error('元の線画が見つかりません。');
      if(id&&(!artwork.root.hasLayer(id)||!artwork.root.getLayer(id).lineRegions))throw Error('更新する線画領域が見つかりません。');
      const tx=artwork.begin(id?'線画領域を更新':'線画領域を作成');
      created=id??tx.addRasterLayerAbove(layer.id);
      tx.setLineRegions(created,data);
      if(created!==id){
        tx.renameLayer(created,'線画領域');
        tx.setLayerVisibility(created,false);
        tx.setLayerLocked(created,true);
      }
      controller.lastPersistenceHandoff=tx.commit().persistence;
      return 'edit';
    });
    return created!;
  },
  capture:async(reference,destination,layerIds,needTarget,stored,previewOnly,regionMode)=>{
    const artwork=controller.document,head=artwork.head,root=artwork.root,layer=controller.selectedLayer;
    const drawing=surface,selection=c06Selection?.active()??null;
    if(!drawing)throw Error('作品を開いてください。');
    if(needTarget&&destination==='active'&&(layer.baseColor==='white'||layer.editable||layer.lineRegions||layer.imageLink||layer.blend?.gradientMap||layer.blend?.adjustment||root.isLayerContentLocked(layer.id)))
      throw Error('塗れるレイヤーを選ぶか、新しいレイヤーに塗ってください。');
    if(needTarget&&destination==='under'&&layer.baseColor==='white')throw Error('白い背景より上に塗りレイヤーを作ってください。');
    if(needTarget&&destination!=='active'&&root.groupsForLayer(layer.id).some(group=>group.locked))
      throw Error('新しい彩色レイヤーを置くグループのロックを解除してください。');
    const revision=stored?.sourceRevision??head,referenceRoot=artwork.revision(revision).root;
    const mode=stored?.reference??reference;
    const sourceIds:readonly LayerId[]=stored?.sources??(mode==='active'?[layer.id]:mode==='merged'?[]:layerIds as readonly LayerId[]);
    let target:Uint8Array|null=null;
    const {width,height}=root;
    if(referenceRoot.width!==width||referenceRoot.height!==height)throw Error('保存した領域と現在の作品の大きさが違います。解析を更新してください。');
    if(needTarget&&destination==='active'){
      if(previewOnly)target=await drawing.fillReference(layer.id);
      else await withClipboardAccess(async()=>{target=await drawing.fillReference(layer.id);return 'read';});
    }
    // The raw target is already the exact reference on a plain active layer.
    const reuse=target&&mode==='active'&&revision===head&&sourceIds.length===1&&sourceIds[0]===layer.id&&
      layer.opacity===1&&!layer.vectorMask?.enabled&&!layer.clipSourceId&&!layer.blend&&!root.groupsForLayer(layer.id).length;
    const automatic=regionMode&&!stored&&mode!=='vector'&&mode!=='vector-visible';
    const ids=mode==='merged'?root.rootLayerIds:sourceIds;
    const source=automatic?await boundaries(artwork,ids,layer.id,target,id=>drawing.fillReference(id),mode==='active')
      :reuse&&target?target:await readFillReference(artwork,revision,mode,sourceIds);
    const ink=target&&automatic?await linePixels(artwork,layer,target,head):null;
    const keepLine=automatic&&layer.fillInk?.image!=='paper'&&layer.fillInk?.image!=='color'&&ids.includes(layer.id)&&!layer.fillInk?.excluded&&(mode==='active'||root.isLayerVisible(layer.id));
    if(needTarget&&destination==='active'&&!target)throw Error('塗りつぶしに必要な画像を取得できません。');
    const valid=()=>surface===drawing&&controller.document===artwork&&artwork.head===head&&
      controller.selectedLayer.id===layer.id&&(c06Selection?.active()??null)===selection;
    const targetMask=needTarget&&destination==='active'&&layer.vectorMask?.enabled
      ?await collectFillMask(layer.vectorMask,width,height,valid):null;
    let applied:{revision:RevisionId;id:LayerId}|null=null;
    const canAdjust=()=>!!applied&&surface===drawing&&controller.document===artwork&&artwork.head===applied.revision&&
      controller.selectedLayer.id===applied.id&&!drawing.hasUncommittedInput&&!historyPending&&(c06Selection?.active()??null)===selection;
    return {
      name:mode==='merged'?'見えている絵':sourceIds.map(id=>referenceRoot.getLayer(id).name).join('、'),
      targetName:destination==='active'?layer.name:destination==='under'?'下に新規レイヤー':'上に新規レイヤー',
      key:root.documentId+':'+(mode==='merged'?'merged':(mode==='vector'||mode==='vector-visible'?mode+':':'')+sourceIds.join(',')),
      sourceIds,reference:mode,revision,
      referenceValid:()=>surface===drawing&&controller.document===artwork&&
        (mode==='merged'?(()=>{
          const original=referenceRoot.rootLayerIds.filter(id=>!referenceRoot.getLayer(id).lineRegions);
          const present=artwork.root.rootLayerIds.filter(id=>!artwork.root.getLayer(id).lineRegions);
          return original.length===present.length&&original.every((id,index)=>id===present[index]&&
            referenceRoot.getLayer(id)===artwork.root.getLayer(id)&&referenceRoot.isLayerVisible(id)===artwork.root.isLayerVisible(id));
        })():sourceIds.every(id=>artwork.root.hasLayer(id)&&artwork.root.getLayer(id)===referenceRoot.getLayer(id)))&&
        artwork.root.width===width&&artwork.root.height===height,
      width,height,source,target,selection,targetMask,alphaLocked:destination==='active'&&!!layer.alphaLocked,valid,canAdjust,
      select:mask=>c06Selection?.replaceActive(mask),
      patchable:!!target&&!layer.deformation&&destination==='active'&&layer.surface.descriptor.sampleEncoding==='rgba.unorm8.v1',
      ...(keepLine&&ink?{ink}:{}),
      apply:async(pixels,color,hints,patch,lines,opaque)=>{
        await withClipboardAccess(async()=>{
        if(applied?!canAdjust():!valid())throw Error('作品が変わったため塗りを取り消しました。');
        const tx=applied?artwork.beginAdjustment(applied.revision,'調整した塗りつぶし'):artwork.begin('塗りつぶす');
        const id=destination==='active'?layer.id:tx.addRasterSnapshotAbove(layer.id,pixels!,hints?'色指示の彩色':fillLayerName(destination,color),false,true,destination==='under');
        const measure=performance.now();
        const delta=patch??(pixels&&target&&!applied&&!hints&&destination==='active'&&layer.surface.descriptor.sampleEncoding==='rgba.unorm8.v1'
          ?fillTiles(target,pixels,width,height):undefined);
        // Painting changes the transformed pixels. Snapshot the visible
        // result in this same undo step, without replaying later strokes twice.
        if(destination==='active'&&layer.deformation){
          if(!pixels)throw Error('移動後の塗り画像を取得できません。');
          tx.replaceLayerRaster(id,pixels,undefined,undefined,null);
        }else if(delta)tx.patchLayerRasterTiles(id,delta.blocks,delta.next);
        else if(destination==='active')tx.replaceLayerRaster(id,pixels!);
        if(lines){
          const base=ink??new Uint8Array(width*height*4);
          const changes=delta??(pixels?fillTiles(target??base,pixels,width,height,Infinity):undefined);
          if(changes)tx.setFillInk(id,{...rememberInk(base,width,height,changes,target?layer.fillInk:null),
            centers:target?centers(artwork,layer,base,head):[]});
        }
        if(hints)tx.setLineRegions(hints.id,hints.recipe);
        const receipt=tx.commit();
        controller.lastPersistenceHandoff=receipt.persistence;
        const used=fromHex(color);if(used&&!hints)foreground.used(used);
        if(performance.getEntriesByName('illustro-profile').length)
          performance.measure('fill-stage-and-commit',{start:measure});
        if(delta)drawing.rememberRasterChange(head,receipt.revision.id,layer.surface.descriptor.surfaceId,delta);
        if(automatic&&lines&&target&&!applied)retainBoundary(artwork,layer,artwork.root.getLayer(id));
        controller.selectLayer(id);applied={revision:receipt.revision.id,id};
        if(opaque)drawing.presentCommittedFill(opaque,color);
        return 'edit';
        }).finally(()=>drawing.retireCommittedFill());
        // Fill commits are asynchronous: synchronize every Undo/Redo control only after commit.
        queueLatestCommit();updateHistoryButtons();updateQa();
      }
    };
  }
});
const artworkActions:ArtworkActions={
  context:()=>{
    const drawing=surface,layer=controller.selectedLayer;
    if(!drawing||!documentReady)return null;
    const {width,height}=controller.document.root;
    return {width,height,color:hex(foreground.current),drawing,documentKey:controller.document,
      snapGuidedPath:points=>snapArtworkPathToGuide(points,controller.document.root.artworkGuides.filter(g=>g.enabled).slice(-1),
        guidePreferences,drawing.preferredArtworkGuideId),
      selected:{id:layer.id,name:layer.name,content:layer.editable??null,mask:layer.vectorMask??null},
      selectionMask:()=>{const selection=c06Selection?.active();return selection?selectionAsLayerMask(selection):null;},
      paths:controller.layers.flatMap(item=>item.editable?.kind==='path'?[{id:item.id,name:item.name,content:item.editable}]:[]),
      missingFontCandidates:controller.layers.flatMap(item=>item.editable?.kind==='text'
        ?textFontAssetIds(item.editable).map(assetId=>({name:item.name,assetId})):[])};
  },
  save:async(content,name,editing,initialMask,hideSourcePaths,output='vector',sourceOf,signal)=>{
    const artwork=controller.document,head=artwork.head,drawing=surface,selection=c06Selection?.active();
    if(!drawing||!documentReady)throw Error('作品を開いてください。');
    const {width,height}=artwork.root,reference=controller.selectedLayer.id;
    if(editing&&reference!==editing){
      const result=sourceOf===reference?artwork.root.getLayer(reference).editable:null;
      if(result?.kind!=='path'||!result.booleanOperands?.sourceLayerIds?.includes(editing))
        throw Error('編集するレイヤーを選び直してください。');
    }
    const sources=validatedBooleanSourceVisibility(artwork.root,hideSourcePaths??[],editing);
    const selected=editing?artwork.root.getLayer(editing):null;
    const previous=selected?.editable??null;
    const mask=selected?selected.vectorMask??null:
      initialMask!==undefined?initialMask:selection?selectionAsLayerMask(selection):null;
    if(content.kind==='path'&&previous?.kind==='path'&&previous.originalStrokeLayer)
      content={...content,opacity:previous.opacity??1,originalStrokeLayer:previous.originalStrokeLayer};
    const pixels=await runArtwork({content,width,height,outputWidth:width,outputHeight:height,mask});
    const linked=editing&&content.kind==='path'&&output==='vector'
      ?await linkedBooleanUpdates(artwork.root.rootLayerIds.flatMap(id=>{
        const item=artwork.root.getLayer(id).editable;
        return item?.kind==='path'?[{id,content:item}]:[];
      }),editing,content):[];
    const linkedPixels:Array<{id:LayerId;content:EditablePath;pixels:Uint8ClampedArray<ArrayBuffer>}>=[];
    for(const update of linked){
      const layer=artwork.root.getLayer(update.id);
      linkedPixels.push({...update,pixels:await runArtwork({content:update.content,width,height,
        outputWidth:width,outputHeight:height,mask:layer.vectorMask??null})});
    }
    if(signal?.aborted)throw Error('ベクター描画を取り消しました。');
    await withClipboardAccess(async()=>{
      if(signal?.aborted)throw Error('ベクター描画を取り消しました。');
      if(surface!==drawing||controller.document!==artwork||artwork.head!==head||controller.selectedLayer.id!==reference)
        throw Error('作品が変更されたため中止しました。');
      const tx=artwork.begin(editing?'図形・文字などを編集':'編集できるレイヤーを追加');
      let id:LayerId;
      if(editing&&linkedPixels.length){
        tx.replaceEditableArtworkBatch([{id:editing,pixels,content},...linkedPixels]);id=editing;
      }else id=saveArtworkSnapshot(tx,reference,pixels,content,name,editing,mask,output);
      // Keep the operands for future edits, but show only the boolean result.
      // Source visibility and result creation must share a single Undo step.
      for(const sourceId of sources)tx.setLayerVisibility(sourceId,false);
      controller.lastPersistenceHandoff=tx.commit().persistence;
      if(content.kind==='text'){const used=fromHex(content.color);if(used)foreground.used(used);}
      controller.selectLayer(sourceOf??id);
      return 'edit';
    });
  },
  remove:async id=>withClipboardAccess(async()=>{
    const artwork=controller.document,root=artwork.root;
    if(controller.selectedLayer.id!==id||root.getLayer(id).editable?.kind!=='path')
      throw Error('消すベクターレイヤーを選び直してください。');
    const tx=artwork.begin('ベクター線をまるごと消す');
    if(!tx.deleteRasterLayers(new Set([id]))){
      tx.cancel();throw Error('削除できるベクターレイヤーがありません。');
    }
    controller.lastPersistenceHandoff=tx.commit().persistence;
    controller.reconcileSelection(root.rootLayerIds);
    return 'edit';
  }),
  rasterize:async id=>withClipboardAccess(async()=>{
    const artwork=controller.document,layer=artwork.root.getLayer(id);
    if(!layer.editable||artwork.root.isLayerContentLocked(id))throw Error('編集できるロックされていないレイヤーを選んでください。');
    const tx=artwork.begin('レイヤーを描画用に変換');
    tx.setEditableArtwork(id,null);
    controller.lastPersistenceHandoff=tx.commit().persistence;
    return 'edit';
  })
};
strokeCorrection=installStrokeCorrection(byId('documentBoxBody'),{
  latest:()=>surface?.correctionStroke?.revision===controller.document.head?surface.correctionStroke:null,
  size:()=>controller.document.root,
  apply:async(source,path)=>withClipboardAccess(async drawing=>{
    const artwork=controller.document,{width,height}=artwork.root;
    if(drawing.correctionStroke!==source)throw Error('直前の線が変わりました。補正候補を開き直してください。');
    const selection=source.selection?selectionAsLayerMask(source.selection):null;
    const layer=artwork.root.getLayer(source.layer),mask=layer.vectorMask??null;
    const [corrected,original]=await Promise.all([
      runArtwork({content:path,width,height,outputWidth:width,outputHeight:height}),
      replayBrushPasses([{selection,records:[source.record]}],width,height,new Uint8Array(width*height*4))
    ]);
    if(surface!==drawing||controller.document!==artwork||artwork.head!==source.revision)
      throw Error('作品が変わったため中止しました。');
    const tx=artwork.beginAdjustment(source.revision,'手描き線の形状補正');
    const originalId=tx.addRasterSnapshotAbove(source.layer,original,'補正前の手描き線',true);
    const id=tx.addRasterSnapshotAbove(source.layer,corrected,'補正した形状',true);
    tx.setLayerVisibility(originalId,false);
    tx.setEditableArtwork(id,{...path,originalStrokeLayer:originalId});
    if(source.selection){
      const alpha=mask?Uint8Array.from(source.selection.alpha,(value,index)=>
        Math.round(value*layerMaskCoverage(mask,index%width,Math.floor(index/width)))):source.selection.alpha;
      tx.setVectorLayerMask(id,selectionAsLayerMask({width,height,alpha}));
    }
    controller.lastPersistenceHandoff=tx.commit().persistence;
    controller.selectLayer(id);
    return 'edit';
  }),
  restore:async()=>withClipboardAccess(async()=>{
    const artwork=controller.document,layer=controller.selectedLayer,editable=layer.editable;
    const original=editable?.kind==='path'?editable.originalStrokeLayer as LayerId|undefined:undefined;
    if(!original||!artwork.root.hasLayer(original)||!layer.visible)
      throw Error('表示中の補正した形状レイヤーを選んでください。');
    const tx=artwork.begin('元の手描き線に戻す');
    tx.setLayerVisibility(layer.id,false);
    tx.setLayerVisibility(original,true);
    controller.lastPersistenceHandoff=tx.commit().persistence;
    controller.selectLayer(original);
    return 'edit';
  })
});
c04Commands.registerProvider(()=>[{
  id:'strokeCorrection',label:'直前の手描き線を補正',category:'描画',aliases:'図形 形状補正',
  availability:()=>surface?.correctionStroke?null:'補正できる手描き線を描いてください。',
  execute:()=>{shellUi.openBox('documentBox');strokeCorrection?.show();}
}]);
installShapeGradientPanel(byId('documentBoxBody'),artworkActions);
function lastRasterFilter(artwork:CoreDocument,id:LayerId){
  const operation=artwork.operationsTo().findLast(op=>
    ['document.crop','document.canvas-resize','document.image-resize'].includes(op.kind)||
    op.targetEntityIds[0]===id&&['layer.snapshot','raster.strict-delta','brush.stroke'].includes(op.kind));
  const source=operation?.sourceRevisionIds.at(-1);
  const value=operation?.parameters.rasterFilter;
  if(!source||!value||typeof value!=='object'||!artwork.hasRevision(source))return null;
  const {version,steps,mask}=value as {version:unknown;steps:unknown;mask:Parameters<typeof validateLayerMask>[0]};
  const recipe=readEffectSteps(steps);
  if(version!==1||!recipe)return null;
  const decoded=mask?validateLayerMask(mask):null;
  if(decoded&&decoded.shape!=='pixels')return null;
  return {source,steps:recipe,mask:decoded};
}
const rasterEffectPanel=installRasterEffects(byId('effectsBoxBody'),{
  target:()=>{
    const artwork=controller.document,head=artwork.head,layer=controller.selectedLayerId,drawing=surface;
    return ()=>controller.document===artwork&&artwork.head===head&&controller.selectedLayerId===layer&&surface===drawing;
  },
 point:e=>{if(!surface)return null;const rect=surface.viewportRect,p=surface.screenToDocument({x:e.clientX-rect.left,y:e.clientY-rect.top}),r=controller.document.root;return {x:p.x/r.width,y:p.y/r.height};},
  asAdjustment:step=>adjustmentPanel.fromEffect(step),
  preview:image=>surface?.showArtworkPreview(image,false,controller.selectedLayerId,controller.selectedLayer.opacity),
  selectionMask:()=>{
    const selection=c06Selection?.active();
    return selection?selectionAsLayerMask(selection):null;
  },
  capture:async (edit,_explicitMasks)=>{
    const artwork=controller.document,head=artwork.head,root=artwork.root,layer=controller.selectedLayer,drawing=surface;
    if(!drawing||!documentReady)throw Error('作品を開いてください。');
    if(layer.baseColor||layer.editable||layer.deformation||layer.lineRegions||layer.imageLink||layer.blend?.adjustment||root.isLayerContentLocked(layer.id))
      throw Error('編集できる、ロックされていない描画レイヤーを選んでください。');
    const saved=edit?lastRasterFilter(artwork,layer.id):null;
    if(edit&&!saved)throw Error('再編集できる効果がありません。効果の後に描いた線がある場合はその編集を戻してください。');
    const {width,height}=root,source=saved?.source??head,original=artwork.revision(source).root;
    if(original.width!==width||original.height!==height||!original.hasLayer(layer.id))throw Error('効果の原本が見つかりません。');
    const currentSelection=c06Selection?.active()??null;
    const mask=saved?(saved.mask?readSelectionMask(saved.mask,width,height):null):currentSelection;
    const valid=()=>artwork===controller.document&&head===artwork.head&&controller.selectedLayer.id===layer.id&&
      surface===drawing&&(edit||(c06Selection?.active()??null)===currentSelection);
    const pixels=source===head&&!drawing.busy&&!drawing.inputActive&&!drawing.hasUncommittedInput
      ?(await drawing.captureDocumentLayers(new Set([layer.id]))).get(layer.id)
      :await originalTransformPixels(artwork,original.getLayer(layer.id),source);
    if(!pixels)throw Error('対象レイヤーの画素を取得できませんでした。');
    if(!valid())throw Error('選んだレイヤーや範囲が変更されました。');
    return {source:pixels,width,height,mask:mask?.alpha??null,alphaLocked:!!layer.alphaLocked,name:layer.name,
      steps:saved?.steps??[],valid,apply:async(result,steps,backup)=>withClipboardAccess(async()=>{
        if(!valid())throw Error('効果の適用先が変わりました。');
        const before=backup&&source!==head?(await drawing.captureDocumentLayers(new Set([layer.id]))).get(layer.id):pixels;
        if(!valid()||!before)throw Error('適用前の画像を取得できません。');
        const tx=artwork.begin('レイヤーのフィルター');
        const savedMask=saved?.mask??(mask?selectionAsLayerMask(mask):null);
        tx.replaceLayerRaster(layer.id,result,source,undefined,undefined,{version:1,steps,mask:savedMask});
        if(backup){
          const id=tx.addRasterSnapshotAbove(layer.id,before,layer.name.slice(0,4050)+'（効果の前）',true);
          tx.setLayerVisibility(id,false);
        }
        controller.lastPersistenceHandoff=tx.commit().persistence;
        if(!backup&&source===head){
          const delta=fillTiles(pixels,result,width,height);
          if(delta)drawing.rememberRasterChange(head,artwork.head,layer.surface.descriptor.surfaceId,delta);
        }
        return 'edit';
      })};
  },
  bake:async (copy,composite=false)=>{
    const artwork=controller.document,head=artwork.head,layer=controller.selectedLayer,root=artwork.root;
    if(composite){
      const frozen=captureExport(artwork),{width,height}=frozen;
      const ratio=Math.min(1,420/Math.max(width,height)),w=Math.max(1,Math.round(width*ratio)),h=Math.max(1,Math.round(height*ratio));
      const preview=await artworkPreviewPixels(frozen,w,h);
      const action=await appChoose('合成を作品サイズ（'+width+' × '+height+' px、8ビット）で固定します。マスク・クリップ・グループの見た目を含みます。元のレイヤーは保持します。',
        [{value:'copy',label:'非表示コピーを追加'},{value:'visible',label:'元を隠して統合版を表示'},
          {value:'sized',label:'寸法を指定して別作品に保存'}],
        artworkComparison(w,h,[{label:'固定する外観',pixels:preview}]));
      if(!action)return false;
      if(action==='sized'){
        const dimensions=await appPrompt('別作品の幅と高さ（px）を指定します。色深度は8ビットです。',width+', '+height,{
          validate:value=>{
            const parts=value.trim().split(/[\s,、]+/).map(Number),[x,y]=parts;
            return parts.length===2&&parts.every(Number.isInteger)&&x!>=1&&y!>=1&&x!<=8192&&y!<=8192&&x!*y!<=16_777_216
              ?null:'1〜8192px、合計1677万画素以内で幅と高さを指定してください。';
          }
        });
        if(dimensions===null)return false;
        const [targetWidth,targetHeight]=dimensions.trim().split(/[\s,、]+/).map(Number) as [number,number];
        const sourcePixels=await renderFrozenArtwork(frozen);
        const resized=new Uint8Array(resizeImagePixels(sourcePixels,width,height,targetWidth,targetHeight,'auto'));
        const title=root.name.slice(0,100)+'（統合コピー）';
        const newWork=new CoreDocument({name:title,width:targetWidth,height:targetHeight,
          ...(root.info.dpi?{dpi:root.info.dpi}:{}),...(root.info.author?{author:root.info.author}:{})});
        const id=newWork.defaultRasterLayerId,tx=newWork.begin('選んだ寸法で外観を固定');
        tx.replaceLayerRaster(id,resized);tx.commit();
        const encoded=await createPortableDocument({document:newWork,selectedLayerId:id});
        await openPortableDocument(encoded.bytes);
        c06Download(new Blob([new Uint8Array(encoded.bytes)],{type:'application/octet-stream'}),title.replace(/[\/:*?"<>|]/g,'_')+'.illustro');
        return true;
      }
      await withClipboardAccess(async()=>{
        if(artwork!==controller.document||artwork.head!==head||controller.selectedLayer.id!==layer.id)
          throw Error('対象が変わりました。');
        const result=await renderFrozenArtwork(frozen);
        if(artwork!==controller.document||artwork.head!==head)throw Error('作品が変わりました。');
        const tx=artwork.begin('マスク・合成を含めた外観を固定');
        const id=tx.addRasterSnapshotAbove(root.rootLayerIds.at(-1)!,result,'外観を統合したコピー',false,false);
        if(action==='copy')tx.setLayerVisibility(id,false);
        else for(const source of root.rootLayerIds)if(root.getLayer(source).visible)tx.setLayerVisibility(source,false);
        controller.lastPersistenceHandoff=tx.commit().persistence;controller.selectLayer(id);
        return 'edit';
      });
      return true;
    }
    if(!lastRasterFilter(artwork,layer.id))throw Error('設定を保持しているフィルターのレイヤーを選んでください。');
    await withClipboardAccess(async()=>{
      if(artwork!==controller.document||artwork.head!==head||controller.selectedLayer.id!==layer.id)
        throw Error('対象が変わりました。');
      const result=await originalTransformPixels(artwork,layer,head),tx=artwork.begin(copy?'効果の固定コピーを作る':'効果を画素に固定');
      if(copy){
        const id=tx.addRasterSnapshotAbove(layer.id,result,layer.name.slice(0,4060)+'（効果を固定）',true);
        tx.setLayerVisibility(id,false);
      }else tx.replaceLayerRaster(layer.id,result);
      controller.lastPersistenceHandoff=tx.commit().persistence;
      return 'edit';
    });
    return true;
  }
});
c04Commands.registerProvider(()=>[{
  id:'rasterEffects',label:'レイヤーのフィルターを開く',category:'色',aliases:'ぼかし シャープ ごみ取り ノイズ',
  availability:()=>documentReady?null:'先に作品を開いてください。',
  execute:()=>{shellUi.openBox('effectsBox');rasterEffectPanel.open();}
}]);
// Search and quick slots resolve the same catalog and document as the panels.
const studioReady=()=>documentReady?null:'先に作品を開いてください。';
const studioCatalog=[
 ...Object.entries(rasterEffects).map(([kind,effect])=>({
   id:'filter:'+kind,label:effect.label+' を選ぶ',category:'画像効果',
   aliases:['フィルター',effect.id,...effect.parameters.map(p=>p.label)].join(' '),
   availability:studioReady,
   execute:()=>{shellUi.openBox('effectsBox');rasterEffectPanel.open(kind as RasterEffect);}
 })),
 ...LAYER_BLEND_MODES.map(mode=>({
   id:'blend:'+mode,label:'合成を「'+layerBlendNames[mode]+'」に変更',category:'レイヤー',
   aliases:'合成モード '+mode,
   availability:()=>studioReady()??(blendChoice.disabled?'変更できるレイヤーを選んでください。':null),
   execute:()=>applyLayerBlend(mode)
 })),
 ...Object.entries({
   links:'リンク画像・埋め込みの編集',proof:'印刷時の色を確認する',works:'作品一覧で検索・整理する',protection:'保存と自動保護の状態を確認する',
   presets:'登録した図形・定規を配置する',workTime:'作業時間を確認・補正する',batch:'複数の作品を一括出力する',
   document:'作品・キャンバスの設定',export:'画像・交換形式を書き出す',clipboard:'コピーと貼り付けの設定',
   rulers:'定規とガイドの編集',shapes:'絵の上で図形を作る',
   stroke:'直前の一筆を調整・分離・定規にする',pick:'絵からレイヤーを選ぶ',
   trail:'絵をなぞって配色を拾う',gradient:'絵の上でグラデーションを作る',all:'全選択',invert:'選択範囲を反転',undoSelection:'選択だけ元に戻す',redoSelection:'選択だけやり直す',
   text:'文字の編集',vector:'ベクターの編集',history:'履歴から取り出す'
 }).map(([id,label])=>({
   id:'studio:'+id,label,category:'制作',aliases:'直接操作',
   availability:()=>studioReady()??(id==='stroke'&&!surface?.correctionStroke?'編集できる一筆がありません。':null),
   execute:()=>studioCommand(id)
 }))
];
c04Commands.registerProvider(()=>{
 const visible=new Set(Array.from(byId<HTMLSelectElement>('brush').options,o=>o.value));
 return [...studioCatalog,...(surface?.brushes??[]).filter(b=>!visible.has(b.id)).map(b=>({
   id:'brush:'+b.id,label:b.name,category:'ブラシ',aliases:'筆 ペン プリセット',
   availability:studioReady,execute:macroExecutor('brush:'+b.id)!,completion:true
 }))];
});
const adjustmentPanel=installAdjustmentPanel(byId('effectsBoxBody'),async edit=>{
  const artwork=controller.document,head=artwork.head,root=artwork.root,drawing=surface,layer=controller.selectedLayer;
  const currentSelection=c06Selection?.active()??null,initial=edit?layer.blend?.adjustment??null:null;
  if(!documentReady||!drawing)throw Error('作品を開いてください。');
  if(edit&&!initial)throw Error('調整レイヤーを選んでください。');
  if(edit?root.isLayerContentLocked(layer.id):root.groupsForLayer(layer.id).some(group=>group.locked))
    throw Error('先にロックを解除してください。');
  const clippedSource=(clipped:boolean)=>clipped?(edit?root.availableClippingSource(layer.id):root.clippingSource(layer.id)??layer):null;
  const mask=currentSelection?selectionAsLayerMask(currentSelection):null;
  const valid=()=>controller.document===artwork&&artwork.head===head&&surface===drawing&&controller.selectedLayer.id===layer.id&&
    (c06Selection?.active()??null)===currentSelection;
  const validOptions=(clipped:boolean,useSelection:boolean)=>{
    if(!valid())throw Error('編集先または選択範囲が変わりました。');
    const clip=clippedSource(clipped);
    if(clipped&&!clip)throw Error('同じグループにクリッピング元がありません。');
    if(useSelection&&!mask)throw Error('先に範囲を選択してください。');
    return {clip,scope:useSelection?mask:edit?layer.vectorMask??null:null};
  };
  return {display:image=>drawing.showArtworkPreview(image,true),initial,strength:edit?Math.round(layer.opacity*100):100,clipped:!!(edit&&layer.clipSourceId),selected:!!mask,
    preview:async (blend,opacity,clipped,useSelection)=>{
      const {clip,scope}=validOptions(clipped,useSelection),base=captureExport(artwork,undefined,head),layers=[...base.layers];
      const source=layer.surface.descriptor.surfaceId,position=layers.findIndex(item=>item.surfaceId===source);
      const {clipSurfaceId:_oldClip,mask:_oldMask,...anchor}=layers[position]!;
      const candidate={...anchor,surfaceId:edit?source:'adjustment-preview',opacity,blend,
        ...(scope?.enabled?{mask:scope}:{}),...(clip?{clipSurfaceId:clip.surface.descriptor.surfaceId}:{})};
      layers.splice(position+(edit?0:1),edit?1:0,candidate);
      const scale=Math.min(1,360/Math.max(base.width,base.height)),width=Math.max(1,Math.round(base.width*scale)),height=Math.max(1,Math.round(base.height*scale));
      async function render(scene:FrozenExport){
        const pixels=await renderFrozenArtworkTiledPreview(scene,width,height)??new Uint8ClampedArray(
          resizeImagePixels(await renderFrozenArtwork(scene),base.width,base.height,width,height,'auto'));
        if(!valid())throw Error('比較中に作品が変わりました。');
        return new ImageData(new Uint8ClampedArray(pixels),width,height);
      }
      return [await render(base),await render({...base,layers})];
    },
    apply:(blend,opacity,clipped,useSelection,label)=>withClipboardAccess(async()=>{
      const {scope}=validOptions(clipped,useSelection);
      const tx=artwork.begin(edit?'調整レイヤーを編集':'調整レイヤーを追加');
      const id=edit?layer.id:tx.addAdjustmentLayerAbove(layer.id,blend,clipped);
      let changed=!edit;
      if(edit){
        changed=tx.setLayerBlend(id,blend);
        changed=tx.setLayerClipping(id,clipped)||changed;
      }else tx.renameLayer(id,label);
      changed=tx.setLayerOpacity(id,opacity)||changed;
      if(useSelection&&scope)changed=tx.setVectorLayerMask(id,scope)||changed;
      if(!changed){tx.cancel();return 'read';}
      controller.lastPersistenceHandoff=tx.commit().persistence;
      controller.selectLayer(id);return 'style';
    }),
  };
});
c04Commands.registerProvider(()=>[{
  id:'colorAdjustment',label:'色の調整レイヤーを開く',category:'色',aliases:'明るさ コントラスト レベル カーブ 露出 彩度',
  availability:()=>documentReady?null:'作品を開いてください。',
  execute:()=>{shellUi.openBox('effectsBox');return adjustmentPanel.show(!!controller.selectedLayer.blend?.adjustment);}
},{
  id:'colorTemperatureAdjustment',label:'色温度・色かぶりを調整',category:'色',aliases:'全体 色調 Tint FX-108',
  availability:()=>documentReady?null:'作品を開いてください。',
  execute:()=>{shellUi.openBox('effectsBox');return adjustmentPanel.show(controller.selectedLayer.blend?.adjustment?.kind==='temperature','temperature');}
}]);
// Beyond the full-layer snapshot budget, fold occupied WebGL tiles into
// one exact image. Keep the existing replay path for non-local blending.
async function largeGradientInput(doc:CoreDocument,drawing:BrushSurface,target:LayerId,signal:AbortSignal){
  const root=doc.root,{width,height}=root,head=doc.head;
  if(drawing.backend!=='WebGL2'||drawing.busy||drawing.hasUncommittedInput||
     root.colorProfileId!=='srgb'||width*height<262144)return null;
  const layers=captureExportLayers(root).slice(0,root.rootLayerIds.indexOf(target)+1);
  if(layers.some(l=>l.clipSurfaceId||l.mask||l.isolation||l.blend?.effect?.enabled||
    l.blend?.adjustment||l.blend?.gradientMap||l.blend?.tone||
    l.blend&&(l.blend.mode!=='normal'||l.blend.space==='linear')||l.baseColor&&l.opacity!==1))return null;
  const plan=doc.rasterReplayPlan(head);
  if(plan.followsGeometry)return null;
  const occupied=new Set(plan.seededLayers);
  for(const op of plan.operations)if(op.kind==='brush.stroke'&&op.targetEntityIds[0])occupied.add(op.targetEntityIds[0]);
  const active=layers.map((layer,i)=>({layer,id:root.rootLayerIds[i]!}))
    .filter(({layer,id})=>layer.visible&&layer.opacity>0&&(layer.baseColor||occupied.has(id)));
  if(active.filter(({layer})=>!layer.baseColor).length*width*height*4<=128*1024*1024)return null;
  const output=new Uint8ClampedArray(width*height*4);
  for(const {layer,id} of active){
    signal.throwIfAborted();
    if(layer.baseColor==='white'){output.fill(255);continue;}
    const snapshot=(await drawing.captureDocumentLayerTiles(new Set([id])))?.get(id);
    signal.throwIfAborted();
    if(surface!==drawing||doc.head!==head||drawing.hasUncommittedInput)throw Error('作品が変わったため、調整を開き直してください。');
    if(!snapshot||snapshot.tileSize!==TILE)return null;
    let sliceStart=performance.now();
    for(const tile of snapshot.tiles){
      if(performance.now()-sliceStart>8){
        await new Promise<void>(resolve=>setTimeout(resolve,0));
        signal.throwIfAborted();
        if(surface!==drawing||doc.head!==head||drawing.hasUncommittedInput)throw Error('作品が変わったため、調整を開き直してください。');
        sliceStart=performance.now();
      }
      const [tx=0,ty=0]=tile.key.split(',').map(Number),x=tx*TILE,y=ty*TILE;
      const bytes=Math.min(TILE,width-x)*4,rows=Math.min(TILE,height-y);
      for(let row=0;row<rows;row++){
        const dest=((y+row)*width+x)*4,src=row*TILE*4;
        compositeLayer(output.subarray(dest,dest+bytes),tile.pixels.subarray(src,src+bytes),layer.opacity);
      }
    }
  }
  return output;
}

const gradientMapPanel=installGradientMapPanel(byId('effectsBoxBody'),{
  preview:image=>surface?.showArtworkPreview(image,true),
  storeColors:colors=>foreground.addSwatches(colors.map(color=>fromHex(color)!)),
  capture:async (edit,signal)=>{
    const artwork=controller.document,revision=artwork.head,root=artwork.root,layer=controller.selectedLayer,drawing=surface;
    if(!drawing||!documentReady)throw Error('作品を開いてください。');
    const map=edit?layer.blend?.gradientMap??null:null;
    if(edit&&!map)throw Error('グラデーションマップのレイヤーを選んでください。');
    if(edit&&root.isLayerContentLocked(layer.id)||!edit&&root.groupsForLayer(layer.id).some(group=>group.locked))
      throw Error('レイヤーまたはグループのロックを解除してください。');
    const {width,height}=root;
    const selection=c06Selection?.active();
    const mask=edit?layer.vectorMask??null:selection?selectionAsLayerMask(selection):null;
    const input=await (async()=>{
      if(!edit){
        const merged=await largeGradientInput(artwork,drawing,layer.id,signal);
        if(merged)return merged;
      }
      const live=await liveSnapshot(artwork,drawing);
      signal.throwIfAborted();
      const frozen=live??captureExport(artwork,undefined,revision);
      const at=frozen.layers.findIndex(item=>item.surfaceId===layer.surface.descriptor.surfaceId);
      const groups=frozen.layers[at]?.isolation??[];
      const layers=frozen.layers.slice(0,at+(edit?0:1))
        .filter(item=>groups.every((id,index)=>id===item.isolation?.[index]))
        .map(item=>item.isolation?{...item,isolation:item.isolation.slice(groups.length)}:item);
      const ids=new Set(layers.map(item=>item.surfaceId));
      // A single plain content layer (possibly surrounded by many empty layers)
      // already has the exact pixels in the live renderer. Avoid a second GPU.
      const content=new Set(frozen.strokes.map(item=>item.surfaceId));
      for(const seed of frozen.basePixels??[])content.add(seed.surfaceId);
      const contributing=layers.filter(item=>item.visible&&item.opacity>0&&
        (item.baseColor||item.blend?.gradientMap||item.blend?.adjustment||item.blend?.effect?.enabled||content.has(item.surfaceId)));
      const only=contributing.length===1?contributing[0]:undefined;
      const plain=only&&!only.baseColor&&!only.clipSurfaceId&&!only.mask&&only.opacity===1&&
        (!only.blend||only.blend.mode==='normal'&&!only.blend.tone&&!only.blend.effect?.enabled&&!only.blend.gradientMap&&!only.blend.adjustment);
      const single=plain?root.rootLayerIds.find(id=>root.getLayer(id).surface.descriptor.surfaceId===only.surfaceId):undefined;
      let direct:Uint8Array|undefined;
      await withClipboardAccess(async active=>{
        signal.throwIfAborted();
        if(single&&live)direct=live.basePixels?.find(b=>b.surfaceId===only?.surfaceId)?.pixels;
        else if(single&&!active.hasUncommittedInput)direct=(await active.captureDocumentLayers(new Set([single]))).get(single);
        return 'read';
      });
      signal.throwIfAborted();
      return direct??await gradientRender({...frozen,layers,
        ...(frozen.basePixels?{basePixels:frozen.basePixels.filter(item=>ids.has(item.surfaceId))}:{}),
        strokes:frozen.strokes.filter(item=>ids.has(item.surfaceId))
      },signal);
    })();
    const valid=()=>surface===drawing&&controller.document===artwork&&artwork.head===revision&&controller.selectedLayer.id===layer.id;
    if(!valid())throw Error('作品が変わったため、調整を開き直してください。');
    const scale=Math.min(1,320/Math.max(width,height)),w=Math.max(1,Math.round(width*scale)),h=Math.max(1,Math.round(height*scale));
    const sourcePixels=new Uint8ClampedArray(w*h*4),coverage=new Uint8Array(w*h);
    const pixelsAt=(x:number,y:number)=>[Math.floor(x*width/w),Math.floor(y*height/h)] as const;
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const [px,py]=pixelsAt(x,y),from=(py*width+px)*4,to=y*w+x;
      for(let channel=0;channel<4;channel++)sourcePixels[to*4+channel]=input[from+channel]!;
      coverage[to]=Math.round(255*layerMaskCoverage(mask,px,py)*(edit?layer.opacity:1));
    }
    // Capture the true 1:1 pixels before the full-size render is released.
    // A 128px crop avoids holding another 64MB image while editing a 4K work.
    const exactCrop=extractGradientMapCrop(input,width,height,
      (x,y)=>layerMaskCoverage(mask,x,y)*(edit?layer.opacity:1));
    return {
      map,source:new ImageData(sourcePixels,w,h),coverage,pixelsAt,
      exact:{
        source:new ImageData(exactCrop.rgba,exactCrop.width,exactCrop.height),
        coverage:exactCrop.coverage,x:exactCrop.x,y:exactCrop.y,
        pixelsAt:(x:number,y:number)=>[exactCrop.x+x,exactCrop.y+y] as const
      },
      apply:async gradientMap=>withClipboardAccess(async()=>{
        if(!valid())throw Error('作品が変わったため、調整を開き直してください。');
        const tx=artwork.begin(edit?'グラデーションマップを編集':'グラデーションマップを追加');
        const id=edit?layer.id:tx.addRasterLayerAbove(layer.id);
        const blend=edit?layer.blend!:{mode:'normal' as const,space:'encoded' as const,seed:0};
        const changed=tx.setLayerBlend(id,{...blend,gradientMap});
        if(edit&&!changed)return 'read';
        if(!edit){
          tx.renameLayer(id,'グラデーションマップ');
          if(mask)tx.setVectorLayerMask(id,mask);
        }
        controller.lastPersistenceHandoff=tx.commit().persistence;
        controller.selectLayer(id);
        return 'style';
      })
    };
  }
});
c04Commands.registerProvider(()=>[{
  id:'gradientMap',label:'グラデーションマップを開く',category:'色',aliases:'色調整 明るさ 階調',
  availability:()=>documentReady?null:'作品を開いてください。',
  execute:()=>{
    shellUi.openBox('effectsBox');
    gradientMapPanel.show(!!controller.selectedLayer.blend?.gradientMap);
  }
}]);

installVectorPanel(byId('documentBoxBody'),artworkActions);
installTextPanel(byId('documentBoxBody'),artworkActions);
const artworkGuideStore:Parameters<typeof installRulerPanel>[2]={
  read:()=>controller.document.root.artworkGuides,
  save:(guides,label)=>withClipboardAccess(async()=>{
    const tx=controller.document.begin(label);
    if(!tx.setArtworkGuides(guides)){tx.cancel();return 'read';}
    controller.lastPersistenceHandoff=tx.commit().persistence;
    return 'guides';
  })
};
rulerPanel=installRulerPanel(byId('documentBoxBody'),artworkActions,artworkGuideStore);
document.addEventListener('illustro:ruler-canvas',()=>{if(document.body.classList.contains('workspace-sheet'))shellUi.close();});
installArtworkPresets(byId('documentBoxBody'),artworkActions,artworkGuideStore);
symmetryPanel=installSymmetryPanel(byId('documentBoxBody'),artworkActions,settings=>{
  if(!documentReady)return;
  symmetrySettings=settings;
  surface?.setSymmetry(settings);
  try{localStorage.setItem('illustro.symmetry.'+controller.document.root.documentId,JSON.stringify(settings));}catch{}
});
symmetryPanel.restore(symmetrySettings);
async function pasteArtwork(placement:'auto'|'center'|'original'|{x:number;y:number;confirmed?:true},current=false,duplicate=false){
  let transform=false;const request=canvasToolRequest,originalMask=c06Selection?.active();
  await withClipboardAccess(async drawing=>{
    if(duplicate)await c06Clipboard.copy(controller,drawing,{merged:false,selectionOnly:true});
    if(duplicate&&originalMask!==c06Selection?.active())throw Error('選択範囲が変わったため複製を中止しました。');
    const info=c06Clipboard.summary;
    const {width,height,documentId}=controller.document.root;
    if(placement==='auto'&&info){
      const fits=info.originX>=0&&info.originY>=0&&info.originX+info.width<=width&&info.originY+info.height<=height;
      placement=info.sourceDocumentId===documentId||(fits&&info.sourceDocumentId!=='external-image')
        ?{x:info.originX,y:info.originY,confirmed:true}:'center';
    }
    const result=await c06Clipboard.paste(controller,placement==='auto'?'center':placement,current?drawing:undefined);
    floatingPaste=result.floating?{...result.floating,revision:result.revision,layer:result.layerId}:undefined;
    const mask=c06Selection?.active();
    copyTarget=duplicate&&mask?{head:result.revision,layer:result.layerId,selection:new WeakRef(mask)}:undefined;
    transform=!c06Clipboard.summary?.group&&!controller.selectedLayer.editable;
    return 'edit';
  });
  if(transform&&request===canvasToolRequest&&(!duplicate||originalMask===c06Selection?.active())){transformPanel?.invalidate();selectCanvasTool('transform',()=>transformPanel?.open(false,false));}
}
c06ClipboardUI=installClipboardPanel({
  canEdit:()=>documentReady&&!!surface&&!geometryBusy&&!historyPending&&!documentActivationPending,
  getView:()=>documentReady&&surface?{
    drawing:surface,width:controller.document.root.width,height:controller.document.root.height
  }:null,
  hasSelection:()=>!!surface?.selectedRectangle,
  copy:(merged,selection,embedFonts=false)=>withClipboardAccess(async drawing=>{
    await c06Clipboard.copy(controller,drawing,{merged,selectionOnly:selection,embedFonts});return 'read';
  }),
  copyGroup:(embedFonts=false)=>withClipboardAccess(async drawing=>{
    await c06Clipboard.copy(controller,drawing,{merged:false,selectionOnly:false,group:true,embedFonts});return 'read';
  }),
  cut:()=>withClipboardAccess(async drawing=>{
    await c06Clipboard.cut(controller,drawing);return 'edit';
  }),
  duplicate:()=>pasteArtwork('auto',false,true),
  paste:pasteArtwork,
  exportPng:async()=>c06Download(await c06Clipboard.makePng(),'illustro-copy.png'),
  importFile:async(file:File)=>{
    await c06Clipboard.importImage(file,file.name);
    byId('status').textContent='「'+file.name+'」を貼り付け用に読み込みました。';
  },
  readSystem:async()=>{
    const image=await c06Clipboard.readSystemClipboard();
    byId('status').textContent='端末から '+image.width+'×'+image.height+' の画像を読み込みました。';
  },
  writeSystem:()=>c06Clipboard.writeSystemClipboard()
},c06Clipboard);
installImageDropRouting({
  canEdit:()=>documentReady&&!!surface&&!geometryBusy&&!historyPending,
  place:async file=>{
    await c06Clipboard.importImage(file,file.name);
    await pasteArtwork('center');
  },
  reference:async file=>{
    const asset=await addAsset({kind:'reference',name:file.name,data:file});
    await c05References.add(asset.id);
  },
  asset:async file=>{
    await addAsset({kind:'texture',name:file.name,data:file});
    byId('status').textContent='素材庫に「'+file.name+'」を保存しました。';
  }
});

// Review-only performance controls: native disclosure + checkbox, no normal UI changes.
if(perfMode){
 (window as unknown as {__illustroPerformance:unknown}).__illustroPerformance={
  read:()=>({commit:import.meta.env.VITE_COMMIT_SHA,revision:controller.document.head,strokes:controller.committedStrokeCount,historyNavigation:historyNavigation?.diagnostics,historyInputs,...surface?.performanceDiagnostics,checkpointErrors}),
  saveExport:()=>({saveMs:persistence.state.saveDurationMs,snapshotMs:persistence.state.snapshotCaptureMs,
                    exportMs:lastExport?.totalMs??null,encodeMs:lastExport?.encodeMs}),
  probe:()=>surface?.handoffProbe(),
  isDrawingBusy:()=>surface?.busy??false,
  checkpoint:(fullSeed=false)=>{if(fullSeed){checkpointNeedsFullSeed=true;checkpointRevision=undefined;}return createProjectionCheckpoint();},
  capture:async()=>{if(!surface)throw new Error('No document');const before=surface.performanceDiagnostics,delta=await surface.captureProjectionDelta(controller.document.head),after=surface.performanceDiagnostics;return {replace:delta.replace,tiles:delta.tiles.length,bytes:delta.tiles.reduce((n,t)=>n+t.pixels.byteLength,0),before,after};},
  exportCorners:async()=>{
    const doc=controller.document,originalBlocks=doc.canonicalRasterBytes,bitmap=await createImageBitmap((await exportImage(captureExport(doc),'png')).blob);
    const one=document.createElement('canvas');one.width=one.height=1;const ctx=one.getContext('2d')!;
    const read=(x:number,y:number)=>{ctx.clearRect(0,0,1,1);ctx.drawImage(bitmap,x,y,1,1,0,0,1,1);return [...ctx.getImageData(0,0,1,1).data];};
    try{return {width:bitmap.width,height:bitmap.height,first:read(0,0),last:read(bitmap.width-1,bitmap.height-1),blocksBefore:originalBlocks,blocksAfter:doc.canonicalRasterBytes};}
    finally{bitmap.close();}
  },
  view:(zoom:number,angle:number)=>{surface?.setViewZoom(zoom,false);surface?.setViewRotation(angle,false);},
 };
 const panel=document.createElement('details');panel.id='canvasPerformance';panel.style.cssText='position:fixed;left:80px;bottom:calc(var(--bottom, 56px) + env(safe-area-inset-bottom) + 16px);z-index:80;max-width:min(420px,calc(100vw - 100px));max-height:45vh;overflow:auto;background:#fffaf0;color:#302c26;border:1px solid #decba4;border-radius:12px;padding:8px 12px;font-size:12px';
 panel.innerHTML='<summary>キャンバスの軽さを確認</summary><p>実機確認用の検証版です。性能合格は未判定です。</p><label style="display:block;padding:8px 0"><input id="performanceEnabled" type="checkbox"> 動作の測定を表示する</label><p>数値はGPUへの表示要求を測った目安です。画面そのものの更新や指から光までの時間は未測定です。</p><output id="performanceReadout" style="white-space:pre-wrap"></output><details id="performanceRawDetails"><summary>詳しい動作記録</summary><pre id="performanceRaw"></pre></details><p><a href="../../m09/" target="_blank" rel="noopener">改善前のM09を開く</a> · <a href="../evidence/qa-status.json" target="_blank" rel="noopener">検査結果と未確認事項</a></p>';
 document.body.append(panel);const enabled=byId<HTMLInputElement>('performanceEnabled');
 enabled.onchange=()=>{surface?.setPerformanceEnabled(enabled.checked);byId('performanceReadout').textContent='';};
 window.setInterval(()=>{if(!enabled.checked)return;surface?.setPerformanceEnabled(true);const data=surface?.performanceDiagnostics,metrics=data as Record<string,unknown>|undefined;
  // Enable only on transition; the history window must survive refreshes.
  const value=(n:unknown)=>typeof n==='number'&&Number.isFinite(n)?n.toFixed(1):'未測定';
  byId('performanceReadout').textContent='次の入力まで：'+value(data?.handoff.traces.at(-1)?.readyMs)+' ms\n正式確定まで：'+value(data?.handoff.traces.at(-1)?.logicalMs)+' ms\n処理待ち：'+((data?.handoff.pendingLogical??0)+(data?.handoff.pendingGpu??0))+' 筆\n入力の制限：'+(data?.handoff.rejected??0)+' 回\n表示要求：'+value(metrics?.submissionFps)+' 回/秒\n反映までの目安：'+value(metrics?.inputToPreviewSubmitP95Ms)+' ms\n遅い側の表示間隔：'+value(metrics?.frameIntervalP95Ms)+' ms\n位置・倍率・角度の変換要求：'+value(metrics?.viewTransformP95Ms)+' ms（画面表示時刻ではありません）\nGPU完了待ちの目安：'+value(metrics?.queueCompletionProxyMs)+' ms\n画像の読み出し：'+value(data?.checkpoint.lastMs)+' ms\nUndo / Redoの処理待ち：'+((historyNavigation?.diagnostics.queued??0)+(historyNavigation?.diagnostics.active??0))+' 件\n履歴キャッシュ上限：'+value(Number(metrics?.historyGpuBudgetBytes??0)/1048576)+' MiB\nGPUの処理時間：未測定';
  const preview=metrics?.instantPreview as Record<string,unknown>|undefined,selection=metrics?.previewSelection as Record<string,unknown>|undefined;
  byId('performanceReadout').textContent+='\n描画方式：'+(selection?.route==='gpu'?'GPUで直接表示':selection?.route==='cpu'?'仮線を併用':'測定前')+'\n選んだ理由：'+String(selection?.reason??'未測定')+'\n仮線の計算：'+value(preview?.rasterPixels)+' 画素'+'\n仮線の密度：'+value(preview?.samplesPerDocumentPixel)+' / 作品の1画素'+'\nCPUの最長処理：'+value(preview?.maxSliceMs)+' ms'+'\n方式変更：'+value(selection?.switches)+' 回';
  const receipt=historyInputs.findLast(x=>x.phase==='accepted'&&x.direction==='undo');
  if(receipt){const up=historyInputs.findLast(x=>x.phase==='up'&&x.button===receipt.button&&x.at<=receipt.at),visibility=data?.handoff.historyVisibility.findLast(x=>x.direction==='undo'&&x.at<=receipt.at);byId('performanceReadout').textContent+='\n取り消しの受付まで：'+value(receipt.at-receipt.eventAt)+' ms';if(up&&visibility)byId('performanceReadout').textContent+='\n線の表示を消す指示まで：'+value(visibility.invalidatedAt-up.at)+' ms';}
  if(byId<HTMLDetailsElement>('performanceRawDetails').open)byId('performanceRaw').textContent=JSON.stringify({backend:surface?.backend,...data,historyInputs,historyNavigation:historyNavigation?.diagnostics,checkpointErrors},null,2);
 },500);
}

import {installActionBar} from './ui/actionBar';
import {showTrail,trailPoints} from './color/trail';
import type {RGB,ColorSource} from './color/model';

function offerPalette(colors:RGB[],source:ColorSource|null){
 showTrail(foreground,colors,source,values=>startGradient(values));
}
document.addEventListener('studio:palette',event=>{
 const {colors,source}=(event as CustomEvent).detail;
 offerPalette(colors,source);
});
function startGradient(colors?:string[]){
 selectCanvasTool('shapes',()=>byId('documentBoxBody').querySelector('[data-tool-panel=shapes]')?.dispatchEvent(new CustomEvent('studio:gradient',{detail:colors})));
}
function pickColorTrail(){
 const drawing=surface,doc=controller.document;
 if(!drawing||drawing.inputActive)return;
 leaveCanvasTool();
 drawing.panTool=false;drawing.setEyedropper(false);drawing.setSelectionMode(false);
 drawing.configureSample(eyedropperSettings.options());
 const composite=eyedropperSettings.options().source==='composite';
 activeCanvasTool='trail';reflectRailTool();
 if(document.body.classList.contains('workspace-sheet'))shellUi.close();
 const head=doc.head,request=++canvasToolRequest;
 const finish=()=>{if(request===canvasToolRequest&&activeCanvasTool==='trail'&&surface===drawing){leaveCanvasTool();reflectRailTool();}};
 drawing.setCanvasEditGesture({path:true,width:2,color:'#7384ff',cancel:finish,complete:points=>{
   void (async()=>{
     const sampled=await Promise.all(trailPoints(points,drawing.viewState?.zoom??1).map(point=>drawing.readSampleArea(point)));
     if(request!==canvasToolRequest||surface!==drawing||controller.document!==doc||head!==doc.head||activeCanvasTool!=='trail')return;
     const colors=sampled.flatMap(c=>{
       if(!c)return [];
       const scale=composite&&c[3]?c[3]:255;
       return [rgb(Math.min(1,c[0]!/scale),Math.min(1,c[1]!/scale),Math.min(1,c[2]!/scale))];
     });
     if(!colors.length)throw Error('採色できる場所をなぞってください。');
     foreground.choose(colors.at(-1)!);
     if(colors.length>1)offerPalette(colors,null);
     byId('status').textContent=colors.length+'色を拾いました。';
   })().catch(studioFailure).finally(finish);
 }});
 byId('status').textContent='絵をなぞって配色を拾います。タップすると1色を取ります。';
}
function beginDirectTool(id:string,start:()=>void){
 selectCanvasTool(id,()=>{
   start();
   if(document.body.classList.contains('workspace-sheet'))shellUi.close();
 });
}
function restoreTool(id:string){
 if(wetPresets.some(w=>w.id===id))chooseLibraryBrush(id);else studioCommand(id);
}
function studioCommand(id:string){
 if(!documentReady||!surface)return;
 if((activeCanvasTool==='move'||activeCanvasTool==='transform')&&transformPanel?.dirty()&&id!=='detail'){
   openCanvasTool(activeCanvasTool);byId('status').textContent='変形を適用または破棄してください。';return;
 }
 switch(id){
   case 'paint':case 'erase':
    if(id==='paint'&&penWet)chooseLibraryBrush(penWet);else selectPreset(id==='paint'?lastBrushPresetId:lastEraserPresetId);
    if(document.body.classList.contains('workspace-sheet')&&!byId('documentBoxBody').dataset.activeToolPanel&&byId('rightDock').dataset.panel!=='documentBox')shellUi.close();
    break;
   case 'adjust':case 'filters':case 'colorAdjustment':case 'gradientMap':
     leaveCanvasTool();activeCanvasTool='adjust';reflectRailTool();shellUi.openBox('effectsBox');
     if(id==='filters')rasterEffectPanel.open();
     else if(id!=='adjust')void c04Commands.invokeAsync(id).then(r=>{if(!r.ok)studioFailure(r.reason);});
     break;
   case 'assets':case 'automation':case 'reference':shellUi.openBox(id+'Box');break;

   case 'detail':if(currentWet())shellUi.openBox('brushBox');else if(activeCanvasTool==='adjust')shellUi.openBox('effectsBox');
    else if(activeCanvasTool)openCanvasTool(activeCanvasTool);else {shellUi.openBox('brushBox');brushDetailPane.show(true);}break;
   case 'pick':pickLayerOnCanvas();if(document.body.classList.contains('workspace-sheet'))shellUi.close();break;
   case 'stroke':showStrokePage();break;
   case 'export':showStudioExport();break;
   case 'eyedropper':activateEyedropper();break;
   case 'auto':case 'single':case 'cross':case 'loop':case 'lasso':
     fillPanel?.reinterpret(id);studioRefresh?.();break;
   case 'commitFill':void fillPanel?.apply();break;
   case 'cancelFill':fillPanel?.cancel();break;
   case 'mask':case 'moveFill':case 'shade':case 'light':case 'pour':
     void usePaintedArea(id).catch(studioFailure);break;
   case 'smartFill':beginDirectTool(id,()=>fillPanel?.open());break;
   case 'selectionOptions':case 'selectionDetails':
     selectCanvasTool('selection',()=>{c06Selection?.open();if(id==='selectionDetails')document.querySelector<HTMLButtonElement>('[data-tool-panel=selection] .tool-tune')?.click();});break;
   case 'selection':beginDirectTool(id,()=>c06Selection?.open());break;
   case 'straight':{
     rulerPanel?.toggleStraight();
     break;
   }
   case 'shapes':case 'rulers':selectCanvasTool(id,()=>{
     if(id==='shapes')byId('documentBoxBody').querySelector('[data-tool-panel=shapes]')?.dispatchEvent(new Event('studio:shape'));
   });break;
   case 'gradient':startGradient();break;
   case 'trail':pickColorTrail();break;
   case 'repair':openCanvasTool('smartFill');fillPanel?.repair();break;
   case 'workTime':
     byId('documentInfoOpen').click();
     if(documentInfoDialog.open)workTime.open();
     break;
   case 'protection':byId('fileActions').showPopover();break;
   case 'proof':{
     const artwork=controller.document;
     void showExchange(artwork,true);
     break;
   }
   case 'works':case 'batch':
     if(homeUi&&!surface.inputActive){
       byId('home').click();
       byId('ihNavWorks').click();
       if(id==='batch')homeUi.notify('作品にチェックを入れ、「一括出力」を選んでください。');
     }
     break;
   case 'text':case 'vector':selectCanvasTool(id);break;
   case 'links':case 'presets':{
     shellUi.openBox('documentBox');
     const panel=byId('documentBoxBody').querySelector<HTMLDetailsElement>('[data-studio-panel='+id+']');
     if(panel){panel.open=true;requestAnimationFrame(()=>panel.scrollIntoView({block:'nearest'}));}
     break;
   }
   case 'document':shellUi.openBox('documentBox');break;
   case 'clipboard':{
     if(activeCanvasTool!=='selection'){if(!openCanvasTool('selection'))break;c06Selection?.open();}
     else shellUi.openBox('documentBox');
     byId('documentBoxBody').dataset.activeToolPanel='selection';
     const panel=byId<HTMLDetailsElement>('clipboardOptions');
     if(panel){panel.open=true;requestAnimationFrame(()=>panel.scrollIntoView({block:'start'}));}
     break;
   }
   case 'history':shellUi.openBox('historyBox');break;
   case 'all':case 'invert':{
     const {width,height}=controller.document.root;
     c06Selection?.replaceActive(id==='all'?fullSelection(width,height):invertSelection(c06Selection.active()??fullSelection(width,height)));
     break;
   }
   case 'duplicateSelection':byId('c06Duplicate').click();break;
   case 'pasteSelection':byId('c06Paste').click();break;
   case 'copySelection':byId('c06CopySelection').click();break;
   case 'cutSelection':byId('c06CutSelection').click();break;
   case 'clear':{
     if(transformPanel?.dirty()){openCanvasTool(activeCanvasTool);byId('status').textContent='変更を適用または破棄してください。';break;}
     canvasToolRequest++;
     floatingPaste=undefined;
     if(activeCanvasTool==='transform'||activeCanvasTool==='move'){
       leaveCanvasTool();
       studioCommand(lastDrawingTool==='eraser'?'erase':'paint');
       reflectRailTool();
     }
     c06Selection?.clear();if(activeCanvasTool==='selection')studioCommand(lastDrawingTool==='eraser'?'erase':'paint');break;
   }
   case 'undoSelection':c06Selection?.undoSelection();break;
   case 'redoSelection':c06Selection?.redoSelection();break;
   case 'smudge':byId(id).click();break;
   case 'transform':case 'move':selectCanvasTool(id,()=>transformPanel?.open(Boolean(c06Selection?.active()),id==='move'));break;
 }
}
document.addEventListener('studio-setting',event=>{
 const key=(event as CustomEvent<string>).detail;
 if(key==='correctionSettings'){shellUi.openBox('brushBox');brushDetailPane.show(true);}
 else if(key==='lineEditor'){studioCommand('vector');return;}
 else if(key==='liquifySettings'){selectCanvasTool('transform',()=>transformPanel?.open(Boolean(c06Selection?.active()),false,true));return;}
 else shellUi.openBox('workspaceBox');
 requestAnimationFrame(()=>{
   const target=document.querySelector<HTMLElement>(key==='correctionSettings'?'#brushStabilization':key==='keySettings'?'#shortcutCommand':key==='input'?'#studioInput > summary':'.c04-gesture-settings select');
   for(let node=target?.parentElement;node;node=node.parentElement)if(node instanceof HTMLDetailsElement)node.open=true;
   target?.scrollIntoView({block:'center'});target?.focus({preventScroll:true});
 });
});
document.addEventListener('illustro:resume-edit',e=>{
 const owner=(e as CustomEvent<HTMLDetailsElement>).detail;
 const tool=owner.dataset.toolPanel;
 if(tool)openCanvasTool(tool);else shellUi.openBox('effectsBox');
 owner.open=true;
});
if(!qaMode)studioRefresh=installActionBar(shellUi,{
 run:studioCommand,
 read:()=>({ready:documentReady&&!!surface,name:documentReady?controller.document.root.name:'作品',
   parent:documentReady?controller.document.root.groupsForLayer(controller.selectedLayer.id).map(group=>group.name).join(' / '):'',
   target:documentReady?(controller.selectedLayer.implicitRaster?'一筆目で層を作成':controller.selectedLayer.name):'レイヤー',tool:activeCanvasTool==='smudge'?(currentWet()?roleOf(currentWet()):'repairInk'):activeCanvasTool||(selectedTool==='eraser'?'erase':'paint'),
   selected:!!c06Selection?.active(),redoArea:c06Selection?.canRedo?.()??false,straight:rulerPanel?.straightActive()??false,areaReady:activeCanvasTool==='smartFill'&&!!fillPanel?.canUseArea()||validArea(),fill:fillPanel?.intent()??null,pending:!!fillPanel?.context().pending,brush:wetPresets.find(w=>w.id===currentWet())?.name??surface?.brushName??'ブラシ',stroke:!!surface?.correctionStroke})
});

import {lineGuide,restyleStroke} from './interaction/lastResult';
const strokePage=document.createElement('section');
strokePage.id='strokePage';strokePage.dataset.toolPanel='stroke';
strokePage.innerHTML='<h3>この一筆</h3><output role="status"></output><button type="button" data-edit="color" class="stroke-color-swatch" aria-label="この線の色" aria-expanded="false"></button><div class="stroke-color-controls" hidden><div class="stroke-sv-plane" role="group" aria-label="色を選ぶ"><span></span></div><label>色相<input type="range" min="0" max="359" data-stroke-hue aria-label="色相"></label><label>線の色<input type="text" data-stroke-hex maxlength="7" aria-label="一筆の色（16進数）"></label><label>赤<input type="range" min="0" max="255" data-color-channel="r"></label><label>緑<input type="range" min="0" max="255" data-color-channel="g"></label><label>青<input type="range" min="0" max="255" data-color-channel="b"></label><button type="button" data-edit="use-foreground">現在の描画色を使う</button></div><label>不透明度<input type="range" min="0" max="100" step="1" data-unit="%" data-stroke-density aria-label="この一筆の濃さ"><span data-density-value></span></label><div class="stroke-edit-actions"><button type="button" data-edit="close">閉じる</button><button type="button" data-edit="style" hidden>この線に反映</button></div>';
const strokeSize=document.createElement('input');strokeSize.id="strokeWidth";strokeSize.type='number';strokeSize.step='any';strokeSize.inputMode='decimal';
const strokeSizeLabel=document.createElement('label');strokeSizeLabel.append('太さ',strokeSize,'px');
strokePage.querySelector('.stroke-color-controls')!.after(strokeSizeLabel);
strokeSize.oninput=()=>{if(strokeSize.validity.valid&&Number.isFinite(strokeSize.valueAsNumber))queueStrokeDraft();};
const channelsDetail=document.createElement('details');
channelsDetail.innerHTML='<summary>RGB・HEX</summary>';
strokePage.querySelector('.stroke-color-controls')!.append(channelsDetail);
for(const input of strokePage.querySelectorAll('[data-stroke-hex],[data-color-channel]'))channelsDetail.append(input.closest('label')!);
const strokeDensity=strokePage.querySelector<HTMLInputElement>('[data-stroke-density]')!,strokeMessage=strokePage.querySelector('output')!;
const strokeHex=strokePage.querySelector<HTMLInputElement>('[data-stroke-hex]')!,strokeChannels=[...strokePage.querySelectorAll<HTMLInputElement>('[data-color-channel]')];
let strokeColor:RGB=rgb(0,0,0),strokeHue=0;
const strokePlane=strokePage.querySelector<HTMLElement>('.stroke-sv-plane')!,strokeHueInput=strokePage.querySelector<HTMLInputElement>('[data-stroke-hue]')!;
function syncStrokePicker(){const hsv=rgbToHsv(strokeColor);if(hsv.s>0&&hsv.v>0)strokeHue=hsv.h;strokeHueInput.value=String(Math.round(strokeHue));strokePlane.style.setProperty('--stroke-hue',hex(hsvToRgb(strokeHue,1,1)));const marker=strokePlane.querySelector('span')!;marker.style.left=hsv.s*100+'%';marker.style.top=(1-hsv.v)*100+'%';}
function pickStrokePoint(e:PointerEvent){if(strokeBusy||!displayedStroke)return;const bounds=strokePlane.getBoundingClientRect(),s=Math.max(0,Math.min(1,(e.clientX-bounds.left)/bounds.width)),v=1-Math.max(0,Math.min(1,(e.clientY-bounds.top)/bounds.height));setStrokeColor(hsvToRgb(strokeHue,s,v));}
strokePlane.addEventListener('pointerdown',e=>{strokePlane.setPointerCapture(e.pointerId);pickStrokePoint(e);});
strokePlane.addEventListener('pointermove',e=>{if(strokePlane.hasPointerCapture(e.pointerId))pickStrokePoint(e);});
strokeHueInput.addEventListener('input',()=>{strokeHue=Number(strokeHueInput.value);const hsv=rgbToHsv(strokeColor);setStrokeColor(hsvToRgb(strokeHue,hsv.s,hsv.v));});
function setStrokeColor(value:RGB){strokeColor=value;strokeHex.value=hex(value);strokeChannels.forEach((input,i)=>input.value=String(Math.round([value.r,value.g,value.b][i]!*255)));strokePage.querySelector<HTMLElement>('.stroke-color-swatch')!.style.backgroundColor=hex(value);syncStrokePicker();queueStrokeDraft();}
function updateStrokeDensity(){strokePage.querySelector('[data-density-value]')!.textContent=strokeDensity.value+'%';queueStrokeDraft();}
strokeChannels.forEach(input=>input.addEventListener('input',()=>setStrokeColor(rgb(...strokeChannels.map(field=>Number(field.value)/255) as [number,number,number]))));
strokeHex.addEventListener('change',()=>{const color=fromHex(strokeHex.value);if(color)setStrokeColor(color);else{strokeHex.value=hex(strokeColor);strokeMessage.textContent='色は #RRGGBB の形式で入力してください。';}});
strokeDensity.addEventListener('input',updateStrokeDensity);
const strokeMore=document.createElement('details'),strokeFooter=strokePage.querySelector('.stroke-edit-actions')!;
strokeMore.innerHTML='<summary>その他</summary><button type="button" data-edit="reset">元の線に戻す</button>';
strokeFooter.before(strokeMore);
const strokeSwatch=strokePage.querySelector<HTMLButtonElement>('.stroke-color-swatch')!;
const strokeControls=strokePage.querySelector<HTMLElement>('.stroke-color-controls')!;
strokeMore.before(strokeSwatch,strokeControls);
const strokeExample=document.createElement('canvas');strokeExample.width=320;strokeExample.height=56;
strokeExample.style.cssText='width:100%;height:48px;background:#f1f4f8';strokeSizeLabel.before(strokeExample);
const resets=[strokeSize,strokeDensity].map(input=>{
 const reset=document.createElement('button');reset.type='button';reset.textContent='開始時';
 reset.onclick=()=>{input.value=input.dataset.start!;input.dispatchEvent(new Event('input',{bubbles:true}));};
 input.parentElement!.append(reset);return reset;
});
let initialLineColor='',strokeChanged=false;
const restoreStrokeColor=document.createElement('button');
restoreStrokeColor.type='button';restoreStrokeColor.textContent='色を開始時に戻す';
restoreStrokeColor.onclick=()=>{const value=fromHex(initialLineColor);if(value)setStrokeColor(value);};
strokeControls.append(restoreStrokeColor);
function reflectLine(){
 const changes=[strokeSize,strokeDensity].map((input,i)=>{
   const changed=input.value!==input.dataset.start;
   resets[i]!.hidden=!changed;return changed;
 });
 restoreStrokeColor.hidden=initialLineColor===hex(strokeColor);
 strokeChanged=!!displayedStroke&&(changes.some(Boolean)||initialLineColor!==hex(strokeColor));
 strokeMore.querySelector<HTMLElement>('[data-edit=reset]')!.hidden=!strokeChanged;
 strokeFooter.querySelector<HTMLElement>('[data-edit=close]')!.textContent=strokeChanged?'破棄':'閉じる';
 strokeFooter.querySelector<HTMLElement>('[data-edit=style]')!.hidden=!strokeChanged;
 const ctx=strokeExample.getContext('2d')!;
 ctx.clearRect(0,0,320,56);ctx.strokeStyle=hex(strokeColor);ctx.globalAlpha=+strokeDensity.value/100;
 ctx.lineWidth=Math.min(28,Math.max(1,+strokeSize.value));ctx.lineCap='round';
 ctx.beginPath();ctx.moveTo(22,38);ctx.bezierCurveTo(123,-28,155,86,298,19);ctx.stroke();
}
for(const [action,name,glyph] of [['separate','別レイヤーに分離','layers'],['guide','線から定規を作成','guide'],['brush','この筆を取り出す','brush']] as const){
 const b=document.createElement('button');b.type='button';b.dataset.edit=action;b.innerHTML=icon(glyph)+name;strokeMore.append(b);
}
byId('documentBoxBody').append(strokePage);
let strokeBusy=false,displayedStroke:ReturnType<typeof readCurrentStroke>;
function readCurrentStroke(){return surface?.correctionStroke;}
let strokeDraftTimer=0,strokeDraftEpoch=0,strokeDraftAbort:AbortController|null=null,strokeDraftDrawing:BrushSurface|null=null,strokeDraftRunning=false,strokeDraftQueued=false;
function strokePageActive(){return byId('documentBoxBody').dataset.activeToolPanel==='stroke'&&byId('rightDock').classList.contains('open')&&strokePage.checkVisibility();}
function clearStrokeDraft(){strokeDraftEpoch++;clearTimeout(strokeDraftTimer);strokeDraftAbort?.abort();strokeDraftQueued=false;strokeDraftDrawing?.showStrokeStylePreview(null);strokeDraftDrawing=null;}
function queueStrokeDraft(){if(!strokePageActive()||strokeBusy)return;reflectLine();if(!strokeChanged){clearStrokeDraft();return;}strokeDraftEpoch++;strokeDraftAbort?.abort();clearTimeout(strokeDraftTimer);strokeDraftTimer=window.setTimeout(()=>{if(strokeDraftRunning){strokeDraftQueued=true;return;}void renderStrokeDraft();},140);}
async function renderStrokeDraft(){
 const drawing=surface,source=readCurrentStroke(),doc=controller.document,epoch=strokeDraftEpoch;
 if(!drawing||!source||source!==displayedStroke||!strokePageActive()||drawing.busy||strokeBusy||!doc.root.hasLayer(source.layer))return;
 const {record,layer,revision}=source,head=doc.head,prior=doc.revision(revision).parentIds[0],target=doc.root.getLayer(layer);
 if(!prior||record.version!==3||record.preset.blend!=='normal'||record.context.paintBehind||record.context.alphaLocked||target.locked||target.alphaLocked||target.editable||target.deformation||target.imageLink||target.lineRegions)return;
 const opacity=Number(strokeDensity.value)/100,color=strokeColor;
 if(strokeSize.valueAsNumber===record.foundation.size&&record.foundation.color.every((v,i)=>Math.abs(v-[color.r,color.g,color.b][i]!)<1/510)&&opacity===record.foundation.opacity){clearStrokeDraft();return;}
 const previous=doc.revision(prior).root;if(!previous.hasLayer(layer))return;
 const abort=new AbortController();strokeDraftAbort=abort;strokeDraftRunning=true;
 const valid=()=>!abort.signal.aborted&&epoch===strokeDraftEpoch&&strokePageActive()&&!strokeBusy&&surface===drawing&&controller.document===doc&&doc.head===head&&readCurrentStroke()===source&&!drawing.busy;
 try{
   const base=await originalTransformPixels(doc,previous.getLayer(layer),prior);if(!valid())return;
   const {width,height}=previous,edited=restyleStroke(record,color,opacity,strokeSize.valueAsNumber),selection=source.selection?selectionAsLayerMask(source.selection):null;
   const pixels=await replayBrushPasses([{selection,records:[edited]}],width,height,base);if(!valid())return;
   const ratio=Math.min(1,768/Math.max(width,height)),w=Math.max(1,Math.round(width*ratio)),h=Math.max(1,Math.round(height*ratio));
   const result=await renderFrozenArtworkTiledPreview(captureExport(doc),w,h,{replacement:{surfaceId:target.surface.descriptor.surfaceId,pixels:new Uint8ClampedArray(pixels)},signal:abort.signal});
   if(!valid())return;
   if(result){drawing.showStrokeStylePreview(new ImageData(new Uint8ClampedArray(result),w,h));strokeDraftDrawing=drawing;strokeMessage.textContent='仮表示中・確定すると保存されます';}
 }catch(error){if(valid())strokeMessage.textContent='仮表示できませんでした。確定で反映できます。';}
 finally{strokeDraftRunning=false;if(strokeDraftQueued){strokeDraftQueued=false;queueStrokeDraft();}}
}
function syncStrokePage(){
 if(!strokePageActive()){clearStrokeDraft();return;}if(strokeBusy)return;
 const line=readCurrentStroke();
 if(displayedStroke!==line||!line){
   clearStrokeDraft();displayedStroke=line;strokeMessage.textContent=line?controller.document.root.getLayer(line.layer).name:'編集できる一筆がありません';
   const preset=line?.record.version===3?line.record.foundation:line?.record.preset;
   if(line?.record.version===3){
     const brush=line.record.foundation;strokeSize.value=String(brush.size);
     strokeSize.min=String(brush.limits.size[0]);strokeSize.max=String(brush.limits.size[1]);
   }
   strokeSizeLabel.hidden=line?.record.version!==3;
   strokeDensity.value=String(Math.round((preset?.opacity??1)*100));
   strokeSize.dataset.start=strokeSize.value;strokeDensity.dataset.start=strokeDensity.value;
   const color=preset?.color;initialLineColor=color?hex(rgb(color[0]!,color[1]!,color[2]!)):'#000000';setStrokeColor(color?rgb(color[0]!,color[1]!,color[2]!):rgb(0,0,0));
   strokeDensity.dispatchEvent(new Event('input',{bubbles:true}));
 }
 for(const b of strokePage.querySelectorAll('button,input'))(b as HTMLButtonElement).disabled=!line;
}
function showStrokePage(){
 if(!surface?.correctionStroke)return;
 shellUi.openBox('documentBox');byId('documentBoxBody').dataset.activeToolPanel='stroke';
 syncStrokePage();byId('boxStack').scrollTop=0;
}
async function applyStrokeEdit(action:string){
 if(strokeBusy||!displayedStroke||displayedStroke!==readCurrentStroke()){syncStrokePage();return;}
 clearStrokeDraft();strokeBusy=true;for(const b of strokePage.querySelectorAll('button,input'))(b as HTMLButtonElement).disabled=true;strokeMessage.textContent='反映中…';
 try{
   await editStudioStroke(action,Number(strokeDensity.value),strokeColor);strokeMessage.textContent=action==='separate'?'分離しました':'反映しました';
 }catch(error){strokeMessage.textContent=error instanceof Error?error.message:String(error);}
 finally{strokeBusy=false;syncStrokePage();}
}
strokePage.onclick=e=>{const action=(e.target as Element).closest('button')?.dataset.edit;
 if(action==='color'){strokeControls.hidden=!strokeControls.hidden;strokeSwatch.ariaExpanded=String(!strokeControls.hidden);return;}
 if(action==='close'){clearStrokeDraft();displayedStroke=undefined;strokeControls.hidden=true;strokeSwatch.ariaExpanded='false';shellUi.close();return;}
 if(action==='use-foreground'){setStrokeColor(foreground.current);return;}
 if(action==='reset'){displayedStroke=undefined;syncStrokePage();return;}
 if(action)void applyStrokeEdit(action);
};
let strokePageFrame=0;
new MutationObserver(()=>{
  if(!strokePageFrame)strokePageFrame=requestAnimationFrame(()=>{strokePageFrame=0;syncStrokePage();});
}).observe(byId('canvas'),{attributes:true,attributeFilter:['data-revision-id']});
new MutationObserver(()=>{if(!strokePageActive())clearStrokeDraft();}).observe(byId('rightDock'),{attributes:true,attributeFilter:['class','data-panel']});
new MutationObserver(()=>{if(!strokePageActive())clearStrokeDraft();}).observe(byId('documentBoxBody'),{attributes:true,attributeFilter:['data-active-tool-panel']});
byId('canvas').closest('.surface')?.addEventListener('pointerdown',clearStrokeDraft,{capture:true});
async function editStudioStroke(choice:string,density:number,chosenColor:RGB){
 const size=strokeSize.valueAsNumber;
 if(choice==='style'&&(!strokeSize.validity.valid||!Number.isFinite(size)))throw Error('太さを設定範囲内で入力してください。');
 const drawing=surface,source=drawing?.correctionStroke,doc=controller.document;
 if(!drawing||!source)throw Error('描いた直後の線で操作してください。');
 const {record,layer,revision}=source;
 const openedAt=doc.head;
 const current=()=>surface===drawing&&controller.document===doc&&drawing.correctionStroke===source&&doc.head===openedAt;
 if(!current())throw Error('対象の線が変わりました。');
 if(choice==='brush'){
   if(record.version!==3)throw Error('この形式の筆は取り出せません。');
   const pen=brushPresets.duplicate(structuredClone(record.foundation),record.foundation.name+'（一筆から）');
   refreshBrushCatalog(pen.id);shellUi.openBox('brushBox');return;
 }
 const opacity=choice==='style'?density:null;
 if(drawing.hasPendingStrokes){
   byId('status').textContent='線の反映を待っています…';
   await drawing.settleStrokes();
 }
 await withClipboardAccess(async()=>{
   if(!current())throw Error('直前の一筆が変わりました。');
   if(choice==='guide'){
     const tx=doc.begin('線から直線定規を作成');
     tx.setArtworkGuides([...doc.root.artworkGuides.map(g=>({...g,enabled:false})),lineGuide(record)]);
     controller.lastPersistenceHandoff=tx.commit().persistence;return 'guides';
   }
   const separate=choice==='separate',prior=doc.revision(revision).parentIds[0],target=doc.root.getLayer(layer);
   if(!prior||target.locked||target.alphaLocked||target.editable||target.deformation||target.imageLink||target.lineRegions||
      record.preset.blend!=='normal'||record.version!==3||record.context.paintBehind||record.context.alphaLocked)
      throw Error('この線は元の画素を保ったまま編集できません。筆を取り出して描き直せます。');
   if(separate&&(target.vectorMask||target.blend||target.opacity!==1||target.clipSourceId))
     throw Error('マスクや合成・不透明度の影響を受ける線はそのまま分離できません。');
   const previous=doc.revision(prior).root;
   if(!previous.hasLayer(layer))throw Error('一筆前のレイヤーが見つかりません。');
   const {width,height}=previous;
   const color=choice==='style'?chosenColor:null;
   if(choice==='style'&&size===record.foundation.size&&color&&record.foundation.color.every((v,i)=>Math.abs(v-[color.r,color.g,color.b][i]!)<1/510)&&Number(opacity)/100===record.foundation.opacity)return 'read';
   const edited=separate?record:restyleStroke(record,color,opacity===null?null:+opacity/100,size);
   const base=await originalTransformPixels(doc,previous.getLayer(layer),prior);
   const selection=source.selection?selectionAsLayerMask(source.selection):null;
   const pixels=await replayBrushPasses([{selection,records:[edited]}],width,height,separate?new Uint8Array(width*height*4):base);
   if(!current())throw Error('対象が変わったため編集を中止しました。');
   const tx=separate?doc.begin('一筆を別レイヤーへ'):doc.begin('一筆を再編集');
   tx.replaceLayerRaster(layer,separate?base:pixels);
   const selected=separate?tx.addRasterSnapshotAbove(layer,pixels,'取り出した一筆'):layer;
   controller.lastPersistenceHandoff=tx.commit().persistence;
   if(!separate)drawing.rememberStroke({...source,record:edited});
   else controller.selectLayer(selected);return 'edit';
 });
 if(choice==='guide'){rulerPanel?.refresh();studioCommand('rulers');}
}
function studioFailure(error:unknown){byId('status').textContent=error instanceof Error?error.message:String(error);}


function validArea(){return areaContext?.()??false;}
async function usePaintedArea(id:string){
 if(!fillPanel||!c06Selection)return;
 if(activeCanvasTool==='smartFill'&&fillPanel.canUseArea()){
   const prior=c06Selection.active(),doc=controller.document,head=doc.head,layer=controller.selectedLayerId;
   let mode:CombineMode='replace';
   if(prior){
     const value=await appChoose('今の選択範囲と組み合わせる',[
       {value:'replace',label:'置換'},{value:'add',label:'追加'},{value:'subtract',label:'削る'},
       {value:'intersect',label:'共通'},{value:'xor',label:'重なり除外'}]);
     if(!value||prior!==c06Selection.active()||!fillPanel.canUseArea())return;
     mode=value as CombineMode;
   }
   fillPanel.takeArea(mode);
   const mask=c06Selection.active();
   areaContext=()=>doc===controller.document&&doc.head===head&&controller.selectedLayerId===layer&&!!mask&&mask===c06Selection?.active();
 }else if(!validArea())return;
 if(id==='moveFill')studioCommand('move');
 else if(id==='pour')studioCommand('gradient');
 else if(id==='mask'){studioCommand('paint');byId('status').textContent='塗った面を選択しました。';}
 else{
   const light=id==='light',label=light?'光':'影',doc=controller.document,head=doc.head,layer=controller.selectedLayerId;
   await withClipboardAccess(async()=>{
     if(doc!==controller.document||head!==doc.head||controller.selectedLayerId!==layer)throw Error('レイヤーが変わりました。');
     const tx=doc.begin(label+'を塗った面に追加');
     const added=tx.addRasterLayerAbove(layer);tx.renameLayer(added,label);
     tx.setLayerBlend(added,{mode:light?'screen':'multiply',space:'encoded',seed:1});
     controller.lastPersistenceHandoff=tx.commit().persistence;controller.selectLayer(added);return 'edit';
   });
   studioCommand('paint');byId('status').textContent=label+'のレイヤーを追加しました。塗った面を選択中です。';
 }
}
