import {SnapGlow} from './transform/snapGlow';
import {resolvedThumbnail} from './layers/resolvedThumbnail';
import {resolvedChanges} from './persistence/resolvedChanges';
import {HandlePress} from './transform/handlePress';
import type {InkBlock} from './ui/accessReasons';
import {beginProjection,projectedSource} from './transform/nativeSource';
import {prepareTransformStage} from './transform/previewStage';
import {DeferredInk} from './deferredInk';
import {takePrimed} from './primeDrawing';
import {copyCatalogPreset} from './studioResources';
import {registerFillUpdate} from './fill/run';
import type {Delta} from './fill/paintRuns';
import {family} from './artwork/rulerGeometry';
import {CanvasRuler} from './artwork/canvasRuler';
import {lowLoadDisplay} from './ui/displayPerformance';
import {CpuDrawingHost} from './cpuDrawingHost';
import {matchPointerButton,type PointerButtonAction,type PointerButtonBinding} from './pointerPanBinding';
import type {StrokeComparison} from './ui/strokeComparison';
import {pixelStroke} from './pixelStroke';
import {correctionGeometry,correctionSuggestedShape,type CorrectionHold,type CorrectionStroke} from './artwork/strokeCorrection';
import type {ArtworkGuide} from '@illustro/core';
import {StrokeHandoff,type StrokeReservation} from './strokeHandoff';
import {nativeBrushSensors} from './brushInput';
import type {PressureRange} from './ui/inputDiagnostics';
import {drawMaskPreview,type MaskStrokePoint} from './layerMaskEditing';
import {penEraserInput} from './stylusButtons';
import {EmptyStrokeError} from './strokeCommit';
import {canExtendProjection} from './persistence/projectionLineage';
import {finishRaster} from './rasterSteps';
import {resolvedTileSource,readGpuTiles,type TileReadRequest} from './gpuReadback';
import {readRasterRegion,captureSelectedLayerTiles,captureLayerRegion,resolvedLayerRegion,type TileCaptureArea} from './selection/tileCapture';
import {selectedStrokeMayAffectMask,selectedStrokeProbeBounds} from './selection/maskStrokeBounds';
import {selectedStrokeReadbackPlan} from './selection/tileStroke';
import {rasterReplayKeys} from './rasterReplayKeys';
import {originalVisibleWithTransformPreview} from './transform/previewReplacement';
import {CanvasSampler,readCanvasSample,type EyedropperOptions,type SampleRenderer,type SampleSource} from './color/canvasSampler';
import {CanonicalBuilder,createStrokeInput,TILE,validateRecord,validateFoundation,referenceBrushes,type FoundationPreset,type GpuRenderer,type RealtimeSession,type Sample,type StrokeRecord} from '@illustro/brush-rt';
import {CANONICAL_TILE_SIZE,type RasterPixelTiles,type LayerBlend,type LayerMask,type MaskPoint,type LayerComp,type LayerId,type RevisionId,type SemanticOperation} from '@illustro/core';
import workerUrl from '../../../packages/brush-rt/dist/rt/canonical.worker.mjs?worker&url';
import drawingWorkerUrl from '../../../packages/brush-rt/dist/rt/drawing.worker.mjs?worker&url';
import presentationWorkerUrl from '../../../packages/brush-rt/dist/rt/presentation.worker.mjs?worker&url';
// The port reuses the exact renderer/session inside a dedicated drawing worker.
// @ts-expect-error Runtime JS port is deliberately separate from the engine API.
import {DrawingHost} from '../../../packages/brush-rt/dist/rt/drawing-host.mjs';
import type {EditorController,EditorHistoryChange} from './controller';
import type {DrawingTarget} from './ports';
import {CanvasView,seamlessBounds,type SavedCanvasView,type Point} from './canvasView';
import {CanvasNavigation} from './canvasNavigation';
import {wrappedCopies} from './seamlessStroke';
import {DEFAULT_SYMMETRY,symmetryCopies,symmetryPoint,type SymmetrySettings} from './strokeSymmetry';
import {buildSymmetricStrokes} from './runSymmetry';
import {symmetryStrokePreview} from './symmetryStrokePreview';
import {DEFAULT_GUIDE_SETTINGS,normalizeGuideSettings,straightHeading,followRulerAxis,reflowRulerSamples,lockStraightGuide,lockArtworkGuide,snapToStraightGuide,type GuideSettings,type LockedGuide} from './strokeGuide';
import {rectangleFromPoints,clampSelectionRect,type SelectionRect} from './strokeSelection';
import {selectionAsLayerMask} from './artwork/selectionMask';
import {applySelectedStroke,applySelectedStrokeTiles,writableRasterView} from './selection/brush';
import type {MaskData} from './selection/mask';
import type {ProjectionCache,ProjectionCacheV1,ProjectionCheckpointDeltaV2} from './persistence/projectionCache';


export type InputPointerRole='draw'|'pan'|'sample';
export type PointerRoleSettings=Readonly<{pen:InputPointerRole;mouse:InputPointerRole}>;
type ProjectedRecord={operation:SemanticOperation;record:StrokeRecord;surfaceKey:string;keys:string[]};
type CanvasEditGesture=Readonly<{
  fillLoop?:(points:readonly MaskStrokePoint[])=>boolean;
  paintInput?:boolean;
  holdFill?:boolean;path:boolean;width:number;color:string;complete:(points:readonly MaskStrokePoint[])=>void;
  completeSamples?:(samples:readonly Sample[])=>void;
  updateSamples?:(samples:readonly Sample[])=>void;
  cancel?:()=>void;
  continuous?:boolean;end?:()=>void;pixelFill?:()=>string;referencePoint?:()=>MaskPoint|null;
  /** Queue-only tools can collect points during an asynchronous raster commit. */
  queueInputWhileBusy?:()=>boolean;
  /** At most once per animation frame while tracing a canvas interaction. */
  update?:(points:readonly MaskStrokePoint[])=>void;
  pointEdit?:Readonly<{accent?:'corners'|'edges';links?:readonly MaskPoint[];points:readonly MaskPoint[];edges?:readonly (readonly [number,number])[];fixed?:readonly boolean[];closed?:boolean;drawOutside?:boolean;
    highlighted?:boolean;
    /** Track a handle relative to the grab, using the same snapped point for guide and picture. */
    anchor?:boolean;
    project?:(point:Point)=>Point;
    /** A mesh can enqueue the latest control point without first computing its outline. */
    immediatePreview?:boolean;
    touch?:ReturnType<typeof import("./transform/directTouch").directTouch>;
    segment?:(start:MaskPoint,end:MaskPoint,finish:boolean)=>void;
    translate?:(dx:number,dy:number,finish:boolean)=>void;
    translation?:(dx:number,dy:number)=>readonly Point[]|undefined;
    geometry?:(index:number,point:MaskPoint)=>readonly MaskPoint[];
    /** Frame-coalesced unless the transform worker coalesces the input itself. */
    preview?:(index:number,point:MaskPoint)=>void;
    commit:(index:number,point:MaskPoint)=>void}>;
}>;

export class BrushSurface{
  private editGesture:CanvasEditGesture|null=null;
  private paintInput:ReturnType<typeof createStrokeInput>|null=null;
  private lastContact:Sample|null=null;
  private paintWork=new Set<Promise<void>>();
  get paintPending(){return this.paintWork.size>0;}
  get paintSymmetry(){return this.symmetry;}
  trackPaint(work:Promise<void>){
    this.requestFrame();
    this.paintWork.add(work);
    const release=()=>{this.paintWork.delete(work);if(!this.disposed)this.onStateChanged();};
    void work.then(release,release);
  }
  async settlePaint(){while(this.paintWork.size)await Promise.all([...this.paintWork]);}
  private lockStrokeGuide(e:PointerEvent,guideOrigin:Point,eraser:boolean,notify:boolean){
    const bypass=e.shiftKey||this.skipNextArtworkGuide;
    this.skipNextArtworkGuide=false;
    const item=this.ruler.guides[0];
    this.multiAxis=!bypass&&item?.enabled&&item.strength>0&&(!eraser||item.applyEraser)&&
      (item.kind==='perspective2'||item.kind==='perspective3'||family(item.kind)==='grid')
      ?{origin:guideOrigin,eraser,item,raw:[],started:false}:null;
    const picked=!bypass&&this.ruler.guides.length?lockArtworkGuide(guideOrigin,this.ruler.guides,eraser,this.preferredGuide):null;
    this.activeGuide=picked?.guide??(this.ruler.guides.length?null:lockStraightGuide(guideOrigin,this.guideSettings,eraser,bypass));
    this.straightOrigin=!picked&&this.activeGuide&&this.guideSettings.kind==='straight'?guideOrigin:null;
    this.straightDirection=this.guideSettings.directionMode??'snap';
    if(this.straightOrigin&&this.activeGuide)this.activeGuide={...this.activeGuide,origin:guideOrigin};
    if(notify&&(this.ruler.guides.length||bypass))this.onArtworkGuideTarget(picked?picked.name+'へ吸着（'+picked.distance.toFixed(1)+' px）':bypass?'この一筆は吸着を解除':'作品の定規への吸着なし');
  }
  private beginPaintInput(e:PointerEvent){
    const origin=this.inputDocumentPoint(e);
    this.lockStrokeGuide(e,origin,false,false);
    this.paintInput=createStrokeInput(this.recorded.get(e)?.zoom??this.view!.zoom,this.activeGuide||this.multiAxis?0:this.commonStabilization,
      this.pressureCalibrationMidpoint,this.speedPressure(e));
    this.updateGuideOverlay();
  }
  private speedPressure(e:PointerEvent){
    try{return (e.pointerType==='touch'||e.pointerType==='mouse')&&localStorage.getItem('illustro.speed-pressure')==='1';}
    catch{return false;}
  }
  lastCommitMs:number|null=null;
  onPainted?:(id:string,color:readonly number[],layer:LayerId)=>void;
  onStrokeComparison:StrokeComparison|null=null;
  private comparisonZoom=1;
  private pointerButtons:readonly PointerButtonBinding[]=[];
  private heldPanMask=0;
  onPointerButton:(action:Exclude<PointerButtonAction,'hold-pan'|'sample'>)=>void=()=>{};
  private heldPanPointer:number|null=null;
  private ignoredPanPointer:number|null=null;

  setPointerButtons(bindings:readonly PointerButtonBinding[]){
    this.endHeldPan();
    this.ignoredPanPointer=null;this.pointerButtons=bindings;
  }
  private endHeldPan(ignoreUntilRelease=false){
    if(this.heldPanPointer===null)return;
    this.navigation?.mouseUp(this.heldPanPointer);
    if(ignoreUntilRelease)this.ignoredPanPointer=this.heldPanPointer;
    this.heldPanPointer=null;
    if(!ignoreUntilRelease)this.heldPanMask=0;
    this.status('元の道具に戻りました。');
  }
  private dispatchPointerButton(event:PointerEvent,allowHeld=false){
    if(!this.pointerButtons.length)return false;
    if(event.pointerId===this.ignoredPanPointer){
      if((event.buttons&this.heldPanMask)!==0&&event.type!=='pointerdown')return false;
      this.ignoredPanPointer=null;this.heldPanMask=0;
    }
    if(this.heldPanPointer!==null||this.pointer!==null||this.editPointer!==null||
      this.eyedropperPointer!==null||this.selectionPointer!==null||this.inputBarrier||this.navigation?.touchCount)return false;
    const scene=this.editGesture||this.selectionMode||this.panTool||this.eyedropper?'tool':'drawing';
    const binding=matchPointerButton(this.pointerButtons,event,scene,allowHeld);
    if(!binding)return false;
    if(binding.action==='hold-pan'){
      this.heldPanPointer=event.pointerId;this.heldPanMask=binding.mask;
      this.navigation?.mouseDown(event.pointerId,this.pointerLocation(event));
      if(event.type==='pointerdown')this.inputViewport.setPointerCapture(event.pointerId);
      this.status('登録したボタンを離すと元の道具に戻ります。');
    }else if(binding.action==='sample')this.sampler.request(this.screenToDocument(this.pointerLocation(event)),'commit');
    else this.onPointerButton(binding.action);
    event.preventDefault();
    return true;
  }

  // A tool may own the canvas without an active gesture (analysis or preview).
  brushBlockedReason:()=>string|null=()=>null;
  onDrawingLayerNeeded:()=>void=()=>{};
  hasEmptySelection:()=>boolean=()=>false;
  onInkBlocked:(reason:InkBlock,fallback:string)=>void=(_,message)=>this.status(message);
  private previewBlocksInput(){
    if(this.layerBlendPreview?.layerId===this.controller.selectedLayer.id)this.onInkBlocked('blend','合成モードを確定または取り消してから描いてください。');
    else if(this.layerCompPreview)this.onInkBlocked('comparison','表示案の比較を終了してから描いてください。');
    else if(this.inspectedLayer)this.onInkBlocked('solo','レイヤーの単独表示を解除してから描いてください。');
    else return false;
    return true;
  }
  onInputInterrupted:(reason:string)=>void=()=>{};

  private editTraceVisible=true;
  get hasCanvasEditPreview(){return this.movingFrame!==null||this.artworkPreview!==null||this.fillGesturePreview!==null;}
  private editPointer:number|null=null;
  private editPointIndex:number|null=null;
  private grabOffset:Point|undefined;
  private editPointerType='';
  get editingWithFinger(){return this.editPointerType==='touch';}
  private editPoints:MaskStrokePoint[]=[];
  private editSamples:Sample[]=[];
  private editStrokeOutline:SVGSVGElement|null=null;
  private editOutlineFrame=0;
  private meshGuide?:{key:string;move:(p:Point)=>void}|undefined;
  private artworkPreview:HTMLCanvasElement|null=null;
  private committedFill:HTMLCanvasElement|null=null;
  private strokeStylePreview:HTMLCanvasElement|null=null;
  private fillGesturePreview:HTMLCanvasElement|null=null;
  private artworkPreviewReplacementId:LayerId|null=null;
  private maskInspection:HTMLCanvasElement|null=null;
  private layerOutline:HTMLCanvasElement|null=null;
  private layerOutlineSequence=0;
  private readonly restoredRecords=new WeakMap<object,StrokeRecord>();
  correctionHold:()=>CorrectionHold|null=()=>null;
  private holdStroke:{settings:CorrectionHold;start:Point;position:Point;timer:number;shown:boolean;samples:Point[]}|null=null;
  private holdOutline:SVGSVGElement|null=null;
  private holdOutlineFrame=0;
  private heldReservations=new WeakMap<StrokeReservation,CorrectionHold>();
  // Share immutable records with their revisions. Pruning history releases the entries.
  private corrections=new WeakMap<object,CorrectionStroke|null>();
  rememberStroke(stroke:CorrectionStroke){
    this.corrections.set(this.controller.document.currentRevision,stroke);
    this.onStateChanged();
  }
  get correctionStroke():CorrectionStroke|null{
    const doc=this.controller.document,head=doc.currentRevision;
    let rev=head;
    while(!this.corrections.has(rev)){
      const parent=rev.parentIds[0];
      if(!parent||!doc.hasRevision(parent)){this.corrections.set(head,null);return null;}
      rev=doc.revision(parent);
    }
    const stroke=this.corrections.get(rev);
    if(!stroke||!doc.hasRevision(stroke.revision)||!doc.root.hasLayer(stroke.layer))return null;
    const base=doc.revision(stroke.revision).parentIds[0];
    if(!base||!doc.hasRevision(base)||rev.root.width!==doc.root.width||rev.root.height!==doc.root.height||
       rev.root.getLayer(stroke.layer).surface!==doc.root.getLayer(stroke.layer).surface)return null;
    this.corrections.set(head,stroke);
    return stroke;
  }
  private trackCorrectionHold(position:Point){
    const hold=this.holdStroke;
    if(!hold||hold.shown||Math.hypot(position.x-hold.position.x,position.y-hold.position.y)<3)return;
    clearTimeout(hold.timer);
    hold.position=position;
    if(Math.hypot(position.x-hold.start.x,position.y-hold.start.y)>9||hold.timer!==0){
      hold.timer=window.setTimeout(()=>{
        hold.shown=true;
        this.status('補正候補をキャンバスに仮表示中です。ペンを離すと編集できます。');
        hold.settings.show();
        this.updateCorrectionHoldOutline();
      },hold.settings.delay);
    }
  }
  private queueCorrectionHoldOutline(){
    if(this.holdOutlineFrame)return;
    this.holdOutlineFrame=requestAnimationFrame(()=>{
      this.holdOutlineFrame=0;
      if(!this.disposed)this.updateCorrectionHoldOutline();
    });
  }
  private updateCorrectionHoldOutline(){
    const hold=this.holdStroke,view=this.view;
    if(!hold?.shown||!view||hold.samples.length<2){
      this.holdOutline?.remove();this.holdOutline=null;return;
    }
    const shape=correctionSuggestedShape(hold.samples);
    const points=correctionGeometry(hold.samples,shape);
    const svg='http://www.w3.org/2000/svg';
    if(!this.holdOutline){
      const overlay=document.createElementNS(svg,'svg');
      overlay.setAttribute('aria-hidden','true');
      overlay.style.cssText='position:absolute;inset:0;width:100%;height:100%;pointer-events:none;overflow:hidden;z-index:5';
      const path=document.createElementNS(svg,'path');
      path.setAttribute('fill','none');path.setAttribute('stroke','#43bfea');
      path.setAttribute('stroke-width','3');path.setAttribute('stroke-dasharray','7 4');
      path.setAttribute('stroke-linejoin','round');
      overlay.append(path);this.inputViewport.append(overlay);this.holdOutline=overlay;
    }
    const screen=points.map(point=>view.screen(point));
    this.holdOutline.firstElementChild?.setAttribute('d',
      screen.map((point,i)=>(i?'L':'M')+point.x+' '+point.y).join(' ')+
      (shape==='polyline'?'':' Z'));
  }
  private endCorrectionHold(){
    const hold=this.holdStroke;
    this.holdStroke=null;
    if(hold)clearTimeout(hold.timer);
    if(this.holdOutlineFrame){cancelAnimationFrame(this.holdOutlineFrame);this.holdOutlineFrame=0;}
    this.holdOutline?.remove();this.holdOutline=null;
    return hold?.shown?hold.settings:undefined;
  }
  private recordCorrectionStroke(record:StrokeRecord,layer:LayerId,revision:RevisionId,selection:MaskData|null,hold?:CorrectionHold){
    const target=this.controller.document.root.getLayer(layer);
    if(record.preset.blend==='normal'&&record.raw.length>0&&!target.deformation&&!target.alphaLocked){
      this.rememberStroke({record,layer,revision,selection});
      hold?.released();
    }
  }
  private pendingStrokeIds=new Map<StrokeReservation,number>();private pendingBranch=false;
  private historyTraces:Array<{direction:string;id:number|null;at:number;invalidatedAt:number;kind:string}>=[];
  private handoff:StrokeHandoff|null=null;private reservation:StrokeReservation|null=null;private gpuFinishes=new Map<number,Promise<void>>();private handoffFault:string|null=null;private inputBarrier=false;private protectionQueueLength=0;
  private inputAttempts:Array<{at:number;eventAt:number;reason:string|null;acceptedAt?:number;id?:number;state:Record<string,unknown>}>=[];
  private handoffAccepted=0;private handoffRejected=0;private handoffTraces:Array<{id:number;upAt:number;readyMs:number;recordMs?:number;logicalMs?:number;parkedMs?:number;gpuMs?:number;savePrepareMs?:number;uiStateMs?:number}>=[];
  private readonly traceHandoff=new URLSearchParams(location.search).has('perf')||location.pathname.includes('/qa/perf-stroke-handoff/')||location.pathname.includes('/qa/perf-mobile4000/')||location.pathname.includes('/qa/perf-thin-stroke4000/');
  private renderer:GpuRenderer|null=null;private session:RealtimeSession|null=null;private frameId=0;private pointer:number|null=null;private finishing=false;private historySyncing=false;private previewPressureShown=false;private disposed=false;private target:ReturnType<EditorController['target']>|null=null;private presentedFrames=0;private lastPresentedAt=0;private _initializationError:string|null=null;private _projectionRestoreMs=0;private _projectionRestoreMode:'none'|'cache'|'replay-fallback'='none';private _projectionCacheRevision:string|null=null;
  private lastFrameAt=0;private reportedFrameErrors={renderer:0,session:0};private viewNotificationPending=false;private checkpointMetrics={edgeCaptures:0,captures:0,tiles:0,batches:0,bytes:0,lastMs:0};private view:CanvasView|null=null;private resizeObserver:ResizeObserver|null=null;private navigation:CanvasNavigation|null=null;
  private pointerRoles:PointerRoleSettings={pen:'draw',mouse:'draw'};
  setPointerRoles(roles:PointerRoleSettings){this.pointerRoles={...roles};}
  private eyedropper=false;private eyedropperPointer:number|null=null;
  private sampleSettings:EyedropperOptions={source:'composite',layerId:null,diameter:1,transparency:'skip'};
  private readonly sampler=new CanvasSampler(point=>this.readSampleArea(point),
    (rgba,phase,point)=>this.onSample(rgba,phase,point),message=>this.status(message));
  private colorOpacity=1;private foreground:readonly [number,number,number]=[.12,.15,.2];
  private densityMedia:MediaQueryList|null=null;private spacePressed=false;private wrapOrigin:Point|null=null;private activeStrokeId:number|null=null;private strokePointerType='';
  // Navigation transforms the published canvas, not its fixed input viewport.
  private get inputViewport(){return this.canvas.closest<HTMLElement>('.surface')??this.canvas;}
  private layoutRect(){return this.inputViewport.getBoundingClientRect();}
  get viewportRect(){return this.layoutRect();}
  readonly abort=new AbortController();brushes:readonly FoundationPreset[]=[];preset:FoundationPreset|null=null;fingerDrawing=false;barrelErases=false;palmGuard=true;private panningTool=false;rotationSnap=false;
  get panTool(){return this.panningTool;}
  set panTool(value:boolean){if(value&&this.editGesture?.continuous)this.setCanvasEditGesture(null);this.panningTool=value;}
  paintBehind=false;
  eraserPreset:()=>FoundationPreset|null=()=>null;
  private penInViewport=false;
  private suppressedTouches=new Set<number>();
  private commonStabilization=0.25;
  private pressureCalibrationMidpoint=0.5;
  private pressureRange:PressureRange={minimum:0,maximum:1,fixed:null};
  setPressureRange(range:PressureRange){this.pressureRange=range;}
  private selectionRect:SelectionRect|null=null;
  private selectionVisible=true;
  private selectionMode=false;private selectionPointer:number|null=null;private selectionAnchor:Point|null=null;
  selectionMask:()=>MaskData|null=()=>null;
  /** Prevent painting against a stale selection while a mask job is pending. */
  selectionPending:()=>boolean=()=>false;
  private strokeMask:MaskData|null=null;
  private movingFrame:HTMLElement|null=null;
  private refreshMovingFrame:(()=>void)|undefined;
  async transformPlane(id:LayerId,needed:()=>boolean){
    const doc=this.controller.document,root=doc.root,layer=root.getLayer(id),host=this.renderer;
    if(!host)return;
    const read=()=>this.renderer===host&&this.controller.document===doc
      ?projectedSource(host,layer,root.width,root.height):undefined;
    if(read())return read;
    // A layer reorder or a style update may also publish a new picture.
    // In that case check the exact source again at a fresh render barrier.
    const ready=beginProjection(host,root);
    if(!ready)return;
    if(!(host as unknown as {paperConfirmed?:boolean}).paperConfirmed)await host.drain(false);
    if(!needed()||this.renderer!==host||doc.root!==root)return;
    ready();
    return read;
  }
  // No image is sent. The GL worker may reserve an empty destination
  // while the transform worker resolves the full-resolution pixels.
  prepareRasterProjection(){
    if(this.backend==='WebGL2'&&this.renderer instanceof DrawingHost)
      (this.renderer as unknown as {send:(method:string,layer:string)=>void}).send(
        'prepareRaster',this.controller.selectedLayer.surface.descriptor.surfaceId);
  }
  prepareTransformStage(id:LayerId,stillNeeded=()=>true){
    const doc=this.controller.document,head=doc.head,renderer=this.renderer;
    if(!renderer)throw Error('変形する絵を読み込めません。');
    return prepareTransformStage(doc,id,this.inspectedLayer?.id,
      renderer as unknown as Parameters<typeof prepareTransformStage>[3],
      ()=>!this.disposed&&this.renderer===renderer&&this.controller.document===doc&&doc.head===head&&stillNeeded());
  }
  showMovingFrame(frame:HTMLElement|null,refresh?:()=>void){
    this.refreshMovingFrame=refresh;
    if(this.movingFrame===frame)return;
    const previous=this.movingFrame;
    if(frame){this.positionDocumentOverlay(frame);this.inputViewport.append(frame);}
    this.movingFrame=frame;
    if(this.artworkPreview)this.artworkPreview.style.display=frame?'none':'';
    previous?.remove();
  }
  onSelectionChanged:()=>void=()=>{};
  private guideSettings:GuideSettings=DEFAULT_GUIDE_SETTINGS;
  onRulerChange:(g:ArtworkGuide)=>void=()=>{};
  private readonly ruler=new CanvasRuler({
    viewport:()=>this.inputViewport,view:()=>this.view,dimensions:()=>this.controller.document.root,
    drawing:()=>this.pointer!==null,ellipse:()=>this.activeGuide?.ellipse,
    blocked:()=>this.busy||this.inputBarrier,
    commit:next=>this.onRulerChange(next),cancelled:()=>this.onStateChanged()
  });
  private skipNextArtworkGuide=false;
  private preferredGuide:string|null=null;
  onArtworkGuideTarget:(label:string)=>void=()=>{};
  setArtworkGuides(guides:readonly ArtworkGuide[]){this.ruler.setArtworkGuides(guides);}
  previewArtworkGuides(guides:readonly ArtworkGuide[]|null){this.ruler.previewArtworkGuides(guides);}
  showArtworkGuideLines(visible:boolean){this.ruler.showArtworkGuideLines(visible);}
  setPreferredGuide(id:string|null){this.preferredGuide=id;}
  get preferredArtworkGuideId(){return this.preferredGuide;}
  bypassNextGuide(){this.skipNextArtworkGuide=true;}
  private symmetry:SymmetrySettings=DEFAULT_SYMMETRY;
  private strokeSymmetry:SymmetrySettings|null=null;
  private symmetryOverlay:SVGSVGElement|null=null;
  private symmetryStrokeOverlay:SVGSVGElement|null=null;
  private symmetryStrokePoints:Point[]=[];
  private symmetryStrokeFrame=0;
  private symmetryAnchor:Point|null=null;
  private symmetryFrame=0;
  private activeGuide:LockedGuide|null=null;
  private straightOrigin:Point|null=null;
  private straightDirection:'free'|'snap'='snap';
  private multiAxis:{origin:Point;eraser:boolean;item:ArtworkGuide;raw:Sample[];started:boolean;
    restart?:()=>number}|null=null;
  constructor(private canvas:HTMLCanvasElement,private controller:EditorController,private status:(text:string)=>void,private onCommitted:()=>void=()=>{},private onStateChanged:(reason?:'view'|'view-command'|'state')=>void=()=>{},private backendOverride:'auto'|'webgl2'|'webgpu'|null=null,private onSample:(rgba:readonly number[]|null,phase:'preview'|'commit'|'cancel',point:Point|null)=>void=()=>{}){}
  // The 2D host displays paper and remains a fully usable fallback.
  // No queued pen points or synthetic strokes cross the preparation boundary.
  inkPreparation:Promise<void>|null=null;
  private async checkInkPath(gpu:GpuRenderer,blank:boolean){
    const host=gpu as unknown as {call(method:string,args:object):Promise<boolean>};
    let expiry:number|undefined;
    try{
      (gpu as any).proxy?.prepare(this.preset);
      await Promise.race([host.call('readyForInk',{blank}),new Promise<never>((_,reject)=>{
        expiry=window.setTimeout(()=>reject(Error('描画の準備が時間内に終わりませんでした。')),15000);
      })]);
    }finally{clearTimeout(expiry);}
  }
  async checkRestoredInk(){
    if(this.renderer&&this.renderer instanceof DrawingHost)await this.checkInkPath(this.renderer,false);
  }
  retryPreparation:((retry:boolean)=>void)|null=null;
  private startBlankPaper(open:(signal:AbortSignal)=>Promise<GpuRenderer>,first?:Promise<GpuRenderer>){
    const target=this.controller.document.root;
    const paper=document.createElement('canvas');
    Object.assign(paper.style,{position:'absolute',inset:'0',width:'100%',height:'100%',
      pointerEvents:'none',background:'var(--a-canvas-surround,#f1f4f9)'});
    const cpu=new CpuDrawingHost(paper,target.width,target.height,true);
    this.inputViewport.append(paper);
    const blankHead=this.controller.document.head;
    const prepare=async()=>{
      let retry=false;
      do{
        const attempt=new AbortController();
        const cancel=()=>attempt.abort();
        this.abort.signal.addEventListener('abort',cancel,{once:true});
        retry=false;
        this.retryPreparation=again=>{retry=again;cancel();};
        try{
          await this.promoteBlank(first??open(attempt.signal),cpu,blankHead,attempt.signal);
        }finally{
          first=undefined;
          this.abort.signal.removeEventListener('abort',cancel);
        }
      }while(retry&&!this.disposed&&this.backend==='canvas2d');
    };
    this.inkPreparation=prepare().finally(()=>{this.inkPreparation=this.retryPreparation=null;});
    return cpu as unknown as GpuRenderer;
  }
  private async promoteBlank(opening:Promise<GpuRenderer>,cpu:CpuDrawingHost,blankHead:RevisionId,signal:AbortSignal){
    const doc=this.controller.document;
    let candidate:GpuRenderer|undefined;
    let release:((shown:boolean)=>void)|undefined;
    const stop=()=>{
      release?.(false);
      const abandoned=candidate;
      candidate=undefined;
      abandoned?.destroy();
    };
    try{
      candidate=await opening;
      if(this.disposed||signal.aborted)return;
      signal.addEventListener('abort',stop,{once:true});
      const gpu=candidate,port=(gpu as any).session as RealtimeSession;
      const idle=()=>!this.interacting&&!this.inputBarrier&&!this.paintPending&&this.selectionPointer===null&&this.eyedropperPointer===null&&
        !this.layerBlendPreview&&!this.structurePreview&&!this.layerCompPreview&&!this.artworkPreview;
      let projected=blankHead;
      // Keep the interactive paper on top until the browser has accepted
      // an actual frame. A view-transform message alone draws no pixels.
      const firstFrame=new Promise<boolean>(resolve=>{
        release=resolve;
        gpu.onPresentation=metric=>{
          const m=metric as {kind:string;accepted?:boolean};
          if(m.kind==='display-image'&&m.accepted)resolve(true);
        };
      });
      let shown=false;
      const deadline=performance.now()+20000;
      while(!signal.aborted&&!this.disposed&&this.controller.document===doc&&performance.now()<deadline){
        if(!idle()){
          await new Promise<void>(resolve=>setTimeout(resolve,40));
          continue;
        }
        const head=doc.head,view=cpu.backend.viewTransform;
        if(!view)return;
        gpu.setSurfaceStack(this.surfaceKeys());
        this.syncLayerStyles(undefined,gpu);
        gpu.setViewTransform(view);
        if(!shown){
          const timeout=setTimeout(()=>release?.(false),15000);
          // The display worker and the drawing queue are independent.
          try{[shown]=await Promise.all([firstFrame,this.checkInkPath(gpu,true)]);}
          finally{clearTimeout(timeout);}
          if(!shown||signal.aborted||this.disposed)return;
          if(!idle()||doc.head!==head||view!==cpu.backend.viewTransform)continue;
        }
        if(projected!==head){
          await this.restoreDocumentProjection(undefined,undefined,undefined,undefined,undefined,gpu);
          await gpu.drain();
          projected=head;
        }
        if(signal.aborted||this.disposed||gpu.errors.length||port.errors.length)return;
        // An Undo or another stroke can land while replay is in flight.
        // Stay on CPU and catch up again without touching the live session.
        if(!idle()||doc.head!==head||view!==cpu.backend.viewTransform)continue;
        (gpu as any).proxy?.prepare(this.preset);
        this.renderer=gpu;this.session=port;
        candidate=undefined;
        gpu.onPresentation=()=>this.markPresented();
        cpu.destroy();
        this.onStateChanged();
        if(this.traceHandoff)performance.mark('illustro-canvas:blank-gpu-attached');
        return;
      }
    }catch(error){
      if(!signal.aborted&&!this.disposed)console.warn('Retaining the active 2D editor',error);
    }finally{
      signal.removeEventListener('abort',stop);
      stop();
    }
  }
  private hiddenDraft=false;
  private reopenDraft:((signal:AbortSignal)=>Promise<GpuRenderer>)|undefined;
  async initialize(hiddenDraft=false,blank=false,forceCpu=false){this.hiddenDraft=hiddenDraft;const target=this.controller.document.root;this.view=new CanvasView(target.width,target.height,document.body.classList.contains('canvas-viewport')?.94:1);
    this.canvas.style.aspectRatio=document.body.classList.contains('canvas-viewport')?'auto':target.width+' / '+target.height;
    const rect=this.layoutRect();this.view.resize(Math.max(1,rect.width),Math.max(1,rect.height));this.setBackingSize();
    const requested=new URLSearchParams(location.search).get('backend');
    this._initializationError=null;
    // Production uses capability-based auto selection. WebGPU is accepted only after
    // adapter + device + renderer pipelines + canvas presentation all initialize.
    // Only then is it used; any failure in auto mode falls back to WebGL2.
    const backend:'auto'|'webgl2'|'webgpu'=this.backendOverride??(requested==='webgpu'||requested==='webgl2'?requested:'auto');
    try{
      const rendererOptions={blank,webglDesynchronized:false,strokeHandoff:true,strokeOverlay:{mode:new URLSearchParams(location.search).get('overlay')==='gpu'?'gpu':new URLSearchParams(location.search).get('overlay')==='cpu'?'cpu':'auto',ratio:new URLSearchParams(location.search).get('overlayRatio')||'auto'},tileHistory:new URLSearchParams(location.search).get('tileHistory')!=='legacy',historyMemoryBudgetBytes:((navigator as Navigator&{deviceMemory?:number}).deviceMemory??0)>=8?16*1024*1024:8*1024*1024,historyGpuBudgetBytes:((navigator as Navigator&{deviceMemory?:number}).deviceMemory??0)>=8?64*1024*1024:32*1024*1024} as const;
      let created:GpuRenderer;
      try{
        if(forceCpu||requested==='canvas2d')throw Error('Canvas2D selected');
        const open=(signal:AbortSignal):Promise<GpuRenderer>=>DrawingHost.create(this.canvas,target.width,target.height,backend,rendererOptions,drawingWorkerUrl,workerUrl,this.traceHandoff,presentationWorkerUrl,signal,takePrimed);
        if(hiddenDraft)this.reopenDraft=open;
        if(blank){
          // An explicitly requested device must still pass selection. Its first
          // frame can then finish asynchronously just like automatic selection.
          const first=backend==='auto'?undefined:open(this.abort.signal);
          if(first)await first;
          created=this.startBlankPaper(open,first);
        }else created=await open(this.abort.signal);
      }catch(error){
        if(this.disposed||this.abort.signal.aborted||(!forceCpu&&backend!=='auto'))throw error;
        created=new CpuDrawingHost(this.canvas,target.width,target.height) as unknown as GpuRenderer;
      }
      if(this.disposed){created.destroy();throw Error('Discarded Home warmup completed after cancellation');}
      this.renderer=created;
    }catch(error){
      const message=error instanceof Error?error.message:String(error);
      this._initializationError='GPU initialization failed: '+message;
      throw new Error(this._initializationError,{cause:error});
    }
    this.renderer.onPresentation=()=>this.markPresented();
     const host=()=>this.renderer as unknown as {beginViewportNavigation:()=>void;endViewportNavigation:()=>void};
     this.navigation=new CanvasNavigation(this.view,
      ()=>host().beginViewportNavigation(),()=>this.updateView(),()=>host().endViewportNavigation());
    this.navigation.snapRotation=this.rotationSnap;
    this.updateView();
    this.resizeObserver=new ResizeObserver(entries=>{const e=entries[0];if(!e)return;const exact=e.devicePixelContentBoxSize?.[0];this.setBackingSize(exact?{width:exact.inlineSize,height:exact.blockSize}:undefined);});
    try{this.resizeObserver.observe(this.canvas,{box:'device-pixel-content-box'});}catch{this.resizeObserver.observe(this.canvas);}
    window.addEventListener('resize',this.windowResize,{signal:this.abort.signal});
    window.addEventListener('orientationchange',this.windowResize,{signal:this.abort.signal});
    window.addEventListener('illustro:display-performance',this.windowResize,{signal:this.abort.signal});this.observeDensity();
    this.inputViewport.style.touchAction='none';
    this.inputViewport.addEventListener('wheel',this.wheelNavigation,{signal:this.abort.signal,passive:false});
    window.addEventListener('keydown',this.keyNavigation,{signal:this.abort.signal});
    window.addEventListener('keyup',this.keyNavigation,{signal:this.abort.signal});
    window.addEventListener('blur',this.interruptInput,{signal:this.abort.signal});
    document.addEventListener('visibilitychange',event=>{
      if(document.hidden)this.interruptInput(event);
    },{signal:this.abort.signal});
    window.addEventListener('pagehide',this.ruler.cancel,{signal:this.abort.signal});
    this.inputViewport.addEventListener('contextmenu',event=>{if(event instanceof PointerEvent&&(event.pointerType==='pen'&&this.barrelErases||
      this.pointerButtons.some(value=>value.device===event.pointerType&&value.button===2)))event.preventDefault();},{signal:this.abort.signal});
    this.renderer.setSurfaceStack(this.surfaceKeys());this.syncLayerStyles();this.session=(this.renderer as any).session as RealtimeSession;this.handoff=new StrokeHandoff(this.controller,(reservation,record,additional,result,undone)=>this.publishStroke(reservation,record,additional,undone),(record,reservation)=>{this.session?.forgetStaged(record);this.pendingStrokeIds.delete(reservation);});this.brushes=referenceBrushes;this.preset=structuredClone(this.brushes[0]!);(this.renderer as any).proxy?.prepare(this.preset);
    this.bridge?.abort();this.bridge=undefined;
    const options={signal:this.abort.signal,capture:true},input=this.inputViewport;
    const proximity={signal:this.abort.signal};
    input.addEventListener('pointerenter',e=>{if(e.pointerType==='pen')this.penInViewport=true;},proximity);
    const clearPen=(e:PointerEvent)=>{if(e.pointerType==='pen')this.penInViewport=false;};
    input.addEventListener('pointerleave',clearPen,proximity);
    input.addEventListener('pointercancel',clearPen,proximity);
    window.addEventListener('blur',()=>{this.penInViewport=false;},proximity);
    input.addEventListener('pointerdown',this.down,options);input.addEventListener('pointermove',this.move,options);input.addEventListener('pointerup',this.up,options);input.addEventListener('pointerleave',this.clearSymmetryCursor,options);input.addEventListener('pointercancel',this.cancel,options);input.addEventListener('lostpointercapture',this.cancel,options);this.requestFrame();this.onStateChanged();}
  private pointerLocation(e:PointerEvent|WheelEvent,r=this.layoutRect()):Point{
    const point=this.replayingHandle&&this.earlyPositions.get(e);
    return point&&this.view?this.view.screen(point):{x:e.clientX-r.left,y:e.clientY-r.top};
  }
  private viewAnchor?:Point;
  private lastViewport?:{left:number;top:number;width:number;height:number;screenWidth:number;screenHeight:number};
  private setBackingSize(exact?:{width:number;height:number}){if(!this.view)return;const r=this.layoutRect();if(r.width<=0||r.height<=0)return;
    const prev=this.lastViewport;
    const reflow=prev&&(prev.screenWidth!==innerWidth||prev.screenHeight!==innerHeight)&&this.operationMode==='idle';
    this.lastViewport={left:r.left,top:r.top,width:r.width,height:r.height,screenWidth:innerWidth,screenHeight:innerHeight};
    // Keep the document under the same screen pixels during dock transitions.
    if(reflow){
      delete this.viewAnchor;
      this.view.reflow(r.width,r.height);
    }else if(prev&&document.body.classList.contains('studio')){
      const at=this.viewAnchor??{x:prev.left+prev.width/2,y:prev.top+prev.height/2};
      const shift=(p:number,start:number,size:number)=>Math.max(start+12,Math.min(start+size-12,p))-p;
      const dx=shift(at.x,r.left,r.width),dy=shift(at.y,r.top,r.height);
      this.view.resizeForDock(r.width,r.height,prev.left-r.left+(prev.width-r.width)/2+dx,prev.top-r.top+(prev.height-r.height)/2+dy);
      this.viewAnchor={x:at.x+dx,y:at.y+dy};
    }else this.view.resize(r.width,r.height);
    const dpr=lowLoadDisplay()?1:window.devicePixelRatio||1,estimatedW=Math.max(1,Math.round(r.width*dpr)),estimatedH=Math.max(1,Math.round(r.height*dpr));
    // Some emulated DPR browsers report CSS-sized devicePixelContentBox. If it disagrees
    // substantially with DPR scaling, preserve rendering fidelity by using the larger
    // DPR-aware backing rather than silently downgrading device output resolution.
    const w=exact&&Math.abs(exact.width-estimatedW)<=3?Math.max(1,exact.width):estimatedW;
    const h=exact&&Math.abs(exact.height-estimatedH)<=3?Math.max(1,exact.height):estimatedH;
    // Resizing a canvas destroys its displayed pixels. Keep the published
    // backing until the renderer can replace it; view input still updates now.
    if(!this.renderer){if(this.canvas.width!==w)this.canvas.width=w;if(this.canvas.height!==h)this.canvas.height=h;}
    this.updateView(false,[w,h]);}
  private densityChanged=()=>{this.observeDensity();this.setBackingSize();};
  private observeDensity(){this.densityMedia?.removeEventListener('change',this.densityChanged);this.densityMedia=window.matchMedia('(resolution: '+(window.devicePixelRatio||1)+'dppx)');this.densityMedia.addEventListener('change',this.densityChanged);}
  private windowResize=()=>this.setBackingSize();
  // Home may have resized the editor without changing its inert DOM state.
  // Update the real viewport after Home is hidden; do not reset actual ink.
  refreshVisibleViewport(){
    if(this.disposed||!this.renderer)return;
    // A matching Home draft has a device but has never submitted a visible
    // frame. Install the same editable paper before sending its first view.
    if(this.hiddenDraft&&this.reopenDraft&&this.renderer instanceof DrawingHost){
      this.renderer=this.startBlankPaper(this.reopenDraft,Promise.resolve(this.renderer));
      this.renderer.onPresentation=()=>this.markPresented();
      this.renderer.setSurfaceStack(this.surfaceKeys());
      this.syncLayerStyles();
      this.session=(this.renderer as any).session as RealtimeSession;
    }
    this.reopenDraft=undefined;this.hiddenDraft=false;this.setBackingSize();this.updateView(true);
  }
  private get operationMode(): 'idle'|'drawing'|'navigation'{
    return this.navigation?.active?'navigation':this.pointer!==null||this.editPointer!==null?'drawing':'idle';
  }
  private keyNavigation=(e:KeyboardEvent)=>{
    if(e.type==='keydown'&&e.key==='Escape'&&this.heldPanPointer!==null){this.endHeldPan(true);e.preventDefault();return;}
    if(e.type==='keydown'&&e.key==='Escape'&&this.pointer!==null){
      void this.cancelStroke();e.preventDefault();return;
    }
    if(e.type==='keydown'&&e.key==='Escape'&&this.editGesture?.continuous){
      this.setCanvasEditGesture(null);e.preventDefault();return;
    }
    if(e.type==='keydown'&&e.key==='Escape'&&this.editPointer!==null){
      this.clearCanvasEditGestureStroke();
      if(this.editGesture?.pointEdit)this.updateEditStrokeOutline();
      e.preventDefault();
    }
    if(e.code==='Space')this.spacePressed=e.type==='keydown'&&!e.altKey&&!e.ctrlKey&&!e.metaKey&&
      !(e.target instanceof HTMLElement&&e.target.closest('input,textarea,select,button,[contenteditable],dialog[open]'));
  };
  private wheelNavigation=(e:WheelEvent)=>{
    if(!this.navigation)return;
    e.preventDefault();this.navigation.wheelZoom(e.deltaY,this.pointerLocation(e));
  };
  private updateView(immediate=false,backing?:readonly number[]){
    if(!this.view||!this.renderer||this.hiddenDraft)return;
    const size=backing??(this.renderer as unknown as {backend:{viewTransform?:Float32Array}}).backend.viewTransform??[this.canvas.width,this.canvas.height];
    this.renderer.setViewTransform(this.view.uniform(size[0]!,size[1]!));
    this.viewNotificationPending=!immediate;
    if(!immediate)this.requestFrame();
    // The compositor responds to every gesture. Regenerate guide paths and
    // other DOM overlays only once for the pose actually being presented.
    if(immediate||!this.frameId){
      this.updateViewOverlays();
      if(immediate)this.onStateChanged('view-command');
    }
  }
  private updateViewOverlays(){
    if(this.activeGuide)this.updateGuideOverlay();
    this.ruler.refresh();
    if(this.symmetry.mode!=='off'||this.symmetryOverlay)this.updateSymmetryOverlay();
    if(this.selectionRect)this.updateSelectionOverlay();
    if(!this.editOutlineFrame&&(this.editPointer!==null||this.editGesture?.pointEdit||this.editGesture?.referencePoint))this.updateEditStrokeOutline();
    if(this.movingFrame){this.positionDocumentOverlay(this.movingFrame);this.refreshMovingFrame?.();}
    if(this.artworkPreview)this.positionDocumentOverlay(this.artworkPreview);
    if(this.strokeStylePreview)this.positionDocumentOverlay(this.strokeStylePreview);
    if(this.fillGesturePreview)this.positionDocumentOverlay(this.fillGesturePreview);
    for(const canvas of this.paintCanvases.values())this.positionDocumentOverlay(canvas);
    for(const canvas of this.deferred.overlays)if(canvas.parentElement===this.inputViewport)this.positionDocumentOverlay(canvas);
    if(this.committedFill)this.positionDocumentOverlay(this.committedFill);
    if(this.maskInspection)this.positionDocumentOverlay(this.maskInspection);
    if(this.layerOutline)this.positionDocumentOverlay(this.layerOutline);
  }
  get viewState(){return this.view?.state??null;}
  restoreView(state:SavedCanvasView){this.view?.restore(state);this.updateView(true);}
  documentToScreen(point:Point){return this.view?.screen(point)??point;}
  screenToDocument(point:Point){return this.view?.document(point)??point;}
  get canChangeGeometry(){return !this.busy&&!!this.renderer;}
  get displayDiagnostics(){const r=this.layoutRect();return {document:{width:this.controller.document.root.width,height:this.controller.document.root.height},css:{width:r.width,height:r.height},backing:{width:this.canvas.width,height:this.canvas.height},dpr:window.devicePixelRatio,view:this.viewState};}
  fitView(){if(this.view){this.view.fit();this.updateView(true);}}
  viewAt100(){if(this.view){this.view.setZoom(1);this.updateView(true);}}
  actualPixels(){if(this.view){this.view.setZoom(1/(window.devicePixelRatio||1));this.updateView(true);}}
  panViewBy(dx:number,dy:number){if(this.view){this.view.pan(dx,dy);this.updateView(true);}}
  zoomView(factor:number){if(this.view){this.view.zoomAt(factor,{x:this.view.cssWidth/2,y:this.view.cssHeight/2});this.updateView(true);}}
  resetRotation(){if(this.view){this.view.setRotation(0);this.updateView(true);}}
  flipView(axis:'x'|'y'){if(this.view){this.view.toggleFlip(axis);this.updateView(true);}}
  setViewZoom(zoom:number,notify=true){if(this.view){this.view.setZoom(zoom);this.updateView(notify);}}
  setRotationSnap(enabled:boolean){this.rotationSnap=enabled;if(this.navigation)this.navigation.snapRotation=enabled;}
  setViewRotation(angle:number,notify=true){if(this.view){this.view.setRotation(angle);this.updateView(notify);}}
  /** BRU-010: settings are snapshotted when a stroke starts. */
  /** Document-pixel selection, independent of canvas zoom and angle. */
  get selectionDimensions(){return this.controller.document.root;}
  get selectedRectangle(){return this.selectionRect;}
  setSelectionVisible(show:boolean){this.selectionVisible=show;this.updateSelectionOverlay();}
  get selectionIsVisible(){return this.selectionVisible;}
  get selectingRectangle(){return this.selectionMode;}
  setSelectionMode(enabled:boolean){
    if(this.editGesture?.continuous)this.setCanvasEditGesture(null);
    if(this.inputActive)return;
    // Most tools turn the rectangle tool off on entry. Rewriting an empty
    // selection also repaints the mask panel and posts a persistence job.
    // A saved rectangle still needs the callback to materialise its mask.
    if(!enabled&&!this.selectionMode&&!this.selectionRect&&!this.selectionMask())return;
    this.selectionMode=enabled;this.onSelectionChanged();
  }
  clearRectangleSelection(){
    if(this.inputActive)return;
    this.selectionRect=null;this.selectionMode=false;this.selectionAnchor=null;
    this.selectionPointer=null;this.updateSelectionOverlay();this.onSelectionChanged();
  }
  restoreRectangleSelection(selection:SelectionRect|null){
    if(this.inputActive)return;
    this.selectionMode=false;this.selectionAnchor=null;this.selectionPointer=null;
    const root=this.controller.document.root;
    const next=selection?clampSelectionRect(selection,root.width,root.height):null;
    this.selectionRect=next&&next.width>0&&next.height>0?next:null;
    this.updateSelectionOverlay();this.onSelectionChanged();
  }
  private updateSelectionOverlay(){
    let overlay=this.inputViewport.querySelector<SVGSVGElement>('.illustro-selection-overlay');
    const rectangle=this.selectionRect,v=this.view;
    if(!rectangle||!v||!this.selectionVisible){if(overlay)overlay.style.display='none';return;}
    if(!overlay){
      overlay=document.createElementNS('http://www.w3.org/2000/svg','svg');
      overlay.classList.add('illustro-selection-overlay');overlay.setAttribute('aria-hidden','true');
      overlay.style.cssText='position:absolute;inset:0;width:100%;height:100%;pointer-events:none;overflow:hidden;z-index:4';
      const polygon=document.createElementNS('http://www.w3.org/2000/svg','polygon');
      polygon.setAttribute('stroke','#43bfea');polygon.setAttribute('stroke-width','1.5');
      polygon.setAttribute('stroke-dasharray','7 4');polygon.setAttribute('fill','#43bfea');
      polygon.setAttribute('fill-opacity','0.08');overlay.append(polygon);
      this.inputViewport.append(overlay);
    }
    overlay.style.display='block';
    const points=[
      {x:rectangle.x,y:rectangle.y},
      {x:rectangle.x+rectangle.width,y:rectangle.y},
      {x:rectangle.x+rectangle.width,y:rectangle.y+rectangle.height},
      {x:rectangle.x,y:rectangle.y+rectangle.height}
    ].map(p=>v.screen(p));
    overlay.firstElementChild!.setAttribute('points',points.map(p=>p.x+','+p.y).join(' '));
  }
  setSymmetry(settings:SymmetrySettings){
    this.symmetry=settings;
    this.updateSymmetryOverlay();
  }
  private clearSymmetryCursor=()=>{
    this.symmetryAnchor=null;
    this.showSymmetryCursors();
  };
  private updateSymmetryOverlay(){
    const settings=this.pointer!==null?this.strokeSymmetry:this.symmetry,v=this.view;
    if(!v||!settings||settings.mode==='off'){
      this.symmetryOverlay?.remove();this.symmetryOverlay=null;
      return;
    }
    if(!this.symmetryOverlay){
      const overlay=document.createElementNS('http://www.w3.org/2000/svg','svg');
      overlay.setAttribute('aria-hidden','true');
      overlay.style.cssText='position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:3';
      this.inputViewport.append(overlay);this.symmetryOverlay=overlay;
    }
    const axes=document.createElementNS('http://www.w3.org/2000/svg','g');
    axes.setAttribute('stroke','#a369db');axes.setAttribute('stroke-dasharray','5 5');
    const center=v.screen(settings),length=Math.hypot(v.cssWidth,v.cssHeight)+Math.hypot(center.x,center.y);
    const count=settings.mode==='mirror'?1:settings.count;
    for(let i=0;i<count;i++){
      const angle=settings.angle*Math.PI/180+i*2*Math.PI/count;
      const scale=length/Math.max(v.zoom,.001),dx=Math.cos(angle)*scale,dy=Math.sin(angle)*scale;
      const from=settings.mode==='mirror'?v.screen({x:settings.x-dx,y:settings.y-dy}):center;
      const to=v.screen({x:settings.x+dx,y:settings.y+dy});
      const line=document.createElementNS('http://www.w3.org/2000/svg','line');
      line.setAttribute('x1',String(from.x));line.setAttribute('y1',String(from.y));
      line.setAttribute('x2',String(to.x));line.setAttribute('y2',String(to.y));
      axes.append(line);
    }
    const cursors=document.createElementNS('http://www.w3.org/2000/svg','g');
    cursors.setAttribute('fill','none');cursors.setAttribute('stroke','#b16bea');
    for(const _copy of symmetryCopies(settings)){
      const cursor=document.createElementNS('http://www.w3.org/2000/svg','circle');
      cursor.setAttribute('r','4');cursors.append(cursor);
    }
    this.symmetryOverlay.replaceChildren(axes,cursors);this.showSymmetryCursors();
  }
  private showSymmetryCursors(){
    const group=this.symmetryOverlay?.lastElementChild,v=this.view,point=this.symmetryAnchor;
    const settings=this.pointer!==null?this.strokeSymmetry:this.symmetry;
    if(!group||!v||!settings)return;
    group.setAttribute('visibility',point?'visible':'hidden');
    if(!point)return;
    symmetryCopies(settings).forEach((copy,index)=>{
      const cursor=group.children[index],p=v.screen(symmetryPoint(point,settings,copy));
      if(cursor){cursor.setAttribute('cx',String(p.x));cursor.setAttribute('cy',String(p.y));}
    });
  }
  private trackSymmetryCursor(event:PointerEvent){
    if(!this.symmetryOverlay||!this.view)return;
    this.symmetryAnchor=event.shiftKey&&this.pointer===null||this.editPointer!==null||
      event.pointerType==='touch'&&event.pointerId!==this.pointer?null:this.sample(event);
    if(!this.symmetryFrame)this.symmetryFrame=requestAnimationFrame(()=>{
      this.symmetryFrame=0;this.showSymmetryCursors();
    });
  }
  /** Lightweight on-canvas guide for symmetric copies, updated once per frame.
   * The brush runtime still determines final pressure and pixel blending. */
  private queueSymmetryStrokePreview(){
    if(this.symmetryStrokeFrame)return;
    this.symmetryStrokeFrame=requestAnimationFrame(()=>{
      this.symmetryStrokeFrame=0;
      if(!this.disposed)this.drawSymmetryStrokePreview();
    });
  }
  private drawSymmetryStrokePreview(){
    const settings=this.strokeSymmetry,v=this.view;
    if(!settings||!v||this.symmetryStrokePoints.length<2){
      this.symmetryStrokeOverlay?.remove();this.symmetryStrokeOverlay=null;return;
    }
    const svgNS='http://www.w3.org/2000/svg';
    const overlay=this.symmetryStrokeOverlay??document.createElementNS(svgNS,'svg');
    if(!this.symmetryStrokeOverlay){
      overlay.setAttribute('aria-hidden','true');
      overlay.style.cssText='position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:4';
      this.inputViewport.append(overlay);this.symmetryStrokeOverlay=overlay;
    }
    const paths=symmetryStrokePreview(this.symmetryStrokePoints,settings).map(copy=>{
      const path=document.createElementNS(svgNS,'path');
      const points=copy.map(point=>v.screen(point));
      path.setAttribute('d',points.map((p,i)=>(i?'L':'M')+p.x+' '+p.y).join(' '));
      path.setAttribute('fill','none');
      path.setAttribute('stroke','#55b1fb');
      path.setAttribute('stroke-opacity','.6');
      path.setAttribute('stroke-width','2');
      path.setAttribute('stroke-dasharray','4 3');
      path.setAttribute('stroke-linecap','round');
      return path;
    });
    overlay.replaceChildren(...paths);
  }
  private clearSymmetryStrokePreview(){
    if(this.symmetryStrokeFrame){cancelAnimationFrame(this.symmetryStrokeFrame);this.symmetryStrokeFrame=0;}
    this.symmetryStrokePoints=[];
    this.symmetryStrokeOverlay?.remove();this.symmetryStrokeOverlay=null;
  }
  private async copySymmetricStroke(record:StrokeRecord,settings:SymmetrySettings):Promise<readonly StrokeRecord[]>{
    try{return await buildSymmetricStrokes(record,settings);}
    catch(error){
      this.status('対称の反映先を計算できませんでした。手元の一筆を反映します。'+(error instanceof Error?error.message:''));
      return [];
    }
  }
  setGuideSettings(settings:GuideSettings){this.guideSettings=normalizeGuideSettings(settings);this.updateGuideOverlay();}
  setCommonStabilization(strength:number){if(Number.isFinite(strength))this.commonStabilization=Math.min(1,Math.max(0,strength));}
  setPressureCalibration(midpoint:number){if(Number.isFinite(midpoint))this.pressureCalibrationMidpoint=Math.min(1,Math.max(0,midpoint));}
  private updateGuideOverlay(){
    let overlay=this.inputViewport.querySelector<SVGSVGElement>('.illustro-straight-guide');
    const guide=this.activeGuide,v=this.view;
    if(!guide||!v||guide.ellipse){if(overlay)overlay.style.display='none';return;}
    if(!overlay){
      overlay=document.createElementNS('http://www.w3.org/2000/svg','svg');
      overlay.classList.add('illustro-straight-guide');overlay.setAttribute('aria-hidden','true');
      overlay.style.cssText='position:absolute;inset:0;width:100%;height:100%;pointer-events:none;overflow:hidden;z-index:3';
      const line=document.createElementNS('http://www.w3.org/2000/svg','line');
      line.setAttribute('stroke','#42b9e8');line.setAttribute('stroke-width','1');
      line.setAttribute('stroke-dasharray','8 5');line.setAttribute('opacity','0.85');
      overlay.append(line);this.inputViewport.append(overlay);
    }
    overlay.style.display='block';
    overlay.style.opacity=String(this.ruler.guides[0]?.opacity??.55);
    overlay.firstElementChild?.setAttribute('stroke',this.ruler.guides[0]?.color??'#359ace');
    const length=Math.max(v.cssWidth,v.cssHeight)*2/Math.max(v.zoom,0.001);
    const dx=Math.cos(guide.angle)*length,dy=Math.sin(guide.angle)*length;
    const x=guide.origin.x+(this.wrapOrigin?.x??0),y=guide.origin.y+(this.wrapOrigin?.y??0);
    const start=v.screen({x:x-dx,y:y-dy}),end=v.screen({x:x+dx,y:y+dy});
    const line=overlay.firstElementChild!;
    let ellipse=overlay.querySelector('polyline');
    if(guide.ellipse){
      if(!ellipse){
        ellipse=document.createElementNS('http://www.w3.org/2000/svg','polyline');
        ellipse.setAttribute('stroke','#42b9e8');ellipse.setAttribute('stroke-dasharray','8 5');ellipse.setAttribute('fill','none');overlay.append(ellipse);
      }
      const {rx,ry}=guide.ellipse,c=Math.cos(guide.angle),s=Math.sin(guide.angle);
      ellipse.setAttribute('points',Array.from({length:97},(_,i)=>{
        const theta=i*Math.PI/48,u=Math.cos(theta)*rx,w=Math.sin(theta)*ry,p=v.screen({x:x+u*c-w*s,y:y+u*s+w*c});
        return p.x+','+p.y;
      }).join(' '));
    }else ellipse?.remove();
    if(guide.ellipse)line.setAttribute('visibility','hidden');else line.removeAttribute('visibility');
    line.setAttribute('x1',String(start.x));line.setAttribute('y1',String(start.y));
    line.setAttribute('x2',String(end.x));line.setAttribute('y2',String(end.y));
  }
  setSeamless(enabled:boolean,repeatRadius=this.view?.repeatRadius??0){
    if(!this.view)return;
    if(this.pointer===null){this.view.seamless=enabled;this.view.repeatRadius=repeatRadius;}
    this.updateView(true);
  }
  setReferencePattern(enabled:boolean){if(this.view){this.view.reference=enabled;this.updateView(true);}}
  // Keep native pressure, tilt and time. Only record the document position
  // when input actually waits, since pan / zoom may change before replay.
  private recorded=new WeakMap<PointerEvent,{point:Point;zoom:number;samples?:PointerEvent[]}>();
  private rememberContact(e:PointerEvent){
    const rect=this.layoutRect(),view=this.view!;
    const samples=e.getCoalescedEvents?.()??[];
    for(const sample of samples)this.recorded.set(sample,{point:view.document(this.pointerLocation(sample,rect)),zoom:view.zoom});
    this.recorded.set(e,{point:view.document(this.pointerLocation(e,rect)),zoom:view.zoom,samples});
  }
  private inputDocumentPoint(e:PointerEvent,rect?:DOMRect){
    if(this.deferred.replaying){
      const recorded=this.recorded.get(e);
      if(recorded)return recorded.point;
    }
    return this.screenToDocument(this.pointerLocation(e,rect));
  }
  private sample(e:PointerEvent,rect=this.layoutRect(),remember=false):Sample{
    const d=this.inputDocumentPoint(e,rect);
    const raw={x:d.x-(this.wrapOrigin?.x??0),y:d.y-(this.wrapOrigin?.y??0)};
    const p=snapToStraightGuide(raw,this.activeGuide);
    const sensors=nativeBrushSensors(e),range=this.pressureRange;
    const pressure=sensors.pressure;
    const mapped=pressure!==undefined&&pressure>0?range.fixed??Math.max(0,Math.min(1,(pressure-range.minimum)/(range.maximum-range.minimum))):pressure;
    const sample={x:p.x,y:p.y,t:e.timeStamp,...sensors,...(mapped===undefined?{}:{pressure:mapped})};
    if(remember&&this.multiAxis){
      const trace=this.multiAxis.raw;
      if(trace.length>=8192)this.multiAxis.raw=trace.filter((_,i)=>i%2===0||i===trace.length-1);
      this.multiAxis.raw.push({...sample,...raw});
    }
    return sample;
  }
  private layerPick:((ids:readonly LayerId[])=>void)|null=null;
  onLayerPickShortcut:(point:Point)=>void=()=>{};
  private layerPickHold:{pointer:number;position:Point;timer:number}|null=null;
  private cancelLayerPickHold(){
    if(!this.layerPickHold)return;
    window.clearTimeout(this.layerPickHold.timer);
    this.layerPickHold=null;
  }
  pickLayerAt(point:Point){
    const receive=this.layerPick;
    this.layerPick=null;
    if(receive)void this.findLayersAt(point,receive);
  }
  setLayerPick(callback:((ids:readonly LayerId[])=>void)|null){this.layerPick=callback;}
  private async findLayersAt(point:Point,receive:(ids:readonly LayerId[])=>void){
    const root=this.controller.document.root,revision=this.controller.document.head,solo=this.inspectedLayer;
    const x=Math.floor(point.x),y=Math.floor(point.y);
    if(x<0||y<0||x>=root.width||y>=root.height){receive([]);return;}
    const layers=[...this.controller.layers].reverse().filter(layer=>layer.opacity>0&&(solo?layer.id===solo.id:root.isLayerVisible(layer.id))).map(layer=>({
      key:layer.surface.descriptor.surfaceId,id:layer.id,white:layer.baseColor==='white',
    }));
    const host=this.renderer as unknown as {call:(name:string,args:unknown)=>Promise<LayerId[]>}|null;
    if(!host){receive([]);return;}
    try{
      const hits=await host.call('layerHits',{x,y,layers});
      if(!this.disposed&&this.controller.document.head===revision)receive(hits);
      else receive([]);
    }catch(error){
      receive([]);
      if(!this.disposed&&this.controller.document.head===revision)this.status('重なっているレイヤーを取得できませんでした。'+(error instanceof Error?error.message:''));
    }
  }
  get maskBrushOpacity(){return this.preset?.opacity??1;}
  setMaskInspection(mask?:LayerMask,mode:'grayscale'|'red'='grayscale'){
    if(!mask){
      this.maskInspection?.remove();
      this.maskInspection=null;
      return;
    }
    const {width,height}=this.controller.document.root;
    const canvas=this.maskInspection??document.createElement('canvas');
    canvas.setAttribute('aria-hidden','true');
    const scale=Math.min(1,512/Math.max(width,height));
    canvas.width=Math.max(1,Math.round(width*scale));canvas.height=Math.max(1,Math.round(height*scale));
    canvas.style.cssText='position:absolute;left:0;top:0;pointer-events:none;z-index:3;transform-origin:0 0';
    canvas.style.width=width+'px';canvas.style.height=height+'px';
    drawMaskPreview(canvas,mask,width,height,mode);
    if(!this.maskInspection)this.inputViewport.append(canvas);
    this.maskInspection=canvas;
    this.positionDocumentOverlay(canvas);
  }
  /** A safe replacement overlay hides the original raster only while shown. */
  showArtworkPreview(image:ImageData|null,isolated=false,replacementLayerId:LayerId|null=null,replacementOpacity=1){
    const hadPreview=!!this.artworkPreview;
    if(!image){
      this.artworkPreview?.remove();this.artworkPreview=null;
      this.setArtworkPreviewReplacement(null);
      if(hadPreview)this.onStateChanged();
      return;
    }
    const root=this.controller.document.root;
    const replacement=!isolated&&replacementLayerId&&root.hasLayer(replacementLayerId)&&
      this.controller.selectedLayer.id===replacementLayerId&&!this.inspectedLayer&&
      Number.isFinite(replacementOpacity)&&replacementOpacity>0&&replacementOpacity<=1
      ?replacementLayerId:null;
    const {width,height}=root;
    const previous=this.artworkPreview;
    // A size change clears a canvas. Prepare the replacement off-screen first.
    const canvas=previous&&previous.width===image.width&&previous.height===image.height?previous:document.createElement('canvas');
    if(canvas.width!==image.width)canvas.width=image.width;
    if(canvas.height!==image.height)canvas.height=image.height;
    if(canvas!==previous)canvas.className='illustro-artwork-preview';
    canvas.setAttribute('aria-hidden','true');
    canvas.style.cssText='position:absolute;left:0;top:0;pointer-events:none;z-index:3;transform-origin:0 0;'+
      (isolated?'opacity:1;background:repeating-conic-gradient(#e5e5e5 0% 25%,#fff 0% 50%) 50% / 16px 16px':replacement?'opacity:'+replacementOpacity:'opacity:.78');
    canvas.style.width=width+'px';canvas.style.height=height+'px';
    const context=canvas.getContext('2d');if(!context)return;
    context.putImageData(image,0,0);
    canvas.style.backgroundColor='transparent';this.positionDocumentOverlay(canvas);
    canvas.style.display=this.movingFrame?'none':'';
    if(canvas!==previous){this.inputViewport.append(canvas);previous?.remove();}
    this.artworkPreview=canvas;
    this.setArtworkPreviewReplacement(replacement);
    if(!hadPreview)this.onStateChanged();
  }
  // The global canvas rule stretches unspecified sizes to the whole viewport.
  // These overlays use document pixels; only the view transform may scale them.
  private sizeDocumentPatch(canvas:HTMLCanvasElement){
    canvas.style.width=canvas.width+'px';
    canvas.style.height=canvas.height+'px';
    canvas.style.aspectRatio='auto';
    canvas.style.maxWidth='none';
    canvas.style.maxHeight='none';
  }
  // A committed opaque top-layer fill can be presented exactly while the
  // drawing worker updates its textures. Discard on success *or* failure.
  presentCommittedFill(runs:Uint32Array,color:string){
    const root=this.controller.document.root,layer=this.controller.selectedLayer;
    const view=(this.renderer as any)?.backend?.viewTransform;
    if(!view||view[12]>.5||view[14]>.5||this.view?.seamless||this.layerCompPreview||this.layerBlendPreview||
      this.structurePreview||this.inspectedLayer||this.artworkPreview||layer.opacity!==1||layer.blend||
      layer.vectorMask?.enabled||root.clippingSource(layer.id)||root.groupsForLayer(layer.id).length||
      !root.isLayerVisible(layer.id)||root.rootLayerIds.at(-1)!==layer.id||!runs.length||runs.length>100000)return;
    let l=root.width,t=root.height,r=0,b=0;
    for(let i=0;i<runs.length;i+=5){
      if(runs[i+4]!==255)return;
      l=Math.min(l,runs[i]!);t=Math.min(t,runs[i+1]!);
      r=Math.max(r,runs[i]!+runs[i+2]!);b=Math.max(b,runs[i+1]!+runs[i+3]!);
    }
    // A single, proven opaque rectangle requires one colour sample.
    // Stretching that sample is exact even for a full-size 4K document.
    const solid=runs.length===5;
    if(!solid&&(r-l)*(b-t)>6_000_000)return;
    const canvas=document.createElement('canvas');
    canvas.width=solid?1:r-l;canvas.height=solid?1:b-t;
    canvas.setAttribute('aria-hidden','true');
    canvas.style.cssText='background:transparent;position:absolute;left:0;top:0;pointer-events:none;z-index:3;transform-origin:0 0;';
    this.sizeDocumentPatch(canvas);
    canvas.dataset.docX=String(l);canvas.dataset.docY=String(t);
    const ctx=canvas.getContext('2d');if(!ctx)return;
    ctx.fillStyle=color;
    if(solid){
      canvas.style.width=(r-l)+'px';canvas.style.height=(b-t)+'px';
      ctx.fillRect(0,0,1,1);
    }else for(let i=0;i<runs.length;i+=5)ctx.fillRect(runs[i]!-l,runs[i+1]!-t,runs[i+2]!,runs[i+3]!);
    this.positionDocumentOverlay(canvas);
    this.committedFill=canvas;this.inputViewport.append(canvas);
    if(performance.getEntriesByName('illustro-profile').length){
      performance.mark('fill-visible-layer');
      requestAnimationFrame(()=>requestAnimationFrame(()=>{if(canvas.isConnected)performance.mark('fill-visible-frames');}));
    }
  }
  retireCommittedFill(){this.committedFill?.remove();this.committedFill=null;}
  showStrokeStylePreview(image:ImageData|null){
    if(!image){this.strokeStylePreview?.remove();this.strokeStylePreview=null;return;}
    const {width,height}=this.controller.document.root;
    const previous=this.strokeStylePreview,canvas=previous&&previous.width===image.width&&previous.height===image.height?previous:document.createElement('canvas');
    if(canvas.width!==image.width)canvas.width=image.width;if(canvas.height!==image.height)canvas.height=image.height;
    canvas.style.cssText='background:transparent;position:absolute;left:0;top:0;pointer-events:none;z-index:3;transform-origin:0 0;background:repeating-conic-gradient(#e5e5e5 0% 25%,#fff 0% 50%) 50% / 16px 16px';
    canvas.style.width=width+'px';canvas.style.height=height+'px';canvas.setAttribute('aria-hidden','true');
    const context=canvas.getContext('2d');if(!context)return;context.putImageData(image,0,0);this.positionDocumentOverlay(canvas);
    if(canvas!==previous){this.inputViewport.append(canvas);previous?.remove();}this.strokeStylePreview=canvas;
  }
  /** Temporary fill-region guide. Never hides an artwork layer or changes its pixels. */
  showFillGesturePreview(image:ImageData|null,region?:Readonly<{x:number;y:number;width:number;height:number}>){
    if(!image){this.fillGesturePreview?.remove();this.fillGesturePreview=null;return;}
    const canvas=this.fillGesturePreview??document.createElement('canvas');
    if(canvas.width!==image.width)canvas.width=image.width;
    if(canvas.height!==image.height)canvas.height=image.height;
    const {width,height}=this.controller.document.root;
    canvas.setAttribute('aria-hidden','true');
    canvas.style.cssText='background:transparent;position:absolute;left:0;top:0;pointer-events:none;z-index:3;transform-origin:0 0;';
    canvas.style.width=(region?.width??width)+'px';canvas.style.height=(region?.height??height)+'px';
    canvas.dataset.docX=String(region?.x??0);canvas.dataset.docY=String(region?.y??0);
    canvas.getContext('2d')?.putImageData(image,0,0);
    if(!this.fillGesturePreview)this.inputViewport.append(canvas);
    this.fillGesturePreview=canvas;this.positionDocumentOverlay(canvas);
  }
  private setArtworkPreviewReplacement(layerId:LayerId|null){
    if(this.artworkPreviewReplacementId===layerId)return;
    this.artworkPreviewReplacementId=layerId;
    // Style-only update: never alter layer data, GPU tiles, revision or history.
    this.syncLayerStyles();
  }
  private positionDocumentOverlay(overlay:HTMLElement){
    if(!this.view)return;
    const ox=Number(overlay.dataset.docX??0),oy=Number(overlay.dataset.docY??0);
    const origin=this.view.screen({x:ox,y:oy}),x=this.view.screen({x:ox+1,y:oy}),y=this.view.screen({x:ox,y:oy+1});
    overlay.style.transform='matrix('+[x.x-origin.x,x.y-origin.y,y.x-origin.x,y.y-origin.y,origin.x,origin.y].join(',')+')';
  }
  async layerThumbnail(id:LayerId){
    const root=this.controller.document.root;
    const renderer=this.renderer,host=renderer as unknown as {call:(name:string,args:unknown)=>Promise<{
      data:Uint8ClampedArray|null;bounds:readonly [number,number,number,number]|null;
    }|null>}|null;
    if(!host||!root.hasLayer(id))return null;
    const layer=root.getLayer(id);
    // A new empty raster has no worker pixels to sample. Never infer this for
    // generated, linked, white, masked, styled or deformed content.
    if(!layer.surface.tiles.size&&!layer.baseColor&&!layer.editable&&!layer.imageLink&&
      !layer.vectorMask&&!layer.deformation&&!layer.blend&&!layer.fillInk)return {data:null,bounds:null};
    if(!layer.vectorMask&&!layer.baseColor&&!layer.surface.hasMutations()&&
       typeof OffscreenCanvas!=='undefined'&&layer.surface.tiles.size>1){
      const plane=this.controller.document.resolvedPlane(id);
      if(plane){
        const valid=()=>!this.disposed&&!this.deferBackground&&this.controller.document.root===root&&this.renderer===renderer;
        const result=await resolvedThumbnail(plane,root.width,root.height,valid);
        if(result!==undefined||!valid())return result??null;
      }
    }
    return host.call('layerThumbnail',{surfaceKey:layer.surface.descriptor.surfaceId,white:layer.baseColor==='white'});
  }
  async showLayerOutline(id:LayerId|null){
    const sequence=++this.layerOutlineSequence;
    this.layerOutline?.remove();
    this.layerOutline=null;
    const document=this.controller.document,root=document.root,revision=document.head;
    const host=this.renderer as unknown as {call:(name:string,args:unknown)=>Promise<{data:Uint8ClampedArray;width:number;height:number}|null>}|null;
    if(!id||!host||!root.hasLayer(id))return;
    try{
      const surfaceKey=root.getLayer(id).surface.descriptor.surfaceId;
      const result=await host.call('layerOutline',{surfaceKey});
      if(!result||this.disposed||sequence!==this.layerOutlineSequence||document!==this.controller.document||document.head!==revision)return;
      const canvas=this.inputViewport.ownerDocument.createElement('canvas');
      canvas.setAttribute('aria-hidden','true');
      canvas.width=result.width;canvas.height=result.height;
      canvas.getContext('2d')?.putImageData(new ImageData(new Uint8ClampedArray(result.data),result.width,result.height),0,0);
      canvas.style.cssText='position:absolute;left:0;top:0;pointer-events:none;z-index:4;transform-origin:0 0;filter:drop-shadow(0 0 1px #083c53)';
      canvas.style.width=root.width+'px';canvas.style.height=root.height+'px';
      this.inputViewport.append(canvas);
      this.layerOutline=canvas;
      this.positionDocumentOverlay(canvas);
    }catch{
      if(sequence===this.layerOutlineSequence&&!this.disposed)this.status('このレイヤーの輪郭を取得できませんでした。');
    }
  }
  private touchOutline:readonly Point[]|undefined;
  private readonly snapGlow=new SnapGlow();
  private standingGuide?:{points:Point[];corners:Point[]}|undefined;
  // The highlighted outline has an expensive blur. On pure translations
  // keep its geometry (including the rotation leader) on the compositor.
  private translateGuide(node:SVGSVGElement,points:Point[],corners:Point[]|undefined,enabled:boolean){
    const previous=this.standingGuide;
    if(enabled&&previous&&corners&&points.length===previous.points.length&&corners.length===previous.corners.length){
      const dx=points[0]!.x-previous.points[0]!.x,dy=points[0]!.y-previous.points[0]!.y;
      const shifted=(p:Point,q:Point)=>Math.abs(p.x-q.x-dx)<1e-5&&Math.abs(p.y-q.y-dy)<1e-5;
      if(points.every((p,i)=>shifted(p,previous.points[i]!))&&corners.every((p,i)=>shifted(p,previous.corners[i]!))){
        node.style.transform='translate3d('+dx+'px,'+dy+'px,0)';
        return true;
      }
    }
    const visible=!!(enabled&&corners&&points.length&&points.every(p=>Math.abs(p.x)<4096&&Math.abs(p.y)<4096));
    this.standingGuide=visible?{points,corners:corners!}:undefined;
    if(node.style.transform)node.style.transform='';
    if(visible!==!!previous){
      node.style.overflow=visible?'visible':'hidden';
      node.style.willChange=visible?'transform':'';
    }
    return false;
  }
  setCanvasEditGesture(gesture:CanvasEditGesture|null){
    this.touchOutline=undefined;
    this.showFillGesturePreview(null);
    this.clearCanvasEditGestureStroke();
    const previous=this.editGesture;this.editGesture=gesture;
    if(previous!==gesture)previous?.end?.();
    if(gesture?.pointEdit||gesture?.referencePoint)this.updateEditStrokeOutline();
    return ()=>{if(this.editGesture===gesture)this.setCanvasEditGesture(null);};
  }
  showCanvasEditTrace(visible:boolean){
    this.editTraceVisible=visible;
    this.snapGlow.visibility(visible);
    if(this.editStrokeOutline)this.editStrokeOutline.style.visibility=visible?'visible':'hidden';
  }
  private clearCanvasEditGestureStroke(notify=true){
    const interrupted=this.editPointer!==null;
    if(this.editOutlineFrame){cancelAnimationFrame(this.editOutlineFrame);this.editOutlineFrame=0;}
    this.editPointer=null;
    this.editPointIndex=null;this.grabOffset=undefined;
    this.editPointerType='';
    this.editPoints=[];
    this.editSamples=[];
    this.standingGuide=undefined;this.meshGuide=undefined;
    this.snapGlow.dispose();
    this.editStrokeOutline?.remove();
    this.editStrokeOutline=null;
    this.editTraceVisible=true;
    if(this.paintInput){
      this.paintInput=null;this.lastContact=null;
      this.activeGuide=null;this.straightOrigin=null;this.multiAxis=null;
      this.updateGuideOverlay();
    }
    if(notify&&interrupted){this.showFillGesturePreview(null);this.editGesture?.cancel?.();}
  }
  private appendEditPoint(event:PointerEvent,rect=this.layoutRect()){
    if(!this.view)return;
    if(this.paintInput){
      const point=this.sample(event,rect,event.type!=='pointerup');
      const last=this.lastContact;
      if(event.type==='pointerup'){
        this.editPoints.push(...this.paintInput({...point,phase:'release'}));
        return;
      }
      if(last&&last.x===point.x&&last.y===point.y&&point.pressure===last.pressure&&point.t===last.t)return;
      const contact={...point,t:Math.max(point.t,last?.t??point.t),
        ...(event.pointerType==='pen'&&event.pressure<=0?{pressure:last?.pressure??.05}:{})};
      this.editPoints.push(...this.paintInput(contact));
      this.lastContact=contact;
      return;
    }
    const {x,y}=this.view.document(this.pointerLocation(event,rect));
    const pressure=event.pointerType==='pen'?(event.pressure||this.editPoints.at(-1)?.pressure||.5):1;
    // Handles depend on the press and the current endpoint only. Paths and
    // brushes retain the complete sample stream, including pressure changes.
    if(this.editGesture?.pointEdit){
      const edit=this.editGesture.pointEdit,index=this.editPointIndex;
      let p:Point={x,y};
      if(index!==null&&index>=0&&edit.anchor){
        if(!this.grabOffset){
          p=edit.points[index]!;
          this.grabOffset={x:p.x-x,y:p.y-y};
        }else{
          p={x:x+this.grabOffset.x,y:y+this.grabOffset.y};
          if(event.type!=='pointerup'&&edit.project)p=edit.project(p);
        }
      }
      this.editPoints[this.editPoints.length?1:0]={x:p.x,y:p.y,pressure,t:event.timeStamp};
      return;
    }
    const last=this.editPoints.at(-1);
    if(!last||Math.hypot(x-last.x,y-last.y)>=.5){
      this.editPoints.push({x,y,pressure,t:event.timeStamp});
      if(this.editGesture?.completeSamples||this.editGesture?.updateSamples)this.editSamples.push(this.sample(event,rect));
    }

  }
  private requestEditStrokeOutline(){
    const edit=this.editGesture?.pointEdit,index=this.editPointIndex;
    if(edit?.immediatePreview&&index!==null&&index>=0&&!this.disposed){
      const point=this.editPoints.at(-1);
      if(point)edit.preview?.(index,{x:point.x,y:point.y});
    }
    // Coalesce high-frequency pen/touch events into one SVG update per frame.
    if(this.editOutlineFrame)return;
    this.editOutlineFrame=requestAnimationFrame(()=>{
      this.editOutlineFrame=0;
      if(!this.disposed)this.updateEditStrokeOutline();
    });
  }
  private updateEditStrokeOutline(){
    const gesture=this.editGesture,v=this.view;
    if(gesture?.paintInput){if(this.editPoints.length)gesture.update?.(this.editPoints);return;}
    const source=gesture?.referencePoint?.();
    if(!gesture||!v||(!this.editPoints.length&&!gesture.pointEdit&&!source))return;
    const svg='http://www.w3.org/2000/svg';
    if(!this.editStrokeOutline){
      const outline=document.createElementNS(svg,'svg');
      outline.setAttribute('aria-hidden','true');
      outline.style.cssText='position:absolute;inset:0;width:100%;height:100%;pointer-events:none;overflow:hidden;z-index:4';
      outline.style.visibility=this.editTraceVisible?'visible':'hidden';
      outline.append(document.createElementNS(svg,'path'));
      this.inputViewport.append(outline);
      this.editStrokeOutline=outline;
    }
    const path=this.editStrokeOutline.firstElementChild!;
    if(gesture.pointEdit){
      if(!this.editStrokeOutline.dataset.canvasHandles)this.editStrokeOutline.dataset.canvasHandles='true';
      const set=(el:Element,key:string,value:string)=>{
        if(el.getAttribute(key)!==value)el.setAttribute(key,value);
      };
      this.touchOutline=gesture.pointEdit.touch?.flush()??this.touchOutline;
      const first=this.editPoints[0],last=this.editPoints.at(-1),handle=this.editPointIndex;
      const meshKey=gesture.pointEdit.immediatePreview&&handle!==null&&handle>=0&&last&&gesture.pointEdit.edges
        ?[handle,v.cssWidth,v.cssHeight,v.zoom,v.rotation,v.panX,v.panY,v.flipX,v.flipY].join(','):undefined;
      if(meshKey&&this.meshGuide?.key===meshKey){
        this.meshGuide.move(v.screen(last!));
        return;
      }
      const moving=handle===-1&&first&&last;
      const segment=handle===-1&&first&&last&&gesture.pointEdit.segment;
      const geometry=moving&&!segment?gesture.pointEdit.translation?.(last.x-first.x,last.y-first.y):
        handle!==null&&handle>=0&&last?gesture.pointEdit.geometry?.(handle,last):undefined;
      const points=(segment?[first!,last!]:geometry??this.touchOutline??gesture.pointEdit.points).map((p,i)=>v.screen(moving&&!segment&&!geometry?
        {x:p.x+last.x-first.x,y:p.y+last.y-first.y}:!geometry&&i===handle&&last?last:p));
      const links=gesture.pointEdit.links;
      const corners=links?.map(p=>v.screen(moving&&!geometry?{x:p.x+last.x-first.x,y:p.y+last.y-first.y}:p));
      if(this.translateGuide(this.editStrokeOutline,points,corners,!!gesture.pointEdit.translation&&(handle===-1||handle===null))){
        this.snapGlow.sync(this.editStrokeOutline,!!gesture.pointEdit.highlighted);
        if(moving&&geometry)gesture.pointEdit.preview?.(-1,last);
        else if(moving)gesture.pointEdit.translate?.(last.x-first.x,last.y-first.y,false);
        return;
      }
      if(this.editStrokeOutline.childElementCount!==points.length+1){
        const svg='http://www.w3.org/2000/svg';
        this.editStrokeOutline.replaceChildren(path,...points.map(()=>{
          const dot=document.createElementNS(svg,'circle');
          dot.setAttribute('fill','#fff');dot.setAttribute('stroke','#137e9b');
          dot.setAttribute('stroke-width','2');dot.setAttribute('r','6');
          return dot;
        }));
      }
      const edges=segment?undefined:gesture.pointEdit.edges;
      const line=([a,b]:readonly [number,number])=>{
        const start=points[a]!,end=points[b]!;
        return 'M'+start.x+' '+start.y+'L'+end.x+' '+end.y;
      };
      const parts=edges?.map(line);
      const outline=parts?parts.join(' '):points.map(({x,y},i)=>(i?'L':'M')+x+' '+y).join(' ')+(gesture.pointEdit.closed===false?'':' Z');
      const leaders=corners?.map((q,i)=>'M'+q.x+' '+q.y+'L'+points[i]!.x+' '+points[i]!.y).join(' ')??'';
      let guide='';
      if(corners&&points[4]){
        const a=corners[0]!,b=corners[2]!,x=(a.x+b.x)/2,y=(a.y+b.y)/2,rot=points[4];
        const mids=points.slice(0,4).map((p,i)=>({x:(p.x+points[(i+1)%4]!.x)/2,y:(p.y+points[(i+1)%4]!.y)/2}));
        const dist=(p:Point)=>Math.hypot(p.x-rot.x,p.y-rot.y);
        const near=mids.reduce((u,v)=>dist(u)<dist(v)?u:v);
        guide='M'+near.x+' '+near.y+'L'+rot.x+' '+rot.y+'M'+(x-5)+' '+y+'h10M'+x+' '+(y-5)+'v10';
        if(corners.some((q,i)=>Math.hypot(q.x-points[i]!.x,q.y-points[i]!.y)>1)){
          guide+='M'+corners.map(p=>p.x+' '+p.y).join('L')+'Z';
        }
        if(handle!==null&&handle>=0){
          const p=points[handle]!;
          if(p)guide+='M'+(p.x-18)+' '+p.y+'a18 18 0 1 0 36 0a18 18 0 1 0 -36 0';
        }
      }
      set(path,'d',outline+leaders+guide);
      set(path,'fill',gesture.pointEdit.closed===false?'none':'rgba(60,180,220,.12)');
      set(path,'stroke','#43bfea');
      set(path,'stroke-width','2');
      set(path,'stroke-dasharray','5 3');
      for(let i=0;i<points.length;i++){
        const dot=this.editStrokeOutline.children[i+1]!;
        set(dot,'cx',String(points[i]!.x));
        set(dot,'cy',String(points[i]!.y));
        const rotate=!!links&&i===4;
        const accent=gesture.pointEdit.accent;
        const primary=accent==='edges'?i>=5:accent==='corners'&&i<4;
        set(dot,'r',i===this.editPointIndex?'9':rotate?'8':primary?'7':'6');
        set(dot,'stroke',rotate?'#c26222':'#137e9b');
        if(rotate)set(dot,'stroke-dasharray','40 10');else if(dot.hasAttribute('stroke-dasharray'))dot.removeAttribute('stroke-dasharray');
        set(dot,'fill',gesture.pointEdit.fixed?.[i]?'#303640':primary?'#9fe8ff':'#fff');
      }
      this.snapGlow.sync(this.editStrokeOutline,!!gesture.pointEdit.highlighted);
      // Grid connectivity and all other controls are immutable during the
      // drag. Keep the single SVG path and its original dash order, updating
      // just the incident edges and the active circle until the view changes.
      if(meshKey&&parts&&edges&&handle!==null){
        const affected:number[]=[];
        edges.forEach(([a,b],i)=>{if(a===handle||b===handle)affected.push(i);});
        const dot=this.editStrokeOutline.children[handle+1]!;
        this.meshGuide={key:meshKey,move:p=>{
          points[handle]=p;
          for(const i of affected)parts[i]=line(edges[i]!);
          set(path,'d',parts.join(' '));
          set(dot,'cx',String(p.x));set(dot,'cy',String(p.y));
        }};
      }
      // Geometry is rendered separately from the guide, so dragging never
      // modifies the committed artwork or creates history transactions.
      if(this.editPointIndex!==null&&this.editPoints.length){
        const point=this.editPoints.at(-1)!;
        if(segment)segment(first!,last!,false);
        else if(moving&&!geometry)gesture.pointEdit.translate?.(last.x-first.x,last.y-first.y,false);
        else if(!gesture.pointEdit.immediatePreview)gesture.pointEdit.preview?.(this.editPointIndex,{x:point.x,y:point.y});
      }
      return;
    }
    if(source){
      const pos=v.screen(source),ns='http://www.w3.org/2000/svg';
      let mark=this.editStrokeOutline.querySelector('.edit-source-mark');
      if(!mark){
        mark=document.createElementNS(ns,'path');mark.setAttribute('class','edit-source-mark');
        mark.setAttribute('stroke','#28bced');mark.setAttribute('stroke-width','3');
        this.editStrokeOutline.append(mark);
      }
      mark.setAttribute('d',`M${pos.x-9} ${pos.y}h18 M${pos.x} ${pos.y-9}v18`);
    }
    if(gesture.pixelFill){
      const {documentWidth:width,documentHeight:height}=v.state;
      const origin=v.screen({x:0,y:0}),x=v.screen({x:1,y:0}),y=v.screen({x:0,y:1});
      let cells:Set<number>;
      try{cells=pixelStroke(this.editPoints,width,height,25000);}catch{cells=new Set();}
      path.setAttribute('d',[...cells].map(index=>'M'+(index%width)+' '+Math.floor(index/width)+'h1v1h-1Z').join(' '));
      path.setAttribute('shape-rendering','crispEdges');
      path.setAttribute('transform','matrix('+[x.x-origin.x,x.y-origin.y,y.x-origin.x,y.y-origin.y,origin.x,origin.y].join(' ')+')');
      path.setAttribute('fill',gesture.pixelFill());
      path.setAttribute('fill-opacity','.75');
      return;
    }
    const points=this.editPoints.map(p=>v.screen(p));
    if(points.length===1)points.push({x:points[0]!.x+.01,y:points[0]!.y});
    const loop=gesture.fillLoop?.(this.editPoints)??false;
    path.setAttribute('d',points.map(({x,y},i)=>(i?'L':'M')+x+' '+y).join(' ')+(gesture.path?' Z':''));
    path.setAttribute('stroke',loop?'#ff4081':gesture.color);
    path.setAttribute('fill',gesture.path?'rgba(60,180,220,.16)':'none');
    path.setAttribute('stroke-width',String(gesture.path?2:Math.max(2,gesture.width*v.state.zoom)));
    path.setAttribute('stroke-linecap','round');
    path.setAttribute('stroke-linejoin','round');
    path.setAttribute('stroke-opacity',gesture.path?'1':'.48');
    gesture.update?.(this.editPoints);
    gesture.updateSamples?.(this.editSamples);
  }
  private finishCanvasEditGesture(event:PointerEvent){
    if(this.paintInput&&this.multiAxis)this.updateGuideHeading(event,this.layoutRect(),true);
    this.appendEditPoint(event);
    if(!this.editGesture?.holdFill)this.showFillGesturePreview(null);
    const gesture=this.editGesture,points=this.editPoints,index=this.editPointIndex,samples=this.editSamples;
    this.clearCanvasEditGestureStroke(false);
    if(gesture?.pointEdit){
      const finalPoint=points.at(-1);
      if(gesture.pointEdit.anchor&&index!==null&&index>=0&&finalPoint&&points[0]&&
        Math.abs(finalPoint.x-points[0].x)<1e-7&&Math.abs(finalPoint.y-points[0].y)<1e-7)gesture.cancel?.();
      else if(index===-1&&finalPoint&&points[0]&&gesture.pointEdit.segment)gesture.pointEdit.segment(points[0],finalPoint,true);
      else if(index===-1&&finalPoint&&points[0])gesture.pointEdit.translate?.(finalPoint.x-points[0].x,finalPoint.y-points[0].y,true);
      else if(index!==null&&finalPoint)gesture.pointEdit.commit(index,{x:finalPoint.x,y:finalPoint.y});
      if(this.editGesture?.pointEdit)this.updateEditStrokeOutline();
      return;
    }
    if(gesture?.completeSamples)gesture.completeSamples(samples);
    else gesture?.complete(points);
    if(this.editGesture?.referencePoint)this.updateEditStrokeOutline();
  }
  private strokeOptions(e:PointerEvent,preset:FoundationPreset,w:number,h:number){
      const layer=this.controller.selectedLayer;
      const studioInput=this.speedPressure(e)?'speed' as const:true;
      const context={
        ...(this.paintBehind&&preset.blend!=='erase'?{paintBehind:true}:{}),
        ...(this.view!.seamless?{wrapDimensions:[w,h] as const}:{}),
        // Ruler strokes already have a prescribed path. Preserve their existing evaluation.
        ...(!this.activeGuide&&!this.multiAxis?{freehandStabilizationScale:this.recorded.get(e)?.zoom??this.view!.zoom,strongFreehand:true,distanceCorrection:true,studioInput,stabilizationGeometry:'freehand-v2' as const}:{stabilizationGeometry:'adaptive-v2' as const}),
        ...(layer.alphaLocked?{alphaLocked:true}:{}),
        ...(this.pressureCalibrationMidpoint===0.5?{}:{deviceCurve:[[0,0],[0.5,this.pressureCalibrationMidpoint],[1,1]] as const}),
        ...(preset.stabilization.scope==='common'?{commonStabilization:{constant:this.commonStabilization,fast:preset.stabilization.fast,speedMode:preset.stabilization.speedMode,post:preset.stabilization.post}}:{})
      };
      // Color opacity applies to this stroke, not to the stored brush preset.
      // The eraser keeps its own separately configurable opacity.
      const strokePreset=preset.blend==='erase'||this.colorOpacity===1?preset:
        {...preset,opacity:preset.opacity*this.colorOpacity};
      return {context,strokePreset};
  }
  private deferred=new DeferredInk(error=>this.status(String(error)),()=>this.onStateChanged());
  private replacement?:BrushSurface;
  private bridge:AbortController|undefined;
  private bridgeContact(queue:DeferredInk){
    if(!queue.touching||typeof window==='undefined')return;
    // The old viewport has dropped its listeners, the new renderer is
    // awaiting initialization. Continue an admitted contact in this gap.
    const bridge=this.bridge=new AbortController(),options={signal:bridge.signal,capture:true};
    this.abort.signal.addEventListener('abort',()=>bridge.abort(),{...options,once:true});
    window.addEventListener('pointermove',e=>queue.append(e),options);
    window.addEventListener('pointerup',e=>{if(queue.append(e,true))bridge.abort();},options);
    for(const type of ['pointercancel','lostpointercapture'] as const)
      window.addEventListener(type,e=>{if(queue.interrupt(type,e.pointerId))bridge.abort();},options);
    window.addEventListener('blur',()=>{queue.interrupt('blur');bridge.abort();},options);
  }
  get currentSurface():BrushSurface{return this.replacement?.currentSurface??this;}
  // Geometry Undo can recreate the renderer and viewport. Preserve only
  // pending raw input for the same document. A real work switch still
  // disposes the queue. Reproject held events in the new canvas geometry.
  releaseQueuedInput(){
    if(!this.deferred.count&&!this.deferred.navigating)return;
    const queue=this.deferred,prior=this.viewState;
    this.deferred=new DeferredInk(()=>{},()=>{});
    return (next:BrushSurface)=>{
      if(this.controller!==next.controller){queue.dispose();return;}
      next.deferred.dispose();
      next.deferred=queue;
      next.bridgeContact(queue);
      this.replacement=next;
      queue.changeOwner(error=>next.status(String(error)),()=>next.onStateChanged());
      const root=next.controller.document.root;
      if(prior&&prior.documentWidth===root.width&&prior.documentHeight===root.height)next.recorded=this.recorded;
    };
  }
  canReserveInk(publishing:boolean){
    return !this.disposed&&!this.deferred.count&&!this.deferred.transform&&
      !this.editGesture?.pointEdit?.touch?.active()&&!this.ruler.dragging&&
      this.pointer===null&&this.editPointer===null&&!this.finishing&&(publishing||!this.historySyncing);
  }
  get reservedInk(){return !!this.deferred.transform;}
  holdInkForTransform(ready:Promise<boolean>,sample?:((x:number,y:number)=>number)){
    this.deferred.holdTransform(ready,sample);
  }
  private waitingPreview(e:PointerEvent){
    const root=this.controller.document.root,layer=this.controller.selectedLayer,preset=this.preset;
    const plane=this.deferred.transform&&root.rootLayerIds.at(-1)!==layer.id
      ?this.movingFrame?.querySelector<HTMLElement>('[data-ink-surface]'):null;
    const mount=plane&&plane.dataset.inkSurface===layer.surface.descriptor.surfaceId?plane:undefined;
    if(!this.view||!preset||preset.blend!=='normal'||penEraserInput(e,this.barrelErases)||
      this.paintBehind||this.view.seamless||this.view.reference||layer.alphaLocked||layer.opacity!==1||
      layer.blend||layer.vectorMask?.enabled||root.clippingSource(layer.id)||root.groupsForLayer(layer.id).length||
      (!mount&&root.rootLayerIds.at(-1)!==layer.id)||!root.isLayerVisible(layer.id)||root.isLayerContentLocked(layer.id)||
      this.ruler.guides.length||this.activeGuide||this.symmetry.mode!=='off')return;
    const {width,height}=root,mask=this.selectionMask(),{context,strokePreset}=this.strokeOptions(e,preset,width,height);
    const sequence=(this.session as unknown as {seedSequence?:number}).seedSequence;
    if(sequence===undefined)return;
    const builder=new CanonicalBuilder(strokePreset,[0x12345678,sequence+this.deferred.count+1],0,context);
    return this.deferred.preview(e,builder,width,height,mask,this.inputViewport,
      (point,rect)=>this.sample(point,rect),
      canvas=>{
        this.sizeDocumentPatch(canvas);
        if(!mount){this.positionDocumentOverlay(canvas);return;}
        // The moving frame already follows pan/zoom/rotation. Keep this
        // ink in document coordinates, below the stationary upper stack.
        canvas.style.zIndex='4';
        canvas.style.left=canvas.dataset.docX+'px';canvas.style.top=canvas.dataset.docY+'px';
      },mount);
  }
  private maskedCommit:Promise<void>|null=null;
  private switchingFromMove:Promise<boolean>|undefined;
  followHandlesWithInk(activate:()=>void){
    const prior=this.sealHandles();
    if(!prior)return false;
    // Keep the next contact even when the source for the *previous* drag
    // hasn't arrived. Activate its brush only after the move owns a revision.
    const ready=this.deferred.boundary(async()=>{
      if(!await prior||this.disposed)throw Error('移動を確定できませんでした。');
      activate();
      return true;
    });
    this.switchingFromMove=ready;
    this.holdInkForTransform(ready);
    const done=()=>{if(this.switchingFromMove===ready)this.switchingFromMove=undefined;};
    void ready.then(done,error=>{done();if(!this.disposed)this.status(String(error));});
    return true;
  }
  private deferBrushInput(e:PointerEvent,ordered=false,followingMove=false){
    const transform=this.deferred.transform,history=this.historyGate;
    if(!transform&&!history&&!this.deferred.navigating&&(this.inputBarrier||this.historySyncing&&!this.maskedCommit))return;
    const preset=followingMove?null:structuredClone(this.preset),opacity=this.colorOpacity;
    const layer=this.controller.selectedLayerId,gesture=followingMove?null:this.editGesture;
    const preview=ordered&&!this.deferred.navigating&&!history;
    const result=this.deferred.enqueue(e,this.inputViewport,{
      record:event=>{
        const target=this.currentSurface;
        if(target.view)target.rememberContact(event);
      },
      preview:()=>preview?this.waitingPreview(e):undefined,
      prepare:async()=>{
        if(transform&&!await transform.ready)throw Error('変形に失敗したため、保留中の線を適用できませんでした。');
        if(history)await history();
        const target=this.currentSurface;
        if(gesture)await target.settleSubmitted();
        else await target.settlePaint();
        if(ordered){
          await target.maskedCommit;
          if(target.selectionMask())await target.settleSubmitted();
          while(!target.disposed&&!target.handoffFault&&target.strokeLimit()){
            target.watchCapacity();
            await new Promise<void>(resolve=>window.setTimeout(resolve,32));
          }
        }
      },
      replay:(events,reason)=>{
        const target=this.currentSurface;
        if(target.editGesture!==gesture||layer!==target.controller.selectedLayerId)
          throw Error('対象が変わったため、保留中の線を別のレイヤーに描くことはできません。');
        const chosen=target.preset,latestOpacity=target.colorOpacity;
        try{
          if(!followingMove)target.preset=preset;
          target.colorOpacity=opacity;
          for(const event of events){
            if(event.type==='pointerdown')target.beginDrawing(event);
            else if(event.type==='pointerup')target.up(event);
            else target.move(event);
          }
          if(reason&&target.pointer===e.pointerId)target.recoverInterruptedStroke(reason);
        }finally{target.preset=chosen;target.colorOpacity=latestOpacity;}
      }
    });
    if(result==='full'){
      this.handoffRejected++;
      this.status('入力の一時保管がいっぱいです。処理の完了をお待ちください。');
    }
  }
  private earlyHandles:HandlePress|undefined;
  private earlyPositions=new WeakMap<Event,Point>();
  private replayingHandle=false;
  // This queue is only for a requested transform tool. Dispatch directly to
  // its installed handles, never back to a brush or a different document.
  get awaitingHandles(){return !!this.earlyHandles?.valid();}
  get releasedHandles(){return this.awaitingHandles&&!!this.earlyHandles?.released;}
  get hasHandles(){return !!this.editGesture?.pointEdit;}
  // Freeze the input prefix when a save or a history action is requested.
  // A subsequent drag belongs to a different gesture, even during upload.
  sealHandles(beforeContact=false){
    // A Save can split two drags. Its following reservation takes over
    // the live contact in this same task, before either replay can run.
    if(beforeContact&&this.awaitingHandles&&this.earlyHandles?.touching){
      return this.earlyHandles.completed?this.earlyHandles.settled:undefined;
    }
    if(!this.releasedHandles)return;
    const press=this.earlyHandles!;
    this.earlyHandles=undefined;
    return press.settled;
  }
  reserveHandles(valid:()=>boolean,published:()=>Promise<boolean>|undefined,reopen:()=>Promise<unknown>){
    const press=new HandlePress(valid);
    if(this.earlyHandles?.valid())this.earlyHandles.transferContact(press);
    this.earlyHandles=press;
    const detach=()=>{if(this.earlyHandles===press)this.earlyHandles=undefined;};
    const replay=async()=>{
      let applied=false;
      try{
        if(this.disposed||!this.hasHandles||this.inputBarrier||!valid())return;
        let previous:Promise<boolean>|undefined;
        while(press.pending){
          // Continuous affine handles can accept the next pose immediately.
          // Otherwise keep collecting its move/up/cancel through both waits.
          if(previous&&(!this.editGesture?.queueInputWhileBusy?.()||this.hasPendingStrokes)){
            if(!await previous||this.disposed||!valid())return;
            previous=undefined;
            if(!this.hasHandles&&press.pending)await reopen();
          }
          if(!press.pending)break;
          if(this.disposed||!this.hasHandles||!valid())return;
          this.replayingHandle=true;
          try{
            for(const event of press.takeGesture()){
              if(!this.hasHandles||!valid())return;
              if(event.type==='pointerdown')this.down(event);
              else if(event.type==='pointermove')this.move(event);
              else{this.up(event);previous=published();}
            }
          }finally{this.replayingHandle=false;}
        }
        // No await between the last buffered sample and handing the
        // remaining contact to the installed gesture.
        detach();
        if(this.editPointer!==null||this.editGesture?.pointEdit?.touch?.active())this.requestEditStrokeOutline();
        applied=previous?await previous:true;
      }finally{detach();press.finish(applied);}
    };
    let pending:Promise<void>|undefined;
    return ()=>pending??=replay();
  }
  private down=(e:PointerEvent)=>{this.viewAnchor={x:e.clientX,y:e.clientY};this.requestFrame();if(!this.view||!this.session||!this.preset)return;
    // Undo can restore a virtual background while it remains selected. Do not
    // admit a stroke against nonexistent white raster; reselect to materialize.

    // Always accept a new gesture on the fixed viewport, even when a temporary
    // stroke / document layer becomes the hit target during formal painting.
    // Interactive editor controls inside the viewport must remain interactive.
    if(e.target instanceof Element&&e.target.closest('button,input,select,textarea,[contenteditable="true"],.crop-overlay,[data-canvas-no-input]'))return;
    if(e.button!==0&&this.dispatchPointerButton(e))return;
    const penActive=this.deferred.penDown||(this.pointer!==null&&this.strokePointerType==='pen')||(this.editPointer!==null&&this.editPointerType==='pen');
    // A broad fingertip alone is not evidence of palm contact.
    if(e.pointerType==='touch'&&this.palmGuard&&(this.penInViewport||penActive)&&Math.max(e.width,e.height)>=45){
      this.suppressedTouches.add(e.pointerId);e.preventDefault();return;
    }
    if(!this.replayingHandle&&this.earlyHandles&&!this.deferred.replaying&&e.button===0&&!this.navigation?.touchCount){
      if(!this.earlyHandles.valid())this.earlyHandles=undefined;
      else{
        e.preventDefault();
        if(this.earlyHandles.down(e)){
          this.deferred.separateHistory();
          this.earlyPositions.set(e,this.screenToDocument(this.pointerLocation(e)));
          this.inputViewport.setPointerCapture(e.pointerId);
          this.onStateChanged();
        }
        return;
      }
    }
    if(this.switchingFromMove&&!this.replayingHandle&&!this.deferred.replaying&&e.button===0){
      this.deferBrushInput(e,true,true);return;
    }
    if(this.ruler.begin(e,this.pointer===null&&!this.editGesture&&!this.panTool&&!this.eyedropper&&
       !this.selectionMode&&!this.navigation?.touchCount&&this.selectionPointer===null)){
      if(e.pointerType==='pen')this.inputViewport.dispatchEvent(
        new CustomEvent('illustro:ruler-pointer',{bubbles:true,detail:e.pointerId}));
      return;
    }
    // During publication only the active transform's own handles may
    // collect another pose. All painting and unrelated tools stay locked.
    const poseOnly=this.editGesture?.pointEdit&&this.editGesture.queueInputWhileBusy?.()&&!this.hasPendingStrokes;
    const touch=this.editGesture?.pointEdit?.touch;
    if(e.pointerType==='touch'&&touch){
      if(this.inputBarrier&&!poseOnly||this.editPointer!==null)return;
      e.preventDefault();
      const local=this.pointerLocation(e);
      if(touch.active())this.touchOutline=touch.flush()??this.touchOutline;
      if(this.navigation?.touchCount||!touch.begin(e.pointerId,this.screenToDocument(local)))
        this.navigation?.touchDown(e.pointerId,local,true);
      if(!this.replayingHandle)this.inputViewport.setPointerCapture(e.pointerId);
      return;
    }
    if(this.editGesture?.pointEdit){
      if(e.button!==0||!poseOnly&&(this.busy||this.inputBarrier)||this.editPointer!==null)return;
      const rect=this.layoutRect(),location=this.pointerLocation(e,rect),v=this.view;
      let index=-1,distance=22;
      this.editGesture.pointEdit.points.forEach((point,i)=>{
        if(this.editGesture?.pointEdit?.fixed?.[i])return;
        const screen=v.screen(point),d=Math.hypot(location.x-screen.x,location.y-screen.y);
        if(d<distance){index=i;distance=d;}
      });
      if(index>=0||this.editGesture.pointEdit.translate||this.editGesture.pointEdit.segment){
        e.preventDefault();this.editPointIndex=index;this.editPointer=e.pointerId;
        this.editPointerType=e.pointerType;this.appendEditPoint(e,rect);
        if(!this.replayingHandle)this.inputViewport.setPointerCapture(e.pointerId);
        this.updateEditStrokeOutline();return;
      }
      if(this.editGesture.pointEdit.drawOutside){
        if(e.pointerType!=='touch'||this.fingerDrawing)this.setCanvasEditGesture(null);
      }else if(e.pointerType!=='touch')return;
    }
    if(this.layerPick&&e.button===0){
      e.preventDefault();
      this.pickLayerAt(this.screenToDocument(this.pointerLocation(e)));
      return;
    }
    if(e.button===0&&e.altKey&&e.pointerType==='mouse'&&!this.busy&&!this.inputBarrier&&!this.editGesture&&!this.selectionMode&&!this.eyedropper){
      e.preventDefault();
      this.onLayerPickShortcut(this.screenToDocument(this.pointerLocation(e)));
      return;
    }
    if(!this.editGesture&&!this.selectionMode&&!this.eyedropper&&e.button===0&&
      (e.pointerType==='mouse'||e.pointerType==='pen')){
      const chosen=e.pointerType==='pen'?this.pointerRoles.pen:this.pointerRoles.mouse;
      if(chosen==='pan'){
        e.preventDefault();this.navigation?.mouseDown(e.pointerId,this.pointerLocation(e));
        this.inputViewport.setPointerCapture(e.pointerId);return;
      }
      if(chosen==='sample'){this.startSampling(e);return;}
    }
    if(this.selectionMode&&(e.pointerType!=='touch'||this.fingerDrawing)){
      if(this.selectionPointer!==null||e.button!==0)return;
      e.preventDefault();this.selectionPointer=e.pointerId;
      const start=this.view.document(this.pointerLocation(e));
      this.selectionAnchor=start;this.selectionRect=rectangleFromPoints(start,start);
      this.inputViewport.setPointerCapture(e.pointerId);
      this.updateSelectionOverlay();this.onSelectionChanged();return;
    }
    if(this.eyedropper){this.startSampling(e);return;}
    if(e.pointerType==='touch'){
      e.preventDefault();
      if(penActive){
        this.suppressedTouches.add(e.pointerId);this.inputViewport.setPointerCapture(e.pointerId);return;
      }
      if(this.navigation?.touchCount)this.deferred.cancelFinger();
      if(this.navigation?.touchCount&&this.strokePointerType==='touch'){
       if(this.pointer!==null){void this.cancelStroke();}
      }
      if(this.navigation?.touchCount&&this.editPointerType==='touch')this.clearCanvasEditGestureStroke();
      this.cancelLayerPickHold();
      if(!this.fingerDrawing&&!penActive&&!this.panTool&&!this.busy&&!this.editGesture&&!this.inputBarrier&&!this.navigation?.touchCount){
        const position=this.pointerLocation(e);
        const timer=window.setTimeout(()=>{
          this.layerPickHold=null;
          if(!this.busy&&!this.inputBarrier&&!this.disposed)this.onLayerPickShortcut(this.screenToDocument(position));
        },550);
        this.layerPickHold={pointer:e.pointerId,position,timer};
      }
      this.navigation?.touchDown(e.pointerId,this.pointerLocation(e),!this.fingerDrawing||penActive||this.panTool);
      this.inputViewport.setPointerCapture(e.pointerId);
      if(this.navigation?.active||!this.fingerDrawing||penActive)return;
    }else if((e.pointerType==='mouse'&&e.button===1)||(e.button===0&&(this.spacePressed||this.panTool))){
      e.preventDefault();this.navigation?.mouseDown(e.pointerId,this.pointerLocation(e));
      this.inputViewport.setPointerCapture(e.pointerId);return;
    }
    this.beginDrawing(e);
  };
  // Device capture, palm rejection and navigation are owned by the real
  // pointer events. Replaying a released contact must never recapture it.
  private beginDrawing(e:PointerEvent){
    if(!this.view||!this.session||!this.preset)return;
    if(!this.deferred.replaying&&e.button===0&&(this.deferred.navigating||this.historyGate)&&
       (!this.editGesture||this.editGesture.paintInput)){
      this.deferBrushInput(e,true);return;
    }
    if(this.editGesture){
      if(this.editGesture.pointEdit)return;
      if(this.editGesture.paintInput&&!this.paintPending&&this.hasPendingStrokes&&
         !this.inputActive&&e.button===0&&!this.deferred.replaying){this.deferBrushInput(e);return;}
      const queuedFillInput=this.editGesture.paintInput
        ?this.paintPending&&!this.inputBarrier&&!this.historySyncing
        :this.editGesture.queueInputWhileBusy?.()??false;
      if(e.button!==0||this.editPointer!==null||this.previewBlocksInput())return;
      if((this.busy||this.inputBarrier)&&!queuedFillInput){this.onInkBlocked('busy','前の編集を反映しています。');return;}
      e.preventDefault();
      this.editPointer=e.pointerId;
      this.editPointerType=e.pointerType;
      if(this.editGesture.paintInput)this.beginPaintInput(e);
      this.appendEditPoint(e);
      if(!this.deferred.replaying)this.inputViewport.setPointerCapture(e.pointerId);
      this.updateEditStrokeOutline();
      return;
    }
    if(this.deferred.transform&&!this.deferred.replaying&&e.button===0){
      this.deferBrushInput(e,true);return;
    }
    if(this.paintPending){this.deferBrushInput(e);return;}
    const blocked=this.brushBlockedReason();
    if(blocked){e.preventDefault();this.status(blocked);return;}
    const eraser=penEraserInput(e,this.barrelErases)?this.eraserPreset():null,preset=eraser??this.preset;
    if(this.selectionPending()){this.status('選択を反映中です。完了後に描画してください。');return;}
    const mask=this.selectionMask();
    if(mask&&this.hasEmptySelection()){this.onInkBlocked('empty','選択範囲は空です。');return;}
    if(!this.deferred.replaying&&e.button===0&&this.pointer===null&&
       (this.deferred.count||this.maskedCommit||mask&&this.hasPendingStrokes)){
      this.deferBrushInput(e,true);return;
    }
    if(mask&&this.busy){this.status('前の描画を反映しています。');return;}
    if(this.previewBlocksInput())return;
    const layer=this.controller.selectedLayer;
    const root=this.controller.document.root,locked=root.isLayerContentLocked(layer.id);
    if(locked||!root.isLayerVisible(layer.id)){
      this.onInkBlocked('layer',locked?'このレイヤーはロック中です。解除するか、別のレイヤーを選んでください。':'このレイヤーは非表示です。表示するか、別のレイヤーを選んでください。');
      return;
    }
    if(layer.imageLink){this.status('参照画像に描くには、リンク・埋め込みの管理で独立した描画レイヤーにしてください。');if(e.button===0&&!this.busy&&!this.inputBarrier)this.onDrawingLayerNeeded();return;}
    if(layer.editable||layer.blend?.gradientMap||layer.blend?.adjustment){this.status('このレイヤーは専用の操作画面で編集できます。筆で描くには描画用レイヤーを選んでください。');if(e.button===0&&!this.busy&&!this.inputBarrier)this.onDrawingLayerNeeded();return;}
    if(layer.alphaLocked&&preset.blend==='erase'){
      this.onInkBlocked('erase','不透明度をロックしているため消しゴムは使えません。');
      return;
    }
    if(this.controller.selectedLayer.baseColor==='white'){this.onInkBlocked('layer','背景レイヤーをもう一度選ぶと、背景にも直接描けます。');return;}
    const inputReason=e.button!==0&&!eraser?'button':this.pointer!==null?'pointer-active':this.finishing?'cancelling':this.historySyncing?'history':this.inputBarrier?'document-barrier':this.operationMode!=='idle'?this.operationMode:null;const attempt=this.traceHandoff?{at:performance.now(),eventAt:e.timeStamp,reason:inputReason,state:{finishing:this.finishing,historySyncing:this.historySyncing,inputBarrier:this.inputBarrier,pendingLogical:this.handoff?.pending??0,pendingGpu:this.gpuFinishes.size,formalCommands:(this.renderer as any)?.document.count??0,pendingRaw:this.session.pendingRawCount,protectionQueue:this.protectionQueueLength}} as (typeof this.inputAttempts)[number]:null;if(attempt){this.inputAttempts.push(attempt);if(this.inputAttempts.length>1200)this.inputAttempts.shift();}if(inputReason)return;if(this.handoffFault){if(attempt)attempt.reason='fault';this.handoffRejected++;this.status('描画処理が停止しています。'+this.handoffFault);return;}
    const limit=this.strokeLimit();
    if(limit){
      if(attempt){attempt.reason='resource-limit';attempt.state.limit=limit;}
      this.lastLimit={reason:limit,at:performance.now()};
      const waiting={presentation:'画面への反映',strokes:'筆跡の確定',commands:'描画の計算',samples:'入力点の処理',storage:'自動保存'}[limit];
      this.deferBrushInput(e,true);
      this.status(waiting+'が混み合っています。入力を保管しています。');
      this.watchCapacity();return;
    }
    e.preventDefault();
    const origin=this.inputDocumentPoint(e);
    if(this.onStrokeComparison)this.comparisonZoom=this.view.zoom;
    if(this.view.seamless){
      const bounds=seamlessBounds(root.width,root.height,this.view.repeatRadius);
      if(bounds&&(origin.x<bounds.x||origin.y<bounds.y||origin.x>=bounds.x+bounds.width||origin.y>=bounds.y+bounds.height))return;
    }
    try{this.target=this.controller.target();this.pendingBranch=this.controller.canRedo;this.strokeMask=mask;this.reservation=mask?null:this.handoff!.reserve(this.target);
      const {width:w,height:h}=this.target;
      this.wrapOrigin=this.view.seamless?{x:Math.floor(origin.x/w)*w,y:Math.floor(origin.y/h)*h}:null;
      const guideOrigin={x:origin.x-(this.wrapOrigin?.x??0),y:origin.y-(this.wrapOrigin?.y??0)};
      this.lockStrokeGuide(e,guideOrigin,preset.blend==='erase',true);
      this.updateGuideOverlay();
      this.renderer?.setSeamlessPreview(false);
      const {context,strokePreset}=this.strokeOptions(e,preset,w,h);
      if(this.multiAxis){
        const session=this.session,key=this.target.surfaceId,presetCopy=structuredClone(strokePreset);
        this.multiAxis.restart=()=>session.begin(presetCopy,0,context,key,true,mask);
      }
      this.activeStrokeId=this.session.begin(strokePreset,0,context,this.target.surfaceId,true,mask);if(this.reservation)this.pendingStrokeIds.set(this.reservation,this.activeStrokeId);if(attempt){attempt.acceptedAt=performance.now();attempt.id=this.activeStrokeId;}this.handoffAccepted++;const s=this.sample(e,undefined,true);this.session.accept(s);this.session.predictions([]);this.pointer=e.pointerId;
      this.ruler.startStroke();
      this.strokeSymmetry=!e.shiftKey&&this.symmetry.mode!=='off'&&(preset.blend!=='erase'||this.symmetry.erase)?this.symmetry:null;
      this.symmetryStrokePoints=this.strokeSymmetry?[{x:s.x,y:s.y}]:[];
      if(this.symmetry.mode!=='off'){this.updateSymmetryOverlay();this.trackSymmetryCursor(e);}
      const correction=e.pointerType==='pen'&&!this.strokeSymmetry&&!this.view.seamless&&preset.blend==='normal'?this.correctionHold():null;
      if(correction){
        const position=this.pointerLocation(e);
        this.holdStroke={settings:correction,start:position,position,timer:0,shown:false,
          samples:[{x:s.x,y:s.y}]};
      }
      this.strokePointerType=e.pointerType;if(!this.deferred.replaying)this.inputViewport.setPointerCapture(e.pointerId);this.onStateChanged();}catch{this.target=null;this.status('このレイヤーには描画できません。');void this.cancelStroke();}}
  private updateGuideHeading(e:PointerEvent,inputRect:DOMRect,release=false){
     if(this.straightOrigin&&this.activeGuide&&this.view){
       const p=this.inputDocumentPoint(e,inputRect),a=this.straightOrigin;
       const dx=p.x-(this.wrapOrigin?.x??0)-a.x,dy=p.y-(this.wrapOrigin?.y??0)-a.y;
       if(Math.hypot(dx,dy)*this.view.state.zoom<6)return false;
       this.activeGuide={...this.activeGuide,angle:straightHeading(dx,dy,this.straightDirection)};
       this.straightOrigin=null;this.updateGuideOverlay();
     }
     const axis=this.multiAxis;
     if(axis&&this.view&&this.activeGuide){
       const point=this.inputDocumentPoint(e,inputRect),zoom=this.recorded.get(e)?.zoom??this.view.zoom;
       const heading={x:(point.x-(this.wrapOrigin?.x??0)-axis.origin.x)*zoom,
         y:(point.y-(this.wrapOrigin?.y??0)-axis.origin.y)*zoom};
       if(Math.hypot(heading.x,heading.y)<3)return axis.started;
       const pick=lockArtworkGuide(axis.origin,[axis.item],axis.eraser,axis.item.id,heading);
       if(pick){
         const next=axis.started?followRulerAxis(this.activeGuide,pick.guide,heading,release):pick.guide;
         axis.started=true;
         if(next!==this.activeGuide){
           this.activeGuide=next;
           this.updateGuideOverlay();
           // The contact is shared by every axis. Rebuild only when an
           // already-visible segment changes direction, never on each move.
           if(axis.raw.length>1)this.realignStroke(axis,next,e,{x:axis.origin.x+heading.x/zoom,y:axis.origin.y+heading.y/zoom});
         }
       }
     }
    return true;
  }
  private realignStroke(axis:NonNullable<BrushSurface['multiAxis']>,guide:LockedGuide,e:PointerEvent,tip:Point){
    const projected=reflowRulerSamples(axis.raw,axis.origin,tip,guide);
    if(this.paintInput&&this.view){
      this.editGesture?.cancel?.();
      this.editPoints=[];this.lastContact=null;
      this.paintInput=createStrokeInput(this.view.zoom,0,this.pressureCalibrationMidpoint,this.speedPressure(e));
      for(const sample of projected){
        const contact:Sample={...sample,t:Math.max(sample.t,this.lastContact?.t??sample.t),
          ...(e.pointerType==='pen'&&(sample.pressure??0)<=0?{pressure:this.lastContact?.pressure??.05}:{})};
        this.editPoints.push(...this.paintInput(contact));this.lastContact=contact;
      }
    }else if(axis.restart&&this.session&&this.pointer!==null){
      // Only replace the uncommitted preview. The original history slot,
      // layer, mask, brush and pressure samples belong to this same gesture.
      const session=this.session;
      void session.cancel().catch(()=>{if(!this.disposed&&this.session===session)this.status('定規の仮描画を更新できませんでした。');});
      const id=axis.restart();this.activeStrokeId=id;
      if(this.reservation)this.pendingStrokeIds.set(this.reservation,id);
      for(const sample of projected)session.accept(sample,false);
      session.predictions([]);
      if(this.strokeSymmetry)this.symmetryStrokePoints=projected.map(({x,y})=>({x,y}));
      if(this.holdStroke)this.holdStroke.samples=projected.map(({x,y})=>({x,y}));
    }
  }
  private move=(e:PointerEvent)=>{
    if(this.pointer!==null)this.requestFrame();
    if(!this.replayingHandle&&this.deferred.append(e))return;
    if(!this.replayingHandle&&!this.deferred.replaying&&this.earlyHandles?.move(e)){
      e.preventDefault();this.earlyPositions.set(e,this.screenToDocument(this.pointerLocation(e)));return;
    }
    const touch=this.editGesture?.pointEdit?.touch;
    if(touch?.has(e.pointerId)){
      e.preventDefault();
      if(touch.track(e.pointerId,this.screenToDocument(this.pointerLocation(e))))this.requestEditStrokeOutline();
      return;
    }
    if(this.ruler.move(e))return;
    if(e.pointerId===this.heldPanPointer&&!(e.buttons&this.heldPanMask)){
      this.endHeldPan();
      return;
    }
    if(this.dispatchPointerButton(e,true))return;
    this.trackSymmetryCursor(e);
    if(this.layerPickHold?.pointer===e.pointerId){
      const p=this.pointerLocation(e),start=this.layerPickHold.position;
      if(Math.hypot(p.x-start.x,p.y-start.y)>7)this.cancelLayerPickHold();
    }
    if(e.pointerId===this.editPointer){
      e.preventDefault();
      const rect=this.layoutRect();
      if(this.paintInput&&!this.updateGuideHeading(e,rect))return;
      if(this.editGesture?.pointEdit)this.appendEditPoint(e,rect);
      else{
        const samples=this.recorded.get(e)?.samples??e.getCoalescedEvents?.()??[];
        for(const sample of samples.length?samples:[e])this.appendEditPoint(sample,rect);
      }
      if(this.paintInput){this.editGesture?.update?.(this.editPoints);return;}
      this.requestEditStrokeOutline();
      return;
    }
    if(e.pointerId===this.selectionPointer){
      if(!this.view||!this.selectionAnchor)return;
      const end=this.view.document(this.pointerLocation(e));
      this.selectionRect=clampSelectionRect(rectangleFromPoints(this.selectionAnchor,end),this.controller.document.root.width,this.controller.document.root.height);
      this.updateSelectionOverlay();e.preventDefault();return;
    }
    if(e.pointerId===this.eyedropperPointer){e.preventDefault();this.sampler.request(this.screenToDocument(this.pointerLocation(e)),'preview');return;}
    if(!this.deferred.replaying&&e.pointerType==='touch'&&this.navigation?.touchMove(e.pointerId,this.pointerLocation(e))){e.preventDefault();return;}
     if(!this.deferred.replaying&&this.navigation?.mouseMove(e.pointerId,this.pointerLocation(e))){e.preventDefault();return;}
     if(e.pointerId!==this.pointer||!this.session)return;e.preventDefault();const inputRect=this.layoutRect();if(this.holdStroke)this.trackCorrectionHold(this.pointerLocation(e,inputRect));const coalesced=this.recorded.get(e)?.samples??e.getCoalescedEvents?.()??[],events=coalesced.length?coalesced:[e],actual:Sample[]=[];
     if(!this.updateGuideHeading(e,inputRect))return;
     for(let i=0;i<events.length;i++){
      const sample=this.sample(events[i]!,inputRect,true);
      actual.push(sample);this.session.accept(sample,i===events.length-1);
    }
    if(this.holdStroke&&actual.length){
      const samples=this.holdStroke.samples;
      samples.push(...actual.map(sample=>({x:sample.x,y:sample.y})));
      if(samples.length>512){
        const last=samples.at(-1)!;
        this.holdStroke.samples=[samples[0]!,...samples.filter((_,i)=>i>0&&i%2===0),last];
      }
      if(this.holdStroke.shown)this.queueCorrectionHoldOutline();
    }
    if(this.strokeSymmetry&&actual.length){
      this.symmetryStrokePoints.push(...actual.map(sample=>({x:sample.x,y:sample.y})));
      // Keep stroke input bounded even on very long sessions.
      if(this.symmetryStrokePoints.length>2048)
        this.symmetryStrokePoints=this.symmetryStrokePoints.filter((_,index)=>index%2===0);
      this.queueSymmetryStrokePreview();
    }
    const predictedEvents=this.deferred.replaying||this.strokeMask||this.multiAxis?[]:e.getPredictedEvents?.()??[];
    const predicted=this.clampPredicted(actual.at(-1)??this.sample(e,inputRect),predictedEvents.slice(0,2).map(event=>({...this.sample(event,inputRect),origin:'predicted'})),inputRect);
    this.session.predictions(predicted);};
  private up=(e:PointerEvent)=>{
    if(!this.replayingHandle&&!this.deferred.replaying&&this.earlyHandles?.up(e)){
      e.preventDefault();this.earlyPositions.set(e,this.screenToDocument(this.pointerLocation(e)));this.onStateChanged();return;
    }
    if(!this.replayingHandle&&this.deferred.append(e,true)){
      this.onStateChanged();
      if(e.pointerType==='touch')this.navigation?.touchUp(e.pointerId);
      return;
    }
    const touch=this.editGesture?.pointEdit?.touch;
    if(touch?.has(e.pointerId)){
      // Some devices report the last displacement only at release.
      this.touchOutline=touch.end(e.pointerId,false,this.screenToDocument(this.pointerLocation(e)))??this.touchOutline;
      if(!touch.active()){this.touchOutline=undefined;this.updateEditStrokeOutline();}
      return;
    }
    if(this.ruler.move(e,true))return;
    if(e.pointerId===this.heldPanPointer){this.endHeldPan();return;}
    if(this.layerPickHold?.pointer===e.pointerId)this.cancelLayerPickHold();
    if(e.pointerId===this.editPointer){
      if(e.pointerType==='touch'&&!this.deferred.replaying)this.navigation?.touchUp(e.pointerId);
      e.preventDefault();this.finishCanvasEditGesture(e);return;
    }
    if(e.pointerId===this.selectionPointer){
      e.preventDefault();this.selectionPointer=null;this.selectionAnchor=null;
      if(!this.selectionRect||this.selectionRect.width<2||this.selectionRect.height<2)this.selectionRect=null;
      this.selectionMode=false;this.updateSelectionOverlay();this.onSelectionChanged();return;
    }
    if(this.suppressedTouches.delete(e.pointerId))return;if(e.pointerId===this.eyedropperPointer){e.preventDefault();this.eyedropperPointer=null;this.sampler.request(this.screenToDocument(this.pointerLocation(e)),'commit');return;}if(!this.deferred.replaying){if(e.pointerType==='touch')this.navigation?.touchUp(e.pointerId);else this.navigation?.mouseUp(e.pointerId);}if(e.pointerId!==this.pointer||!this.session||!this.target)return;
    if(this.multiAxis)this.updateGuideHeading(e,this.layoutRect(),true);
    this.finishStroke(this.sample(e));};
  // End input synchronously. Submitted records, GPU finishes and history
  // reservations have longer lifetimes and are never cancelled here.
  private releaseStrokeInput(){
    this.pointer=null;
    this.ruler.endStroke();
    this.strokeSymmetry=null;
    this.clearSymmetryStrokePreview();
    if(this.symmetryOverlay||this.symmetry.mode!=='off'){
      this.clearSymmetryCursor();this.updateSymmetryOverlay();
    }
    this.target=null;
    this.wrapOrigin=null;
    this.activeGuide=null;
    this.straightOrigin=null;
    this.multiAxis=null;
    this.updateGuideOverlay();
    this.strokeMask=null;
    this.activeStrokeId=null;
    this.reservation=null;
  }
  private finishStroke(release:Sample|null=null){if(!this.session||!this.target||this.pointer===null)return;const session=this.session,target=this.target,seamless=this.view?.seamless??false,strokeId=this.activeStrokeId,reservation=this.reservation,mask=this.strokeMask,symmetry=this.strokeSymmetry;session.predictions([]);const upAt=performance.now();
    this.releaseStrokeInput();
    const hold=this.endCorrectionHold();
    const comparison=this.onStrokeComparison;
    const fromZoom=this.comparisonZoom,toZoom=this.view?.zoom??1;
    const report=comparison?(record:StrokeRecord)=>{
      requestAnimationFrame(()=>{
        if(this.disposed||this.onStrokeComparison!==comparison)return;
        try{comparison(record,fromZoom,toZoom);}catch{/* The optional chart cannot affect drawing. */}
      });
    }:undefined;
    if(mask){
      const task=this.finishMaskedStroke(session,target,mask,seamless,release,symmetry,hold,report);
      this.maskedCommit=task;
      const complete=()=>{if(this.maskedCommit===task)this.maskedCommit=null;if(!this.disposed)this.onStateChanged();};
      void task.then(complete,error=>{
        this.deferred.markFailure();
        if(!this.disposed)this.status(error instanceof Error?error.message:String(error));
        complete();
      });
      return;
    }
    if(!reservation)return;
    if(hold)this.heldReservations.set(reservation,hold);
    const promise=session.end(release?{...release,origin:'release'}:null),trace={id:strokeId!,upAt,readyMs:performance.now()-upAt} as (typeof this.handoffTraces)[number];if(this.traceHandoff){this.handoffTraces.push(trace);if(this.handoffTraces.length>1200)this.handoffTraces.shift();}const uiAt=performance.now();this.onStateChanged();trace.uiStateMs=performance.now()-uiAt;trace.readyMs=performance.now()-upAt;
    void promise.then(async record=>{if(!record||this.disposed)return;trace.recordMs=performance.now()-upAt;const variants=symmetry?[record,...await this.copySymmetricStroke(record,symmetry)]:[record];
      const copies=seamless&&!(record.version===3&&record.context.wrapDimensions)?variants.flatMap((variant,index)=>[
        ...(index?[variant]:[]),...wrappedCopies(variant,target.width,target.height).map(copy=>copy.record)
      ]):variants.slice(1);
      try{const result=await this.handoff!.release(reservation,record,copies);if(result){this.lastCommitMs=trace.logicalMs=performance.now()-upAt;report?.(record);}else trace.parkedMs=performance.now()-upAt;}
      catch(error){
        if(!(error instanceof EmptyStrokeError))throw error;
        // Outside the canvas is a normal no-op. Retire the preview without
        // replacing an unrelated warning or creating an undo step.
        if(!this.handoff?.pending)this.pendingBranch=false;
        await session.discardUncommitted(record);
      }
    }).catch(error=>{if(this.disposed)return;this.handoffFault=error instanceof Error?error.message:String(error);this.handoff?.fail(error);this.status('線を確定できませんでした。'+this.handoffFault);}).finally(()=>{if(!this.handoff?.owns(reservation))this.pendingStrokeIds.delete(reservation);if(!this.disposed)this.onStateChanged();});}

  private async finishMaskedStroke(session:RealtimeSession,target:DrawingTarget,mask:MaskData,seamless:boolean,release:Sample|null,symmetry:SymmetrySettings|null,hold?:CorrectionHold,report?:(record:StrokeRecord)=>void){
    this.finishing=true;
    let cpuPreview:StrokeRecord|undefined;
    const started=performance.now();
    this.onStateChanged();
    try{
      const record=await session.end(release?{...release,origin:'release'}:null);
      if(!record||this.disposed)return;
      if(this.backend==='canvas2d')cpuPreview=record;
      else await session.discardUncommitted(record);
      const artwork=this.controller.document,renderer=this.renderer;
      if(!renderer||artwork.head!==target.baseRevision||mask.width!==target.width||mask.height!==target.height)return;
      if(mask.alpha.length!==target.width*target.height)
        throw Error('選択マスクの大きさが作品に一致しません。');
      const variants=symmetry?[record,...await this.copySymmetricStroke(record,symmetry)]:[record];
      const copies=seamless&&!(record.version===3&&record.context.wrapDimensions)?variants.flatMap((variant,index)=>[
        ...(index?[variant]:[]),...wrappedCopies(variant,target.width,target.height).map(copy=>copy.record)
      ]):variants.slice(1);
      const records=[record,...copies];
      // Reject only strokes that provably cannot touch any selected pixel.
      // This avoids a full occupied-tile GPU readback for a no-op stroke.
      if(!selectedStrokeMayAffectMask(mask,records))return;
      const host=renderer as unknown as Parameters<typeof captureSelectedLayerTiles>[0];
      const sparse=typeof host.inspect==='function'&&typeof host.backend?.readTiles==='function';
      const valid=()=>!this.disposed&&this.renderer===renderer&&this.controller.document===artwork&&
        this.controller.selectedLayer.id===target.layerId&&artwork.head===target.baseRevision;
      if(!valid())return;
      const layer=artwork.root.getLayer(target.layerId);
      const patchPlan=sparse&&!layer.deformation&&!layer.editable&&!layer.imageLink&&!layer.lineRegions&&layer.baseColor!=='white'
        ?selectedStrokeReadbackPlan(target.width,target.height,mask.alpha,records):null;
      if(patchPlan&&!patchPlan.blockKeys.length)return;
      const plan=patchPlan?null:artwork.rasterReplayPlan();
      let reusable:import('./selection/tileStroke').RasterWorkerTile[]=[];
      // The projection seeds these exact baseline bytes. Only semantic brush
      // footprints can differ afterwards; unknown/special layers use readback.
      if(sparse&&!layer.deformation&&!layer.editable&&!layer.imageLink&&layer.baseColor!=='white'&&
        (patchPlan||plan?.followsGeometry||plan?.seededLayers.has(target.layerId))){
        const dirty=new Set((plan?.operations??[]).flatMap(operation=>
          operation.kind==='brush.stroke'&&operation.targetEntityIds[0]===target.layerId
            ?this.runtimeKeys(operation):[]));
        reusable=artwork.readBaseRasterTiles(target.layerId,artwork.head,true,patchPlan?.rendererKeys).filter(tile=>!dirty.has(tile.key));
      }
      // Keep the compatible full-frame path for a non-Worker renderer. On the
      // normal drawing worker path, capture existing GPU tiles in <=1 MiB
      // batches and transfer those tiles directly to the selection Worker.
      let existingTiles=sparse
        ?await captureSelectedLayerTiles(host,target.surfaceId,target.width,target.height,
          valid,
          undefined,records.every(item=>item.preset.blend==='erase')?mask:undefined,
          records.every(item=>item.preset.blend==='erase')
            ?selectedStrokeProbeBounds(records,target.width,target.height)??undefined:undefined,reusable,patchPlan?.rendererKeys)
        :null;
      // A completely empty GPU layer has nothing to erase. Preserve the
      // transparent-RGB safeguard in tile capture; only truly zero tiles
      // qualify, and do not start a Worker or publish an Undo entry.
      if(existingTiles&&existingTiles.length===0&&records.every(item=>item.preset.blend==='erase'))return;
      if(patchPlan&&existingTiles){
        const occupied=new Map(existingTiles.map(tile=>[tile.key,tile]));
        existingTiles=[...patchPlan.rendererKeys].map(key=>occupied.get(key)??{key,pixels:new Uint8Array(TILE*TILE*4)});
      }
      const updatedTiles=existingTiles
        ?await applySelectedStrokeTiles(mask,existingTiles,records)
        :null;
      const fullPixels=sparse?null:await applySelectedStroke(mask,
        writableRasterView(await renderer.read(target.surfaceId)),records);
      if((!updatedTiles&&!fullPixels)||!valid())return;
      const transaction=artwork.begin(record.preset.blend==='erase'?'選択範囲を消す':'選択範囲に描く');
      const deformation=artwork.root.getLayer(target.layerId).deformation;
      if(deformation){
        const later=artwork.rasterReplayPlan().operations.flatMap(operation=>
          operation.kind==='brush.stroke'&&operation.targetEntityIds[0]===target.layerId?[operation.parameters.strokeRecord]:[]);
        const passes=[...deformation.postPaint??[]];
        for(let start=0;start<later.length;start+=64)passes.push({selection:null,records:later.slice(start,start+64)});
        passes.push({selection:selectionAsLayerMask(mask),records:[record,...copies]});
        if(updatedTiles)transaction.replaceLayerRasterTiles(target.layerId,updatedTiles,undefined,undefined,{...deformation,postPaint:passes});
        else transaction.replaceLayerRaster(target.layerId,fullPixels!,undefined,undefined,{...deformation,postPaint:passes});
      }else if(updatedTiles&&patchPlan)transaction.patchLayerRasterTiles(target.layerId,patchPlan.blockKeys,updatedTiles);
      else if(updatedTiles)transaction.replaceLayerRasterTiles(target.layerId,updatedTiles);
      else transaction.replaceLayerRaster(target.layerId,fullPixels!);
      transaction.activateDrawingLayer(target.layerId);
      this.controller.lastPersistenceHandoff=transaction.commit().persistence;
      this.lastCommitMs=performance.now()-started;
      this.discardRedoProjection();
      this.onCommitted();
      this.finishing=false;
      // The worker still holds the unchanged portions of the input layer.
      // Core verifies adjacency, dimensions, pending mutations and tile count
      // before issuing a partial transition. Otherwise restore as usual.
      const from=patchPlan&&artwork.hasRevision(target.baseRevision)?target.baseRevision:undefined;
      await this.restoreDocumentProjection(undefined,from);
      if(record.preset.blend!=='erase')this.onPainted?.(record.preset.id,record.version===3?record.foundation.color:record.preset.color,target.layerId);
      this.status('選択範囲に反映しました。');
      report?.(record);
      if(!seamless&&!symmetry)this.recordCorrectionStroke(record,target.layerId,artwork.head,mask,hold);
    }finally{
      if(cpuPreview)await session.discardUncommitted(cpuPreview);
      this.pendingBranch=false;
      this.finishing=false;
      this.renderer?.setSeamlessPreview(false);
      if(!this.disposed)this.onStateChanged();
    }
  }

  private publishStroke(reservation:StrokeReservation,record:StrokeRecord,additional:readonly StrokeRecord[],undone=false){
    const session=this.session!,started=performance.now();this.pendingBranch=false;this.pendingStrokeIds.delete(reservation);let ids:number[];try{session.discardRedo();if(undone){session.commitUndoneRecord(record,additional,reservation.target.surfaceId);this.onCommitted();return;}ids=session.commitRecord(record,additional,reservation.target.surfaceId);this.onCommitted();}catch(error){this.handoffFault=error instanceof Error?error.message:String(error);this.status('線の記録後に表示更新で問題が起きました。'+this.handoffFault);throw error;}const trace=this.handoffTraces.find(item=>item.id===ids[0]);if(trace)trace.savePrepareMs=performance.now()-started;
    if(!additional.length&&!this.view?.seamless&&this.symmetry.mode==='off')
      this.recordCorrectionStroke(record,reservation.target.layerId,this.controller.document.head,null,this.heldReservations.get(reservation));
    if(!undone&&record.preset.blend!=='erase')this.onPainted?.(record.preset.id,record.version===3?record.foundation.color:record.preset.color,reservation.target.layerId);
    this.heldReservations.delete(reservation);
    const promise=session.renderer.waitStroke(ids).catch(async error=>{
      // The document is already committed. A failed notification alone
      // may be recovered only by a verified, fully published drain.
      const host=session.renderer as any;
      if(this.disposed||!host.remote||host.errors.length||session.errors.length)throw error;
      await host.drain();
      if(host.inflight||host.document.jobs.length||host.document.count||host.errors.length||session.errors.length)throw error;
      return {superseded:false};
    }).then(completion=>{if(trace&&!completion?.superseded)trace.gpuMs=performance.now()-trace.upAt;if(ids[0]!==undefined)session.renderer.clearSeamlessPreviews(ids[0]);if(!completion?.superseded&&!this.disposed&&this.pointer===null&&this.gpuFinishes.size===1)this.status(record.preset.blend==='erase'?'消した内容を作品に反映しました。':'線を作品に反映しました。');}).catch(error=>{this.handoffFault=error instanceof Error?error.message:String(error);if(!this.disposed)this.status('線の記録後に表示更新で問題が起きました。'+this.handoffFault);}).finally(()=>{this.gpuFinishes.delete(reservation.sequence);if(!this.disposed)this.onStateChanged();});this.gpuFinishes.set(reservation.sequence,promise);
  }
  private historyGate:(()=>Promise<void>)|undefined;
  setInputBarrier(enabled:boolean,history?:()=>Promise<void>){
    this.inputBarrier=enabled;this.historyGate=enabled?history:undefined;
    this.handoff?.setPublicationHeld(enabled);
  }
  private lastLimit:{reason:string;at:number;recoveredAt?:number}|null=null;
  private capacityTimer:number|undefined;
  private strokeLimit(){
    // Separate completed GPU work from unfinished strokes. Display
    // receipts stay in gpuFinishes for save, history and work switches.
    const {pictures=0,shared=0}=(this.renderer as any)?.strokePressure??{};
    const queued=Math.max(0,this.gpuFinishes.size-pictures-shared);
    if(pictures>=64)return 'presentation';
    if((this.handoff?.pending??0)+queued>=64)return 'strokes';
    if((this.renderer as any)?.document.count>100000)return 'commands';
    if((this.session?.pendingRawCount??0)>50000)return 'samples';
    if(this.protectionQueueLength>=128)return 'storage';
    return null;
  }
  private watchCapacity(){
    if(this.disposed||this.capacityTimer!==undefined)return;
    // Keep this independent of window animation frames and further input.
    // Only a real worker snapshot or storage receipt can lower the counters.
    this.capacityTimer=window.setTimeout(async()=>{
      this.capacityTimer=undefined;
      if(this.disposed||this.handoffFault)return;
      const reason=this.strokeLimit();
      if(reason&&reason!=='storage'){
        try{await (this.renderer as any)?.refreshProgress?.();}
        catch(error){if(!this.disposed)this.status('描画の進み具合を確認できません。'+String(error));}
      }
      if(this.disposed||this.handoffFault)return;
      if(this.strokeLimit()){this.watchCapacity();return;}
      if(this.lastLimit&&this.lastLimit.recoveredAt===undefined){
        this.lastLimit.recoveredAt=performance.now();
        if(!this.inputActive&&!this.historySyncing)this.status('描画を続けられます。');
        this.onStateChanged();
      }
    },this.protectionQueueLength>=128?500:160);
  }
  setProtectionQueueLength(count:number){this.protectionQueueLength=count;}
  // A released stroke is part of the requested save even when the renderer
  // has not returned its record yet. Keep a later Undo behind this boundary.
  get orderedSavePending(){
    return this.waitingForInk||this.paintPending||!!(this.handoff?.pending&&this.pointer===null);
  }
  saveBoundary(published?:Promise<boolean>):Promise<RevisionId>{
    if(published||this.orderedSavePending){
      return this.deferred.boundary(async()=>{
        if(published&&!await published)throw Error('編集に失敗したため、保存を中止しました。');
        const target=this.currentSurface;
        await target.maskedCommit;
        await target.settlePaint();
        return target.handoff?.saveBoundary(target.reservation?.sequence)??target.controller.document.head;
      },true);
    }
    return this.handoff?.saveBoundary(this.reservation?.sequence)??Promise.resolve(this.controller.document.head);
  }
  get queuedInputDone(){return this.deferred.tail;}
  get waitingForInk(){return !!this.deferred.count||!!this.maskedCommit||this.deferred.navigating;}
  get inkContact(){return this.deferred.touching||this.awaitingHandles&&!!this.earlyHandles?.touching;}
  afterInk(direction:'undo'|'redo',published:Promise<boolean>|undefined,
      apply:(batch:readonly ('undo'|'redo')[])=>Promise<void>){
    return this.deferred.navigate(direction,async()=>{
      if(published&&!await published)return false;
      const target=this.currentSurface;
      await target.maskedCommit;
      await target.settlePaint();
      return !target.handoffFault;
    },apply);
  }
  async settleLogicalStrokes(includeContact=false){
    const move=(includeContact?this.earlyHandles?.pending:this.earlyHandles?.released)?this.earlyHandles!.settled:undefined;
    const before=this.deferred.tail;
    if(move&&!await move)throw Error('移動を確定できませんでした。');
    await before;
    const target=this.currentSurface;
    await target.maskedCommit;
    await target.settlePaint();
    await target.handoff?.barrier();
  }
  // A queued input waits only for predecessors, never its own queue tail.
  async settleSubmitted(){
    await this.settlePaint();
    await this.handoff?.barrier();
    await Promise.all(this.gpuFinishes.values());
    if(this.handoffFault)throw new Error(this.handoffFault);
  }
  /** Consume a reserved entry immediately. Worker completion stays independent. */
  navigatePending(direction:'undo'|'redo'){
    if(!this.handoff||!this.renderer)return false;this.handoff.rebase();
    if(direction==='redo'&&(this.controller.canRedo&&!this.pendingBranch))return false;
    const reservation=direction==='undo'?this.handoff.undoPending():this.handoff.redoPending();if(!reservation)return false;
    const id=this.pendingStrokeIds.get(reservation);const at=performance.now();
    if(id!==undefined){if(direction==='undo')this.renderer.hideStrokePreview(id);else this.renderer.restoreStrokePreview(id);}
    this.historyTraces.push({direction,id:id??null,at,invalidatedAt:performance.now(),kind:'reserved'});if(this.historyTraces.length>1200)this.historyTraces.shift();
    this.handoff.resume();this.onStateChanged();return true;
  }
  admitHistory(change:EditorHistoryChange){
    if(change.changed){
      if(this.editGesture?.fillLoop)this.editGesture.cancel?.();
      this.showFillGesturePreview(null);
      this.retireCommittedFill();
    }
    if(change.changed)for(const op of change.operations)if(op.kind==='brush.stroke'){
      const record=this.strokeRecord(op),id=(this.session as any)?.recordIds.get(record);if(id!==undefined){const at=performance.now();if(change.direction==='undo')this.renderer?.hideStrokePreview(id);else this.renderer?.restoreStrokePreview(id);this.historyTraces.push({direction:change.direction,id,at,invalidatedAt:performance.now(),kind:'published'});}
    }this.handoff?.rebase();if(this.historyTraces.length>1200)this.historyTraces.splice(0,this.historyTraces.length-1200);
  }
  get canUndo(){return this.paintPending||this.handoff?.canUndo||this.controller.canUndo;}
  get canRedo(){return this.handoff?.canRedo||(!this.pendingBranch&&this.controller.canRedo);}
  get preparesInkInWorker(){return this.renderer instanceof DrawingHost;}
  async prepareHistory(){await this.renderer?.prepareHistory();}
  resumeHistory(){this.renderer?.resumeHistory();}
  async settleStrokes(){await this.settleLogicalStrokes();await Promise.all(this.gpuFinishes.values());if(this.handoffFault)throw new Error(this.handoffFault);}
  get hasUncommittedInput(){return this.waitingForInk||this.paintPending||this.ruler.dragging||this.editPointer!==null||this.pointer!==null||(this.handoff?.pending??0)>0;}
  get hasPendingStrokes(){return this.paintPending||(this.handoff?.pending??0)>0||this.gpuFinishes.size>0;}
  get inputActive(){return !!this.editGesture?.pointEdit?.touch?.active()||this.ruler.dragging||this.editPointer!==null||this.pointer!==null||this.finishing||this.historySyncing;}
  private cancel=(e:PointerEvent)=>{
    if(e.type==='lostpointercapture'&&this.inputViewport.hasPointerCapture(e.pointerId))return;
    if(!this.deferred.replaying&&this.earlyHandles?.cancel(e.pointerId)){this.onStateChanged();return;}
    if(this.deferred.interrupt(e.type,e.pointerId)){
      this.onStateChanged();
      if(e.pointerType==='touch')this.navigation?.touchUp(e.pointerId);
      return;
    }
    const touch=this.editGesture?.pointEdit?.touch;
    if(touch?.has(e.pointerId)){
      touch.end(e.pointerId,true);
      this.editGesture?.cancel?.();
      if(!touch.active()){this.touchOutline=undefined;this.updateEditStrokeOutline();}
      return;
    }
    if(this.ruler.owns(e.pointerId)){this.ruler.cancel();return;}
    if(e.pointerId===this.heldPanPointer)this.endHeldPan();
    if(this.layerPickHold?.pointer===e.pointerId)this.cancelLayerPickHold();
    if(e.pointerId===this.editPointer){this.clearCanvasEditGestureStroke();if(this.editGesture?.pointEdit)this.updateEditStrokeOutline();}
    if(e.pointerId===this.selectionPointer){
      this.selectionPointer=null;this.selectionAnchor=null;this.selectionMode=false;this.updateSelectionOverlay();this.onSelectionChanged();return;
    }
    if(this.suppressedTouches.delete(e.pointerId))return;if(e.pointerId===this.eyedropperPointer){this.cancelSampling();return;}if(e.pointerType==='touch')this.navigation?.touchUp(e.pointerId);else this.navigation?.mouseUp(e.pointerId);if(e.pointerId===this.pointer)this.recoverInterruptedStroke(e.type);};
  private interruptInput=(event:Event)=>{
    this.earlyHandles?.cancel();
    if(this.deferred.interrupt(event.type))this.onStateChanged();
    const touch=this.editGesture?.pointEdit?.touch;
    if(touch?.active()){
      touch.cancelAll();this.touchOutline=undefined;
      this.editGesture?.cancel?.();this.updateEditStrokeOutline();
    }
    this.ruler.cancel();
    this.endHeldPan();
    this.spacePressed=false;
    this.cancelLayerPickHold();
    this.clearCanvasEditGestureStroke();
    if(this.selectionPointer!==null){this.selectionPointer=null;this.selectionAnchor=null;this.selectionMode=false;this.updateSelectionOverlay();this.onSelectionChanged();}
    this.suppressedTouches.clear();
    this.navigation?.dispose();
    this.cancelSampling();
    if(this.pointer!==null)this.recoverInterruptedStroke(event.type);
  };
  private recoverInterruptedStroke(reason:string){
    if(this.disposed||this.activeStrokeId===null||this.pointer===null||!this.target||!this.session)return;
    // A cancellation has no reliable release coordinates. Keep the last real sample.
    // finishStroke clears ownership synchronously, including on cancel followed by capture loss.
    this.finishStroke(null);
    this.onInputInterrupted(reason);
  }
  private async cancelStroke(){this.endCorrectionHold();const id=this.activeStrokeId;if(this.reservation){this.handoff?.cancel(this.reservation);this.pendingStrokeIds.delete(this.reservation);if(!this.handoff?.pending)this.pendingBranch=false;}
    this.releaseStrokeInput();
    this.finishing=true;this.onStateChanged();try{this.session?.predictions([]);await this.session?.cancel();}catch{this.status('描画を取り消せませんでした。');}finally{if(id!==null)this.renderer?.clearSeamlessPreviews(id);this.renderer?.setSeamlessPreview(false);this.finishing=false;this.onStateChanged();}}
  private quietAfter=0;
  private slowFrames=0;
  // Cosmetic and speculative work only. Never gate input, durable writes or history.
  get deferBackground(){return this.interacting||this.inputActive||performance.now()<this.quietAfter;}
  private frame=(now:number)=>{if(this.disposed)return;
    const elapsed=now-this.lastFrameAt;
    if(this.inputActive||this.viewNotificationPending||this.hasPendingStrokes){
      this.slowFrames=Math.max(0,Math.min(6,this.slowFrames+(elapsed>24?2:-1)));
      this.quietAfter=performance.now()+60+this.slowFrames*36;
    }
    this.lastFrameAt=now;this.session?.frame(now);if(this.viewNotificationPending){this.viewNotificationPending=false;this.updateViewOverlays();this.onStateChanged('view');}const pressure=!!(this.renderer as any)?.backend.previewPressure;if(pressure!==this.previewPressureShown){this.previewPressureShown=pressure;if(pressure)this.status('表示処理が混み合っています。入力を保持して線の確定を優先しています。');else if(!this.handoffFault&&!this.historySyncing)this.status('描画を続けられます。');this.onStateChanged();}
    const rendererErrors=this.renderer?.errors.length??0,sessionErrors=this.session?.errors.length??0;
    if(rendererErrors!==this.reportedFrameErrors.renderer||sessionErrors!==this.reportedFrameErrors.session){
      const increased=rendererErrors>this.reportedFrameErrors.renderer||sessionErrors>this.reportedFrameErrors.session;
      this.reportedFrameErrors={renderer:rendererErrors,session:sessionErrors};
      if(increased)this.status('描画中に問題が起きました。');
    }
    // Only pointer input, navigation or a pending stroke needs a window
    // frame. The drawing Worker drives its own GPU fences while idle.
    this.frameId=0;
    if(this.inputActive||this.viewNotificationPending||this.hasPendingStrokes||this.session?.active)this.requestFrame();
  };
  private requestFrame(){
    if(!this.disposed&&!this.frameId)this.frameId=requestAnimationFrame(this.frame);
  }
  private markPresented(){this.presentedFrames++;this.lastPresentedAt=performance.now();const diagnostic=this.canvas as HTMLCanvasElement&{__illustroPresentationFrames?:number;__illustroPresentationLastAt?:number};diagnostic.__illustroPresentationFrames=this.presentedFrames;diagnostic.__illustroPresentationLastAt=this.lastPresentedAt;}
  async inspectRendering(){
    const backend=(this.renderer as unknown as {backend?:{
      readViewport?:()=>Uint8ClampedArray|Promise<Uint8ClampedArray>;
      gl?:WebGL2RenderingContext;
    }}|null)?.backend;
    const summarize=(data:Uint8ClampedArray|Uint8Array,width:number,height:number)=>{
      let sampled=0,transparent=0,opaque=0,blackOpaque=0,whiteOpaque=0,painted=0,sumAlpha=0;
      for(let i=0;i<data.length;i+=4*16){
        const r=data[i]??0,g=data[i+1]??0,b=data[i+2]??0,a=data[i+3]??0;
        sampled++;sumAlpha+=a;
        if(a<8)transparent++;
        if(a>247)opaque++;
        if(a>247&&r<20&&g<20&&b<20)blackOpaque++;
        if(a>247&&r>235&&g>235&&b>235)whiteOpaque++;
        if(a>24&&r<170&&g<170&&b<170)painted++;
      }
      const pixel=(x:number,y:number)=>{const i=(y*width+x)*4;return Array.from(data.slice(i,i+4));};
      return {width,height,sampled,transparent,opaque,blackOpaque,whiteOpaque,painted,meanAlpha:Math.round(sumAlpha/Math.max(1,sampled)),
        corner:pixel(0,0),center:pixel(Math.floor(width/2),Math.floor(height/2))};
    };
    const diagnostics:Record<string,unknown>={display:this.displayDiagnostics,
      time:new Date().toISOString(),backend:this.backend,rendererInfo:this.renderer?.info,
      rendererErrors:[...(this.renderer?.errors??[])].slice(-8),sessionErrors:[...(this.session?.errors??[])].slice(-8),
      committedStrokes:this.controller.committedStrokeCount,rawAccepted:this.session?.rawAccepted??0,
      completeFrames:this.presentedFrames,latestGpuMetrics:this.renderer?.completions.slice(-2),
      fingerDrawing:this.fingerDrawing,previewPresent:!!(this.renderer as any)?.proxy,previewVisible:((this.renderer as any)?.proxy?.footprints.size??0)>0,previewContext:(this.renderer as any)?.proxy?.transport??null,
      browserPredictionSamples:this.session?.browserPredictions??0,
      canvasCss:{background:getComputedStyle(this.canvas).backgroundColor,opacity:getComputedStyle(this.canvas).opacity}
    };
    if(backend?.gl){diagnostics.webglContext=backend.gl.getContextAttributes();diagnostics.webglLost=backend.gl.isContextLost();diagnostics.webglError=backend.gl.getError();}
    try{if(backend?.readViewport){const p=await backend.readViewport();diagnostics.gpuArtwork=summarize(p,this.controller.document.root.width,this.controller.document.root.height);}}
    catch(e){diagnostics.gpuArtworkError=String(e);}
    try{if(this.renderer){const surfaceId=this.controller.selectedLayer.surface.descriptor.surfaceId,p=await this.renderer.read(surfaceId);diagnostics.selectedRasterSurface={surfaceId,...summarize(p,this.controller.document.root.width,this.controller.document.root.height)};}}
    catch(e){diagnostics.selectedRasterSurfaceError=String(e);}
    try{
      const bitmap=await createImageBitmap(this.canvas);
      try{
        const tmp=document.createElement('canvas');tmp.width=this.canvas.width;tmp.height=this.canvas.height;
        const ctx=tmp.getContext('2d',{willReadFrequently:true});
        if(ctx){ctx.drawImage(bitmap,0,0);diagnostics.gpuVisibleCanvas=summarize(ctx.getImageData(0,0,tmp.width,tmp.height).data,tmp.width,tmp.height);}
      }finally{bitmap.close();}
    }catch(e){diagnostics.gpuVisibleCanvasError=String(e);}
    return diagnostics;
  }
  private clampPredicted(last:Sample,predicted:Sample[],r:DOMRect){if(!predicted.length)return[];const target=this.target??this.controller.target(),maxLead=Math.max(1,target.width/Math.max(1,r.width)*3),out:Sample[]=[];let anchor=last;for(const p of predicted){let x=p.x,y=p.y;const dx=x-anchor.x,dy=y-anchor.y,d=Math.hypot(dx,dy);if(d>maxLead){const k=maxLead/d;x=anchor.x+dx*k;y=anchor.y+dy*k;}out.push({...p,x,y});anchor={...p,x,y};}return out;}
  async syncHistory(change:EditorHistoryChange){await this.syncHistoryBatch([change]);}
  async syncHistoryBatch(changes:readonly EditorHistoryChange[],restoreHead?:()=>Promise<void>){
    if(!changes.length)return;if(!this.session)throw new Error('Renderer is not initialized');if(this.pointer!==null||this.finishing||this.historySyncing)throw new Error('History is busy');
    this.historySyncing=true;this.onStateChanged();try{
      // Pure ink leaves stack, clipping, masks and styles untouched.
      // A first stroke that materializes a layer still synchronizes it.
      if(changes.some(c=>c.operations.some(op=>op.kind!=='brush.stroke')))this.syncLayerStack();
      const steps:import('@illustro/brush-rt').DerivedHistoryStep[]=[];
      for(const change of changes){const operations=change.direction==='undo'?[...change.operations].reverse():change.operations;
        for(const operation of operations){if(operation.kind!=='brush.stroke')continue;steps.push({direction:change.direction,record:this.strokeRecord(operation),keys:this.runtimeKeys(operation),surfaceKey:this.surfaceForOperation(operation,change.direction==='undo'?change.fromRevision:change.toRevision)});}
      }if(!steps.length&&changes.every(change=>change.operations.length>0&&change.operations.every(op=>op.kind==='layer.metadata'||op.kind==='layer.add-raster')))return;
      try{await this.session.navigateDerived(steps);}catch(error){
        // A remote error crosses postMessage as String(error). Only this
        // exact cache miss is recoverable from the authoritative artwork.
        if(!(error instanceof Error)||!/^(?:Error: )?Raster baseline restore required$/.test(error.message))throw error;
        // A cold GPU history cache cannot rebuild a baked patch from brush
        // records alone. Restore the authoritative Core head only on a miss;
        // normal before/after-image Undo/Redo keeps its fast path.
        this.historySyncing=false;
        this.renderer?.resumeHistory();
        if(restoreHead)await restoreHead();
        else await this.restoreDocumentProjection();
      }
    }finally{this.historySyncing=false;this.onStateChanged();}
  }
  async captureProjectionCache(revisionId:string):Promise<ProjectionCacheV1>{
    if(!this.renderer||!this.session)throw new Error('Renderer is not initialized');if(this.busy||this.controller.document.head!==revisionId)throw new Error('Projection cache capture is stale');
    const root=this.controller.document.root,layers:Array<{surfaceId:string;pixels:Uint8Array}>=[];
    for(const layer of this.controller.layers){
      if(this.busy||this.controller.document.head!==revisionId)throw new Error('Projection cache capture is stale');
      const pixels=await this.renderer.read(layer.surface.descriptor.surfaceId);layers.push({surfaceId:layer.surface.descriptor.surfaceId,pixels:new Uint8Array(pixels)});
    }
    if(this.busy||this.controller.document.head!==revisionId)throw new Error('Projection cache capture is stale');
    return Object.freeze({version:1 as const,revisionId,width:root.width,height:root.height,layers:Object.freeze(layers.map(layer=>Object.freeze(layer)))});
  }
  async captureProjectionDelta(revisionId:string,operations?:readonly SemanticOperation[],baseRevisionId?:RevisionId):Promise<ProjectionCheckpointDeltaV2>{
    if(!this.renderer||!this.session)throw new Error('Renderer is not initialized');if(this.busy||this.controller.document.head!==revisionId)throw new Error('Projection checkpoint capture is stale');
    const started=performance.now(),root=this.controller.document.root,bySurface=new Map<string,Set<string>>(),backend=(this.renderer as unknown as {backend?:any}).backend;
    // A verified adjacent checkpoint and the same reversible patch used by
    // restoreDocumentProjection suffice, including erased tiles on Undo.
    const base=baseRevisionId;
    const edge=base&&this.backend!=='canvas2d'?this.changeBetween(base,revisionId as RevisionId):undefined;
    if(edge){
      const source=edge.to===revisionId?edge.delta.next:edge.delta.previous;
      const changed=edge.delta.changed?new Set(edge.delta.changed):null;
      const tiles=source.filter(t=>!changed||changed.has(t.key))
        .map(t=>({surfaceId:edge.surfaceId,key:t.key,pixels:t.pixels}));
      this.checkpointMetrics.captures++;this.checkpointMetrics.edgeCaptures++;this.checkpointMetrics.tiles+=tiles.length;
      this.checkpointMetrics.lastMs=performance.now()-started;
      return {version:2,replace:false,baseRevisionId:base!,revisionId,width:root.width,height:root.height,
        tileSize:TILE,surfaceIds:this.controller.layers.map(layer=>layer.surface.descriptor.surfaceId),tiles};
    }
    const changed=base&&operations===undefined&&this.backend!=='canvas2d'?resolvedChanges(this.controller.document,base):undefined;
    if(!changed)await this.renderer.drain(false);
    const valid=()=>!this.disposed&&!this.busy&&this.controller.document.head===revisionId;
    if(!valid())throw new Error('Projection checkpoint capture is stale');
    if(changed){
      for(const [surfaceId,keys] of changed)bySurface.set(surfaceId,keys);
    }else if(operations===undefined){
      const active=new Set(this.controller.layers.map(layer=>layer.surface.descriptor.surfaceId));
      for(const tile of backend.tiles.values()){if(!active.has(tile.surfaceKey))continue;const keys=bySurface.get(tile.surfaceKey)??new Set<string>();keys.add(tile.key);bySurface.set(tile.surfaceKey,keys);}
    }else for(const operation of operations){
      for(const footprint of operation.dirtyFootprint){
        if(!root.hasLayer(footprint.layerId))continue;
        const surfaceId=root.getLayer(footprint.layerId).surface.descriptor.surfaceId,set=bySurface.get(surfaceId)??new Set<string>();bySurface.set(surfaceId,set);
        const x0=footprint.tileX*CANONICAL_TILE_SIZE+footprint.bounds.x0,y0=footprint.tileY*CANONICAL_TILE_SIZE+footprint.bounds.y0,x1=footprint.tileX*CANONICAL_TILE_SIZE+footprint.bounds.x1,y1=footprint.tileY*CANONICAL_TILE_SIZE+footprint.bounds.y1;
        const minX=Math.max(0,Math.floor(x0/TILE)),minY=Math.max(0,Math.floor(y0/TILE)),maxX=Math.min(Math.ceil(root.width/TILE)-1,Math.ceil(x1/TILE)-1),maxY=Math.min(Math.ceil(root.height/TILE)-1,Math.ceil(y1/TILE)-1);
        for(let y=minY;y<=maxY;y++)for(let x=minX;x<=maxX;x++)set.add(x+','+y);
      }
    }
    const tiles:Array<{surfaceId:string;key:string;pixels:Uint8Array}>=[],requests=[...bySurface].flatMap(([surfaceId,keys])=>[...keys].map(key=>({surfaceId,key})));
    const pair=this.fillPair;
    const known=pair?.to===revisionId?pair.delta.next:pair?.from===revisionId?pair.delta.previous:[];
    const replacements=new Map(known.map(tile=>[tile.key,tile.pixels]));
    const copies=new Map<Uint8Array,Uint8Array>();
    const resolved=resolvedTileSource(this.controller.document,this.controller.layers);
    const pending=requests.filter(request=>{
      const pixels=request.surfaceId===pair?.surfaceId?replacements.get(request.key):undefined;
      if(!pixels)return true;
      // Checkpoint ownership transfers to another worker. Never detach history.
      let copy=copies.get(pixels);
      if(!copy)copies.set(pixels,copy=pixels.slice());
      tiles.push({...request,pixels:copy});return false;
    });
    let slice=performance.now();
    for(let offset=0;offset<pending.length;offset+=16){
      if(!valid())throw new Error('Projection checkpoint capture is stale');
      const batch=pending.slice(offset,offset+16).filter(request=>{
        const pixels=resolved(request);
        if(!pixels)return true;
        tiles.push({...request,pixels});return false;
      });
      if(batch.length){
        tiles.push(...await readGpuTiles(backend,batch,valid,true));this.checkpointMetrics.batches++;
      }
      // A synchronous cache hit needs no timer. Yield before a long run
      // of copies can interfere with input, and recheck the captured head.
      if(offset+16<pending.length&&(batch.length||performance.now()-slice>=4)){
        await new Promise<void>(resolve=>setTimeout(resolve,0));slice=performance.now();
      }
    }
    this.checkpointMetrics.captures++;this.checkpointMetrics.tiles+=tiles.length;this.checkpointMetrics.bytes+=tiles.length*TILE*TILE*4;this.checkpointMetrics.lastMs=performance.now()-started;
    if(this.busy||this.controller.document.head!==revisionId)throw new Error('Projection checkpoint capture is stale');
    return Object.freeze({version:2 as const,ownsPixels:true,replace:operations===undefined&&!changed,...(base?{baseRevisionId:base}:{}),revisionId,width:root.width,height:root.height,tileSize:TILE,surfaceIds:Object.freeze(this.controller.layers.map(layer=>layer.surface.descriptor.surfaceId)),tiles:Object.freeze(tiles.map(tile=>Object.freeze(tile)))});
  }
  /** Build a small artwork preview from occupied GPU tiles, without allocating full-size layer bitmaps. */
  async captureWorkThumbnail():Promise<Blob>{
    if(!this.renderer||this.busy||this.disposed)throw new Error('描画処理が完了していません。');
    await this.renderer.drain(false);
    if(this.busy||this.disposed)throw new Error('描画状態が変更されました。');
    const root=this.controller.document.root,scale=Math.min(1,320/root.width,240/root.height);
    const width=Math.max(1,Math.round(root.width*scale)),height=Math.max(1,Math.round(root.height*scale));
    const output=new OffscreenCanvas(width,height),context=output.getContext('2d');
    if(!context)throw new Error('Thumbnail 2D canvas unavailable');
    const backend=(this.renderer as unknown as {backend?:any}).backend;
    if(!backend?.tiles?.values)throw new Error('GPU tile snapshot unavailable');
    const occupied=[...backend.tiles.values()] as {key:string;surfaceKey:string;x:number;y:number}[];
    const resolved=resolvedTileSource(this.controller.document,this.controller.layers);
    const tileCanvas=new OffscreenCanvas(TILE,TILE),tileContext=tileCanvas.getContext('2d');
    if(!tileContext)throw new Error('Thumbnail tile canvas unavailable');
    for(const layer of this.controller.layers){
      if(!root.isLayerVisible(layer.id)||layer.opacity<=0)continue;
      const key=layer.surface.descriptor.surfaceId;
      const tiles=occupied.filter(tile=>tile.surfaceKey===key);
      if(!layer.baseColor&&!tiles.length)continue;
      const layerCanvas=new OffscreenCanvas(width,height),layerContext=layerCanvas.getContext('2d');
      if(!layerContext)throw new Error('Thumbnail layer canvas unavailable');
      if(layer.baseColor==='white'){layerContext.fillStyle='#fff';layerContext.fillRect(0,0,width,height);}
      const revision=this.controller.document.head,valid=()=>!this.busy&&!this.disposed&&this.controller.document.head===revision;
      for(let offset=0;offset<tiles.length;offset+=16){
        if(!valid())throw Error('Thumbnail became stale');
        const batch=tiles.slice(offset,offset+16),requests=batch.map(tile=>({surfaceId:key,key:tile.key}));
        const known=requests.map(resolved),pending=requests.filter((_,i)=>!known[i]);
        const read=pending.length?await readGpuTiles(backend,pending,valid,true):[];
        let next=0;
        for(let index=0;index<batch.length;index++){const tile=batch[index]!,pixels=known[index]??read[next++]!.pixels;
          const imageData=new ImageData(new Uint8ClampedArray(pixels.buffer as ArrayBuffer,pixels.byteOffset,pixels.byteLength),TILE,TILE);tileContext.putImageData(imageData,0,0);
          layerContext.drawImage(tileCanvas,tile.x*scale,tile.y*scale,TILE*scale,TILE*scale);
        }
        if(offset+16<tiles.length)await new Promise<void>(resolve=>setTimeout(resolve,0));
      }
      context.globalAlpha=layer.opacity;context.drawImage(layerCanvas,0,0);
    }
    if(this.busy||this.disposed)throw new Error('Thumbnail became stale');
    return output.convertToBlob({type:'image/png'});
  }
  /** Small selection clipboard copy without a full-size GPU readback. */
  async captureDocumentLayerRegion(id:LayerId,area:TileCaptureArea,allowEditPreview=false):Promise<Uint8ClampedArray|null>{
    // A canvas edit gesture has only coordinates until release. Reading its
    // source tiles is safe during this gesture, alongside no actual paint.
    const blocked=()=>this.busy&&!(allowEditPreview&&this.editPointer!==null&&this.pointer===null&&
      !this.finishing&&!this.historySyncing&&!this.hasPendingStrokes);
    if(!this.renderer||blocked()||this.disposed)throw Error('処理中のレイヤーの画素を読み取れません。');
    const host=this.renderer as unknown as Parameters<typeof captureLayerRegion>[0];
    if(typeof host.inspect!=='function'||typeof host.backend?.readTiles!=='function')return null;
    const root=this.controller.document.root,revision=this.controller.document.head;
    if(!root.hasLayer(id))throw Error('コピー対象のレイヤーが見つかりません。');
    const doc=this.controller.document,renderer=this.renderer;
    const valid=()=>!this.disposed&&!blocked()&&this.renderer===renderer&&this.controller.document===doc&&doc.head===revision;
    if(host.remote){
      const plan=doc.rasterRegion(id,area,revision);
      if(plan){
        const pixels=await readRasterRegion(host,plan,area,valid);
        if(!valid())throw Error('コピー中に作品が変更されました。');
        return new Uint8ClampedArray(pixels.buffer as ArrayBuffer,pixels.byteOffset,pixels.byteLength);
      }
    }
    else{
      const resolved=await resolvedLayerRegion(doc,id,area,valid);
      if(resolved)return resolved;
    }
    return captureLayerRegion(host,root.getLayer(id).surface.descriptor.surfaceId,
      root.width,root.height,area,valid);
  }
  /** Read an editable group without one full canvas RGBA buffer per layer.
   * Unsupported renderer implementations still use captureDocumentLayers. */
  async captureDocumentLayerTiles(ids:ReadonlySet<LayerId>):Promise<Map<LayerId,RasterPixelTiles>|null>{
    if(!this.renderer||this.busy)throw new Error('画像を変更できません。描画終了後に操作してください。');
    const host=this.renderer as unknown as Parameters<typeof captureSelectedLayerTiles>[0];
    if(typeof host.inspect!=='function'||typeof host.backend?.readTiles!=='function')return null;
    const revision=this.controller.document.head,root=this.controller.document.root;
    const valid=()=>!this.disposed&&!this.busy&&this.controller.document.head===revision;
    const result=new Map<LayerId,RasterPixelTiles>();
    for(const id of ids){
      if(!root.hasLayer(id))throw Error('コピー対象のレイヤーが見つかりません。');
      const layer=root.getLayer(id),surfaceId=layer.surface.descriptor.surfaceId;
      const resolved=host.remote&&!layer.baseColor&&!layer.imageLink&&!layer.editable&&!layer.lineRegions&&
        layer.surface.descriptor.sampleEncoding==='rgba.unorm8.v1'&&!layer.surface.hasMutations();
      const tiles=resolved?this.controller.document.readBaseRasterTiles(id,revision):
        await captureSelectedLayerTiles(host,surfaceId,root.width,root.height,valid);
      result.set(id,{x:0,y:0,width:root.width,height:root.height,tileSize:128,tiles});
    }
    if(!valid())throw Error('コピー中に作品が変更されました。');
    return result;
  }
  // Use the same nonblocking, size-checked tile port as projection checkpoints.
  // No speculative read while a stroke is settling or a history change is active.
  async readFillTiles(requests:readonly TileReadRequest[],head:RevisionId){
    const renderer=this.renderer;
    const valid=()=>!this.disposed&&renderer===this.renderer&&this.controller.document.head===head&&
      !this.hasPendingStrokes&&!this.historySyncing&&this.pointer===null&&!this.finishing;
    const backend=(renderer as unknown as {backend?:{readTiles?:unknown}}|null)?.backend;
    if(!valid()||this.backend!=='WebGL2'||typeof backend?.readTiles!=='function')return null;
    try{return await readGpuTiles(backend,requests,valid);}
    catch{
      if(!valid())throw Error('参照する絵が変わりました。塗り直してください。');
      return null; // Retry through the renderer's ordinary layer read.
    }
  }
  // The edit pointer draws a guide only. Never start another renderer for it.
  private fillRead?:{head:RevisionId;id:LayerId;pixels:Promise<Uint8Array|null>};
  fillReference(id:LayerId):Promise<Uint8Array|null>{
    const head=this.controller.document.head;
    if(this.fillRead?.head===head&&this.fillRead.id===id)return this.fillRead.pixels;
    const previous=this.fillRead,doc=this.controller.document,root=doc.root,{width,height}=root;
    const next=root.getLayer(id).surface;
    const pixels=(async()=>{
      const full=async()=>{
        if(this.pointer!==null||this.finishing||this.historySyncing||this.hasPendingStrokes)
          throw new Error('描画終了後に操作してください。');
        // Worker read() drains the queue and packs only occupied tiles.
        if(this.renderer&&this.backend!=='canvas2d'&&root.getLayer(id).baseColor!=='white'){
          const snapshot=await this.renderer.read(next.descriptor.surfaceId);
          return new Uint8Array(snapshot.buffer as ArrayBuffer,snapshot.byteOffset,snapshot.byteLength);
        }
        return this.captureDocumentLayers(new Set([id]),true).then(rows=>rows.get(id)??null);
      };
      if(!previous||previous.id!==id||!doc.hasRevision(previous.head)||!this.renderer)return full();
      const old=doc.revision(previous.head).root;
      if(!old.hasLayer(id)||old.width!==width||old.height!==height||root.getLayer(id).baseColor==='white')return full();
      const last=old.getLayer(id).surface,surfaceId=next.descriptor.surfaceId;
      if(last.descriptor.surfaceId!==surfaceId||last.descriptor.sampleEncoding!==next.descriptor.sampleEncoding)return full();
      const prior=await previous.pixels.catch(()=>null);
      if(!prior)return full();
      const dirty:number[]=[],requests:{key:string;surfaceId:string}[]=[];
      const cols=Math.ceil(width/256);
      for(let y=0;y<height/256;y++)for(let x=0;x<cols;x++){
        if(last.getValue(x,y)===next.getValue(x,y))continue;
        dirty.push(y*cols+x);
        for(let j=y*2;j<y*2+2&&j*128<height;j++)for(let i=x*2;i<x*2+2&&i*128<width;i++)
          requests.push({key:i+','+j,surfaceId});
      }
      if(!dirty.length)return prior;
      const pair=this.changeBetween(previous.head,head);
      const tiles=pair?.surfaceId===surfaceId?(previous.head===pair.from&&head===pair.to?pair.delta.next:
        previous.head===pair.to&&head===pair.from?pair.delta.previous:null):null;
      const valid=()=>!this.disposed&&!this.hasPendingStrokes&&!this.historySyncing&&this.pointer===null&&!this.finishing&&doc.head===head;
      const host=this.renderer as unknown as Parameters<typeof captureSelectedLayerTiles>[0];
      let result:Uint8Array|null;
      if(!tiles&&(requests.length>32||typeof host.backend?.readTiles!=='function'))result=await full();
      else{
        result=prior.slice();
        const apply=(key:string,bytes:Uint8Array)=>{
          const [u=0,v=0]=key.split(',').map(Number),x=u*128,y=v*128,w=Math.min(128,width-x);
          for(let j=0;j<128&&j+y<height;j++)result!.set(bytes.subarray(512*j,512*j+w*4),((y+j)*width+x)*4);
        };
        if(tiles)for(const tile of tiles)apply(tile.key,tile.pixels);
        else{
          await host.drain();
          for(let i=0;i<requests.length;i+=16)for(const tile of await readGpuTiles(host.backend,requests.slice(i,i+16),valid))apply(tile.key,tile.pixels);
        }
      }
      if(result)registerFillUpdate(result,prior,dirty);
      return result;
    })();
    this.fillRead={head,id,pixels};
    void pixels.catch(()=>{if(this.fillRead?.pixels===pixels)delete this.fillRead;});
    return pixels;
  }
  // Entries are evictable accelerators only. Count each shared solid once.
  private readonly recentChanges=new Map<RevisionId,{from:RevisionId;to:RevisionId;surfaceId:string;delta:Delta;bytes:number}>();
  private recentBytes=0;
  private get fillPair(){return this.recentChanges.get(this.controller.document.head)??[...this.recentChanges.values()].findLast(p=>p.from===this.controller.document.head);}
  private changeBetween(from:RevisionId,to:RevisionId){
    const forward=this.recentChanges.get(to);
    if(forward?.from===from)return forward;
    const reverse=this.recentChanges.get(from);
    return reverse?.from===to?reverse:undefined;
  }
  // A settled, cached tile change goes through restore(), which already
  // drains the worker before touching the projection. Keep the separate
  // prepare barrier for live input, cold replay and structural edits.
  canRestoreRasterChange(change:EditorHistoryChange){
    return this.preparesInkInWorker&&!this.busy&&!this.hasUncommittedInput&&this.backend==='WebGL2'&&
      change.changed&&change.operations.some(op=>op.kind==='layer.snapshot'&&op.parameters.partialRaster===true)&&
      change.operations.every(op=>op.kind==='layer.snapshot'||op.kind==='layer.metadata')&&
      !!this.changeBetween(change.fromRevision,change.toRevision);
  }
  rememberRasterChange(from:RevisionId,to:RevisionId,surfaceId:string,delta:Delta){
    const buffers=new Set([...delta.previous,...delta.next].map(tile=>tile.pixels.buffer));
    let bytes=delta.overlay?.runs.byteLength??0;
    for(const buffer of buffers)bytes+=buffer.byteLength;
    const limit=32*1024*1024;
    if(bytes>limit)return;
    this.recentBytes-=this.recentChanges.get(to)?.bytes??0;
    this.recentChanges.set(to,{from,to,surfaceId,delta,bytes});
    this.recentBytes+=bytes;
    while(this.recentBytes>limit||this.recentChanges.size>12){
      const first=this.recentChanges.values().next().value!;
      this.recentBytes-=first.bytes;this.recentChanges.delete(first.to);
    }
  }
  async captureDocumentLayers(ids?:ReadonlySet<LayerId>,duringFill=false){if(!this.renderer||(duringFill?this.pointer!==null||this.finishing||this.historySyncing||this.hasPendingStrokes:this.busy))throw new Error('画像を変更できません。描画終了後に操作してください。');
    const doc=this.controller.document,head=doc.head;
    const result=new Map<ReturnType<EditorController['target']>['layerId'],Uint8Array>();
    // Each remote read drains its own queue. Local backends still require
    // an explicit drain. Never transfer the immutable fill source itself.
    if(!(this.renderer as any).remote)await this.renderer.drain();
    for(const layer of this.controller.layers){
      if(ids&&!ids.has(layer.id))continue;
      const ref=this.fillRead;
      if(ref&&ref.head===head&&ref.id===layer.id&&!duringFill&&layer.baseColor!=='white'){
        const bytes=await ref.pixels.catch(()=>null);
        if(bytes&&doc.head===head&&bytes.length===doc.root.width*doc.root.height*4){
          result.set(layer.id,bytes.slice());continue;
        }
      }
      if(layer.baseColor==='white'){
        result.set(layer.id,new Uint8Array(doc.root.width*doc.root.height*4).fill(255));continue;
      }
      const renderer=this.renderer,host=renderer as unknown as Parameters<typeof readRasterRegion>[0];
      if(host.remote){
        const area={x:0,y:0,width:doc.root.width,height:doc.root.height};
        const plan=doc.rasterRegion(layer.id,area,head);
        // Dense unbaked work uses the renderer's native 64-tile atlas.
        // Otherwise avoid moving an entire image across the worker port.
        if(plan&&plan.missing.length<=64){
          const valid=()=>!this.disposed&&this.renderer===renderer&&this.controller.document===doc&&
            doc.head===head&&!this.hasPendingStrokes&&!this.historySyncing&&!this.finishing&&this.pointer===null;
          const snapshot=await readRasterRegion(host,plan,area,valid);
          if(!valid())throw Error('画像の取得中に作品が変更されました。');
          result.set(layer.id,snapshot);continue;
        }
      }
      const snapshot=await this.renderer.read(layer.surface.descriptor.surfaceId);
      const bytes=new Uint8Array(snapshot.buffer as ArrayBuffer,snapshot.byteOffset,snapshot.byteLength);
      result.set(layer.id,bytes);
    }
    return result;
  }
  // A newly created white work already has exact canonical white tiles.
  // Populate the new drawing worker directly instead of reconstructing a
  // full-size geometry projection and uploading it a second time.
  // Saved/recovered documents deliberately continue using normal restoration.
  async seedFreshWhiteBackground(surfaceKey:string){
    if(!this.renderer||!this.session)throw new Error('Renderer is not initialized');
    if(!this.controller.layers.some(layer=>layer.surface.descriptor.surfaceId===surfaceKey))throw new Error('White background layer missing');
    const host=this.renderer as unknown as {call?:(method:string,args:unknown)=>Promise<unknown>;update?:(state:unknown)=>void;worker?:Worker};
    if(!host.call||!host.update)throw new Error('Drawing worker cannot seed the new background');
    const monitor=(event:MessageEvent)=>{
      if(event.data?.type==='white-seed-stage'){const recorder=window as unknown as {__illustroWhiteSeedStage?:unknown;__illustroWhiteSeedStages?:unknown[]};recorder.__illustroWhiteSeedStage=event.data;(recorder.__illustroWhiteSeedStages??=[]).push(event.data);}
    };
    if(new URLSearchParams(location.search).has('perf'))host.worker?.addEventListener('message',monitor);
    try{host.update(await host.call('restore',{entries:[],cache:null,geometry:true,solidWhiteSurfaceKey:surfaceKey}));}
    finally{host.worker?.removeEventListener('message',monitor);}
  }
  // Immutable surface objects are shared by revisions. Keep a small working
  // set of decoded sparse seeds. Never retain additional full document buffers.
  private readonly seeds=new Map<object,{
    tiles:ReturnType<EditorController['document']['readBaseRasterTiles']>;bytes:number;width:number;height:number;reusable:boolean;
  }>();
  private seedBytes=0;
  private historySeed(id:LayerId,packed=false){
    const doc=this.controller.document,{width,height}=doc.root;
    const key=doc.root.getLayer(id).surface,hit=this.seeds.get(key);
    if(hit){
      this.seeds.delete(key);
      if(hit.width===width&&hit.height===height){
        // A second renderer (for instance during recovery) may need
        // its input for longer than a synchronous postMessage.
        if(!packed)hit.reusable=false;
        this.seeds.set(key,hit);return hit.tiles;
      }
      this.seedBytes-=hit.bytes;
    }
    const tiles=doc.readBaseRasterTiles(id,doc.head,'replay',undefined,packed);
    // Include all padding and unused slots in the same cache budget.
    const size=TILE*TILE*4,page=tiles[0]?.pixels.buffer;
    const bytes=page&&page.byteLength>size?page.byteLength:tiles.length*size;
    const limit=((navigator as Navigator&{deviceMemory?:number}).deviceMemory??0)>=8?64*1024*1024:24*1024*1024;
    if(bytes&&bytes<=limit){
      while(this.seedBytes+bytes>limit||this.seeds.size>=32){
        const oldest=this.seeds.keys().next().value!;
        this.seedBytes-=this.seeds.get(oldest)!.bytes;this.seeds.delete(oldest);
      }
      this.seeds.set(key,{tiles,bytes,width,height,reusable:packed});this.seedBytes+=bytes;
    }
    return tiles;
  }
  private takeSeedPage(length:number){
    // WebGL replay seeds are sent by structured clone. Once the worker has
    // consumed the seed the host copy is a disposable cache, never a Core
    // block or an undo record. Remove it before lending the whole page.
    if(!this.hasDrawingWorker||length<8*1024*1024)return;
    for(const [key,seed] of this.seeds){
      const page=seed.tiles[0]?.pixels.buffer;
      if(seed.reusable&&page instanceof ArrayBuffer&&page.byteLength>=length&&page.byteLength<=length*1.5){
        this.seeds.delete(key);
        this.seedBytes-=seed.bytes;
        return page;
      }
    }
  }
  // Only an exclusive transfer from an already finished transform may be
  // recycled here. Never use a cached image, stroke, or history buffer.
  private projectionBuffer:WeakRef<ArrayBuffer>|undefined;
  offerProjectionBuffer(buffer:ArrayBuffer){
    if(!this.disposed&&this.backend==='WebGL2'&&typeof WeakRef==='function')
      this.projectionBuffer=new WeakRef(buffer);
  }
  private projectRaster(from:RevisionId,to:RevisionId,through:readonly RevisionId[]=[]){
    const doc=this.controller.document;
    if(this.backend!=='WebGL2')return doc.rasterTransition(from,to,through);
    const port=this.session as unknown as {takeRasterBuffer?:(n:number)=>ArrayBuffer|undefined};
    // Resolve the exact two endpoints even if another Undo arrives while
    // copying the tiles. The publication barrier preserves their order.
    const retired=this.projectionBuffer?.deref();
    this.projectionBuffer=undefined;
    const take=(length:number)=>retired&&retired.byteLength>=length&&retired.byteLength<=length*1.5
      ?retired:port?.takeRasterBuffer?.(length)??this.takeSeedPage(length);
    const steps=doc.rasterTransitionSteps(from,to,through,true,take);
    return finishRaster(steps,()=>{
      if(this.disposed||doc!==this.controller.document)throw Error('作品が切り替わりました。');
    });
  }
  // A burst of consecutive raster edits on one surface needs only the last
  // version of each touched tile. Never compose cached preview stamps.
  private historyPatch(changes:readonly EditorHistoryChange[],to:RevisionId){
    if(changes.length<2)return;
    const from=changes[0]!.fromRevision;
    if(from===to||changes.at(-1)!.toRevision!==to||
      changes.some((c,i)=>i>0&&c.fromRevision!==changes[i-1]!.toRevision))return;
    // The fast ring is disposable. For a longer or reopened run, prove that
    // each step belongs to the same surface before resolving just the endpoints.
    const cold=()=>this.projectRaster(from,to,changes.slice(1).map(c=>c.fromRevision));
    let revision=from,surfaceId:string|undefined;
    const tiles=new Map<string,Delta['next'][number]>();
    for(const change of changes){
      if(change.fromRevision!==revision)return;
      const pair=this.changeBetween(revision,change.toRevision);
      if(!pair)return cold();
      if(surfaceId!==undefined&&surfaceId!==pair.surfaceId)return;
      surfaceId=pair.surfaceId;
      const changed=pair.delta.changed?new Set(pair.delta.changed):null;
      for(const tile of revision===pair.from?pair.delta.next:pair.delta.previous)
        if(!changed||changed.has(tile.key))tiles.set(tile.key,tile);
      revision=change.toRevision;
    }
    if(surfaceId&&revision===to&&from!==to&&tiles.size)return {from,to,surfaceId,tiles:[...tiles.values()]};
  }
  // Live paint supplies the exact layer tiles. Neither this projection nor
  // reading the immutable layer should exclude an incoming wet pointer.
  async readPaintBlock(surfaceId:string,area:TileCaptureArea){
    const backend=(this.renderer as unknown as {backend:{readTiles:(req:{key:string;surfaceId:string}[])=>Promise<Delta['next']>}}).backend;
    const requests=[];
    for(let y=0;y<area.height;y+=TILE)for(let x=0;x<area.width;x+=TILE)
      requests.push({key:((area.x+x)/TILE)+','+((area.y+y)/TILE),surfaceId});
    const tiles=await backend.readTiles(requests);
    const out=new Uint8ClampedArray(area.width*area.height*4);
    for(const tile of tiles){
      const [tx,ty]=tile.key.split(',').map(Number),x=tx!*TILE-area.x,y=ty!*TILE-area.y;
      const w=Math.min(TILE,area.width-x),h=Math.min(TILE,area.height-y);
      for(let row=0;row<h;row++)out.set(tile.pixels.subarray(row*TILE*4,(row*TILE+w)*4),((y+row)*area.width+x)*4);
    }
    return out;
  }
  // On a single layer over plain paper, a replacement canvas is already
  // the final composite. Avoid waiting for GPU readback, upload and fences.
  // More complex scenes always use the real layer compositor.
  private readonly paintCanvases=new Map<string,HTMLCanvasElement>();
  private gpuPaint=false;
  showPaperBlock(area:TileCaptureArea,pixels:Uint8ClampedArray,damage?:TileCaptureArea){
    if(this.disposed||this.view?.seamless||!this.view||this.backend==='canvas2d'||
      (this.renderer as any)?.backend.viewTransform?.[14]>.5)return false;
    const key=area.x+','+area.y;
    let canvas=this.paintCanvases.get(key);
    if(!canvas){
      if(this.paintCanvases.size>=64)return false;
      canvas=document.createElement('canvas');
      canvas.width=area.width;canvas.height=area.height;
      canvas.setAttribute('aria-hidden','true');
      canvas.dataset.docX=String(area.x);canvas.dataset.docY=String(area.y);
      canvas.style.cssText='position:absolute;pointer-events:none;left:0;top:0;transform-origin:0 0;z-index:3;background:#fff';
      this.sizeDocumentPatch(canvas);
      this.positionDocumentOverlay(canvas);
      this.inputViewport.append(canvas);
      this.paintCanvases.set(key,canvas);
      damage=undefined; // The backing store is empty after creation.
    }
    // This replacement receives CPU pixels only. Keep its backing store
    // independent of the document GPU queue during first-use compilation.
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    if(!ctx)return false;
    const image=new ImageData(new Uint8ClampedArray(pixels.buffer as ArrayBuffer,pixels.byteOffset,pixels.length),area.width,area.height);
    if(damage)ctx.putImageData(image,0,0,damage.x-area.x,damage.y-area.y,damage.width,damage.height);
    else ctx.putImageData(image,0,0);
    return true;
  }
  private clearPaperBlocks(){
    for(const canvas of this.paintCanvases.values())canvas.remove();
    this.paintCanvases.clear();
  }
  showPaintTiles(surfaceId:string,tiles:Delta['next'],above=false,clear=false){
    if(this.disposed)return;
    if(clear)this.clearPaperBlocks();
    if(!this.gpuPaint&&!tiles.length)return;
    this.gpuPaint=tiles.length>0;
    (this.renderer as unknown as Pick<CpuDrawingHost,'paintTiles'>).paintTiles(surfaceId,tiles,above,clear);
  }
  // Revisit either side of a fill/transform without scanning the full
  // history. Key by immutable revision identity, never by layer or index.
  private replayViews=new WeakMap<object,{entries:ProjectedRecord[];needsSeed:boolean}>();
  private replayViewCount=0;
  private paintIndex:{head:RevisionId;entries:ProjectedRecord[]}|null=null;
  async restoreDocumentProjection(cache?:ProjectionCache,from?:RevisionId,changes?:readonly EditorHistoryChange[],
      paint?:{base:RevisionId;surfaceId:string;tiles:Delta['next'];keepLive:boolean},verifiedEpoch?:string,staging?:GpuRenderer){
    const renderer=staging??this.renderer,session=staging?(staging as any).session:this.session;
    if(!this.session||!this.renderer)throw new Error('Renderer is not initialized');if(this.busy&&!paint)throw new Error('Renderer is busy');
    const started=performance.now();if(!paint&&!staging){this.historySyncing=true;this.onStateChanged();}
    try{
      if(!staging)this.syncLayerStack();
      // Contiguous wet revisions only materialize touched blocks. Reduce
      // the previous replay index instead of walking the whole history.
      const prior=paint&&this.paintIndex?.head===paint.base?this.paintIndex.entries:null;
      if(!staging)this.paintIndex=null;
      const revision=changes?.length&&!cache&&!paint?this.controller.document.currentRevision:null;
      const known=revision?this.replayViews.get(revision):undefined;
      const plan=prior||known?null:this.controller.document.rasterReplayPlan();
      const root=this.controller.document.root;
      const geometry=!!plan?.followsGeometry;
      const needsSeed=known?.needsSeed??(!!paint||geometry||this.controller.layers.some(layer=>plan?.seededLayers.has(layer.id)));
      ((renderer as any).proxy)?.setEnabled(!needsSeed);
      const entries:ProjectedRecord[]=known?.entries??[];
      if(prior&&paint){
        const block=(key:string)=>{
          const [x,y]=key.split(',').map(Number);
          return Math.floor(x!*TILE/CANONICAL_TILE_SIZE)+','+Math.floor(y!*TILE/CANONICAL_TILE_SIZE);
        };
        const changed=new Set(paint.tiles.map(t=>block(t.key)));
        for(const entry of prior){
          if(entry.surfaceKey!==paint.surfaceId){entries.push(entry);continue;}
          const keys=entry.keys.filter(key=>!changed.has(block(key)));
          if(keys.length)entries.push(keys.length===entry.keys.length?entry:{...entry,keys});
        }
      }
      const cpuOpen=!staging&&!paint&&!changes&&!from&&renderer instanceof CpuDrawingHost;
      let sliceStarted=performance.now();
      for(const operation of plan?.operations??[]){
        const target=operation.targetEntityIds[0];
        if(target&&!root.hasLayer(target))continue;
        if(operation.kind==='brush.stroke'){
          const record=this.validatedReplayRecord(operation);
          entries.push({operation,record,surfaceKey:this.surfaceForOperation(operation),keys:this.runtimeKeys(operation)});
          // A long open must not starve Home/cancel or the browser's event loop.
          if((verifiedEpoch||cpuOpen)&&performance.now()-sliceStarted>=12){
            await new Promise<void>(resolve=>setTimeout(resolve,0));
            if(this.disposed||this.controller.document.root!==root)throw Error('読み込み中に作品が変更されました。');
            sliceStarted=performance.now();
          }
        }
        else if(operation.kind==='raster.strict-delta')throw new Error('Direct raster deltas outside geometry need materialization');
      }
      const savedCache=this.validProjectionCache(cache);
      const to=this.controller.document.head,pair=from?this.changeBetween(from,to):undefined;
      // Skip decoding and transferring a complete raster only if both
      // workers have already acknowledged this precise inverse. A failed
      // authorization falls through to the ordinary immutable Core path.
      if(!cache&&!staging&&!paint&&from&&!pair&&changes?.length===1&&
         changes[0]!.fromRevision===from&&changes[0]!.toRevision===to){
        const sheet=(session as any).reversibleSheet?.(from,to);
        if(sheet){
          const done=beginProjection(renderer!,root);
          // The drawing host checks every stroke, surface and clipped key
          // against its live index before exchanging either image.
          if(await (session as any).restore(entries.map(e=>({...e,cached:true})),null,needsSeed,sheet)){
            done?.();this._projectionRestoreMode='cache';this._projectionCacheRevision=to;return;
          }
        }
      }
      const tiles=pair&&from&&!cache&&this.backend!=='canvas2d'
        ?pair.from===from&&pair.to===to?pair.delta.next:pair.to===from&&pair.from===to?pair.delta.previous:null:null;
      const changed=pair?.delta.changed?new Set(pair.delta.changed):null;
      const run=changes&&!cache&&this.backend!=='canvas2d'?this.historyPatch(changes,to):undefined;
      const batch=run instanceof Promise?await run:run;
      const patch=paint??batch??(tiles&&pair?{from,to,overlay:to===pair.to?pair.delta.overlay:undefined,surfaceId:pair.surfaceId,tiles:changed?tiles.filter(t=>changed.has(t.key)):tiles}
        :from&&!cache&&this.backend!=='canvas2d'?await this.projectRaster(from,to):undefined);
      // A full seed also needs the materialization plan, even if the
      // adjacent pair has meanwhile been evicted.
      const seedPlan=needsSeed&&!savedCache&&!patch?(plan??this.controller.document.rasterReplayPlan()):null;
      const ownSeed=(cpuOpen&&!savedCache)||(!!verifiedEpoch&&!staging&&this.hasDrawingWorker&&this.backend==='WebGL2');
      const baseGeometry:ProjectionCache|undefined=needsSeed&&!savedCache&&!patch
        // Empty white paper is already supplied by the layer style. Do not
        // expand every layer into a full RGBA canvas just to supply it.
        ?seedPlan?.followsGeometry&&this.controller.layers.some(layer=>layer.baseColor==='white'&&layer.surface.tiles.size)
          ?{version:1,revisionId:this.controller.document.head,width:root.width,height:root.height,
            layers:this.controller.layers.map(layer=>({
              surfaceId:layer.surface.descriptor.surfaceId,pixels:this.controller.document.readBaseRasterPixels(layer.id)
            }))}
          :{version:2,revisionId:this.controller.document.head,width:root.width,height:root.height,tileSize:TILE,
            layers:this.controller.layers.filter(layer=>layer.baseColor!=='white'&&(seedPlan?.followsGeometry||seedPlan?.seededLayers.has(layer.id))).map(layer=>({
              surfaceId:layer.surface.descriptor.surfaceId,
              // An opening transfer owns fresh decoded bytes. Never detach a
              // shared history seed or a block stored in the document.
              tiles:ownSeed?this.controller.document.readBaseRasterTiles(layer.id,this.controller.document.head,'replay',undefined,!cpuOpen)
                :this.historySeed(layer.id,!staging&&this.hasDrawingWorker&&this.backend==='WebGL2')
            }))}
        :undefined;
      const validCache=savedCache??baseGeometry;
      // A validated complete checkpoint already covers the active plan.
      // A geometry-only seed still needs all later ink replayed.
      const exact=savedCache?.revisionId===to;
      const cachedKeys=new Set(savedCache&&!exact?this.controller.document.rasterReplayPlan(savedCache.revisionId as RevisionId)
        .operations.filter(op=>op.kind==='brush.stroke').map(op=>op.key):[]);
      const verifiedKey=verifiedEpoch?[root.documentId,verifiedEpoch,to].join('/'):null;
      const ready=renderer&&!paint?beginProjection(renderer,root):undefined;
      const resident=await (session as any).restore(entries.map(e=>({...e,cached:!!patch||exact||cachedKeys.has(e.operation.key)})),
        validCache,needsSeed,patch,verifiedKey,ownSeed&&!!validCache);
      ready?.();
      if(staging)return;
      if(paint)this.paintIndex={head:to,entries};
      if(revision&&patch&&!known&&entries.length<=4096&&entries.reduce((n,e)=>n+e.keys.length,0)<=16384){
        if(this.replayViewCount>=2){this.replayViews=new WeakMap();this.replayViewCount=0;}
        this.replayViewCount++;
        this.replayViews.set(revision,{entries,needsSeed});
      }
      this._projectionRestoreMode=resident===true||validCache?'cache':'replay-fallback';this._projectionCacheRevision=resident===true?to:validCache?.revisionId??null;
    }finally{
      if(!staging){
        this._projectionRestoreMs=performance.now()-started;
        if(!paint){this.historySyncing=false;this.onStateChanged();}
      }
    }
  }
  private validatedReplayRecord(operation:SemanticOperation){
    const saved=operation.parameters.strokeRecord as StrokeRecord;
    let record=this.restoredRecords.get(saved);
    if(!record){
      // Regenerate and compare first. Once verified, the immutable journal
      // already owns these three large arrays. Keep normalized brush settings
      // and a stable object identity for Undo, not a second copy of every line.
      const verified=validateRecord(saved);
      record={...verified,raw:saved.raw,geometry:saved.geometry,commands:saved.commands};
      this.restoredRecords.set(saved,record);
    }
    return record;
  }
  private validProjectionCache(cache?:ProjectionCache){
    if(!cache||(cache.version!==1&&cache.version!==2)||cache.width!==this.controller.document.root.width||cache.height!==this.controller.document.root.height||!this.controller.document.hasRevision(cache.revisionId as RevisionId))return null;
    if(cache.revisionId!==this.controller.document.head&&!canExtendProjection(this.controller.document.operationsTo(cache.revisionId as RevisionId),this.controller.document.operationsTo()))return null;
    const root=this.controller.document.revision(cache.revisionId as RevisionId).root,expected=new Set<string>(root.rootLayerIds.map(id=>root.getLayer(id).surface.descriptor.surfaceId)),seen=new Set<string>(),bytes=cache.width*cache.height*4;
    for(const layer of cache.layers){
      if(!expected.has(layer.surfaceId)||seen.has(layer.surfaceId))return null;seen.add(layer.surfaceId);
      if(cache.version===1){if(!('pixels' in layer)||layer.pixels.byteLength!==bytes)return null;}
      else{
        if(cache.tileSize!==TILE||!('tiles' in layer))return null;
        const keys=new Set<string>();for(const tile of layer.tiles){
          if(!/^\d+,\d+$/.test(tile.key)||keys.has(tile.key)||tile.pixels.byteLength!==TILE*TILE*4)return null;
          const [tx=NaN,ty=NaN]=tile.key.split(',').map(Number);
          if(!Number.isSafeInteger(tx)||!Number.isSafeInteger(ty)||tx<0||ty<0||tx>=Math.ceil(cache.width/TILE)||ty>=Math.ceil(cache.height/TILE))return null;
          keys.add(tile.key);
        }
      }
    }if(seen.size!==expected.size)return null;return cache;
  }
  syncLayerStack(){const keys=this.surfaceKeys();this.renderer?.setSurfaceStack(keys);this.syncLayerStyles();}
  async finishStyleChange(){await this.renderer?.drain();}
  discardRedoProjection(){this.handoff?.discardRedo();this.session?.discardRedo();}
  private soloLayerId:LayerId|null=null;
  get inspectedLayer(){
    const root=this.controller.document.root;
    return this.soloLayerId&&root.hasLayer(this.soloLayerId)?root.getLayer(this.soloLayerId):null;
  }
  setSoloLayer(id:LayerId|null){
    if(id&&!this.controller.document.root.hasLayer(id))throw new Error('unknown solo layer');
    this.soloLayerId=id;
    this.syncLayerStyles();
  }
  private layerCompPreview:LayerComp|null=null;
  private isolationPreview:{id:LayerId;isolated:boolean}|null=null;
  private structurePreview:EditorController['document']['root']|null=null;
  setStructurePreview(root:EditorController['document']['root']|null){
    this.structurePreview=root;
    const current=root??this.controller.document.root;
    this.renderer?.setSurfaceStack(current.rootLayerIds.map(id=>current.getLayer(id).surface.descriptor.surfaceId));
    this.syncLayerStyles();
  }
  setIsolationPreview(preview:{id:LayerId;isolated:boolean}|null){
    this.isolationPreview=preview;this.syncLayerStyles();
  }
  private layerBlendPreview:{layerId:LayerId;blend:LayerBlend;opacity:number;tonePreview?:boolean}|null=null;
  setLayerBlendPreview(preview:{layerId:LayerId;blend:LayerBlend;opacity:number;tonePreview?:boolean}|null){
    this.layerBlendPreview=preview;
    this.syncLayerStyles();
  }
  setLayerCompPreview(comp:LayerComp|null){
    this.layerCompPreview=comp;
    this.syncLayerStyles();
  }
  setLayerOpacityPreview(preview?:{layerId:LayerId;opacity:number}){
    this.syncLayerStyles(preview);
  }
  private syncLayerStyles(preview?:{layerId:LayerId;opacity:number},renderer=this.renderer){
    const solo=this.inspectedLayer,root=this.structurePreview??this.controller.document.root;
    const layers=this.layerCompPreview?new Map(this.layerCompPreview.layers.map(layer=>[layer.id,layer])):null;
    const groups=this.layerCompPreview?new Map(this.layerCompPreview.groups.map(group=>[group.id,group.visible])):null;
    renderer?.setSurfaceStyles(root.rootLayerIds.map(id=>{
      const layer=root.getLayer(id),candidate=layers?.get(layer.id);
      const visible=this.layerCompPreview
        ?(candidate?.visible??layer.visible)&&root.groupsForLayer(layer.id).every(group=>groups?.get(group.id)??group.visible)
        :root.isLayerVisible(layer.id);
      const clip=root.clippingSource(layer.id);
      const isolation=solo?[]:root.groupsForLayer(layer.id).filter(group=>
        this.isolationPreview?.id===group.id?this.isolationPreview.isolated:group.compositing==='isolated').map(group=>group.id);
      const blendPreview=this.layerBlendPreview?.layerId===layer.id?this.layerBlendPreview:null;
      const blend=blendPreview?(blendPreview.tonePreview?{...blendPreview.blend,tonePreview:true}:blendPreview.blend)
        :candidate?.blend!==undefined?candidate.blend:layer.blend;
      return {
        surfaceKey:layer.surface.descriptor.surfaceId,
        visible:solo?layer.id===solo.id:originalVisibleWithTransformPreview(visible,layer.id,this.artworkPreviewReplacementId),
        ...(!solo&&clip?{clipKey:clip.surface.descriptor.surfaceId}:{}),
        ...(isolation.length?{isolation}:{}),
        ...(layer.vectorMask?.enabled?{mask:layer.vectorMask}:{}),
        ...(!solo&&blend?{blend}:{}),
        ...(layer.baseColor==='white'?{white:true}:{}),
        opacity:preview?.layerId===layer.id?preview.opacity:blendPreview?.opacity??candidate?.opacity??layer.opacity,
      };
    }));
  }
  private surfaceKeys(){
    // White paper is a logical backdrop until the user explicitly edits it.
    // Do not place this virtual (pixel-free) layer into the realtime GPU
    // compositor; normal drawing has the exact same active GPU layer count
    // as a transparent document. Materialized/legacy backgrounds remain real.
    const physical=this.controller.layers.filter(layer=>layer.baseColor!=='white');
    return (physical.length?physical:this.controller.layers).map(layer=>layer.surface.descriptor.surfaceId);
  }
  private surfaceForOperation(operation:SemanticOperation,revisionId?:RevisionId){const target=operation.targetEntityIds[0],root=revisionId?this.controller.document.revision(revisionId).root:this.controller.document.root;if(!target||!root.hasLayer(target))throw new Error('History target layer missing');return root.getLayer(target).surface.descriptor.surfaceId;}
  private strokeRecord(operation:SemanticOperation){const record=operation.parameters.strokeRecord;if(!record||typeof record!=='object'||!Array.isArray((record as StrokeRecord).commands))throw new Error('History stroke record missing');return this.restoredRecords.get(record as object)??record as StrokeRecord;}
  private runtimeKeys(operation:SemanticOperation){const root=this.controller.document.root;return rasterReplayKeys(operation,root.width,root.height);}
  setForegroundColor(color:readonly [number,number,number],opacity=1){
    if(!color.every(x=>Number.isFinite(x)&&x>=0&&x<=1)||!Number.isFinite(opacity)||opacity<0||opacity>1)return;
    this.foreground=[...color] as [number,number,number];this.colorOpacity=opacity;
    if(this.preset?.blend!=='erase'&&this.preset)this.preset.color=[...this.foreground];
  }
  get samplingColor(){return this.eyedropperPointer!==null||this.sampler.pendingCommit;}
  private startSampling(event:PointerEvent){
    if(this.eyedropperPointer!==null||event.button!==0)return;
    event.preventDefault();
    try{this.inputViewport.setPointerCapture(event.pointerId);}
    catch(error){
      if(error instanceof DOMException&&error.name==='NotFoundError')return;
      throw error;
    }
    this.eyedropperPointer=event.pointerId;
    this.sampler.request(this.screenToDocument(this.pointerLocation(event)),'preview');
  }
  private cancelSampling(){
    if(this.eyedropperPointer===null)return;
    this.eyedropperPointer=null;
    this.sampler.cancel();
  }
  setEyedropper(enabled:boolean,source:SampleSource='composite'){
    if(enabled&&this.editGesture?.continuous)this.setCanvasEditGesture(null);
    if(!enabled)this.cancelSampling();
    this.eyedropper=enabled;this.sampleSettings={...this.sampleSettings,source};
  }
  configureSample(settings:EyedropperOptions){this.sampleSettings={...settings};}
  readSampleArea(point:Point){
    return readCanvasSample(point,this.sampleSettings,this.controller,
      this.renderer as unknown as SampleRenderer|null,this.inspectedLayer?.id??null);
  }
  private static readonly verifiedLibraries=new WeakMap<readonly FoundationPreset[],readonly FoundationPreset[]>();
  /** Refresh preset catalog without mutating an in-flight stroke or the artwork. */
  setBrushes(brushes:readonly FoundationPreset[]){
    if(!brushes.length||brushes.length>120+192)throw Error('invalid brush collection');
    // Catalog entries are read-only. select() clones the selected entry
    // before applying this work's color, pressure overrides and drafts.
    const prior=BrushSurface.verifiedLibraries.get(brushes);
    if(prior){
      this.brushes=prior;
      if(this.preset&&!prior.some(p=>p.id===this.preset!.id))this.select(0);
      return;
    }
    const seen=new Set<string>();
    this.brushes=brushes.map(p=>{
      const valid=copyCatalogPreset(p,validateFoundation);
      if(seen.has(valid.id))throw Error('duplicate brush preset ID');
      seen.add(valid.id);return valid;
    });
    if(Object.isFrozen(brushes))BrushSurface.verifiedLibraries.set(brushes,this.brushes);
    if(this.preset&&!seen.has(this.preset.id))this.select(0);
  }
  /** Apply a validated preset for subsequent strokes only; existing records stay unchanged. */
  applyPreset(candidate:FoundationPreset){
    if(this.inputActive&&!(this.reservedInk&&this.historySyncing&&this.pointer===null&&this.editPointer===null))throw Error('描画中はブラシ設定を変更できません');
    const validated=structuredClone(validateFoundation(candidate));
    if(!this.brushes.some(p=>p.id===validated.id))throw Error('unknown brush ID');
    this.preset=validated;
    if(this.preset.blend!=='erase')this.preset.color=[...this.foreground];
    (this.renderer as any)?.proxy?.prepare(this.preset);
  }
  select(index:number){const p=this.brushes[index];if(p){this.preset=structuredClone(p);if(this.preset.blend!=='erase')this.preset.color=[...this.foreground];(this.renderer as any)?.proxy?.prepare(this.preset);}}selectById(id:string){if(this.editGesture?.continuous)this.setCanvasEditGesture(null);const p=this.brushes.find(item=>item.id===id);if(!p)throw new Error('brush preset not found');this.preset=structuredClone(p);if(this.preset.blend!=='erase')this.preset.color=[...this.foreground];(this.renderer as any)?.proxy?.prepare(this.preset);}setSize(value:number){if(this.preset&&Number.isFinite(value)&&value>=.1&&value<=1024){this.preset={...this.preset,size:value};(this.renderer as any)?.proxy?.prepare(this.preset);}}setForceFade(enabled:boolean){if(this.preset?.forceFade)this.preset.forceFade.enabled=enabled;}
  setPerformanceEnabled(enabled:boolean){this.renderer?.setPerformanceEnabled(enabled);}
  handoffProbe(){return {renderer:this.renderer,session:this.session,controller:this.controller};}
  get softwareRaster(){return !!(this.renderer?.info as {softwareRaster?:boolean}|undefined)?.softwareRaster;}
  get hasDrawingWorker(){return !!(this.renderer as unknown as {worker?:Worker}|null)?.worker;}
  get performanceDiagnostics(){const r=this.renderer as any;return {...this.renderer?.performanceSummary(),handoff:{lastLimit:this.lastLimit,pendingPresentation:r?.strokePressure?.pictures??0,sharedSlots:r?.strokePressure?.shared??0,workerPendingRaw:(this.session as any)?.workerPendingRaw,inputAttempts:this.traceHandoff?this.inputAttempts:[],accepted:this.handoffAccepted,rejected:this.handoffRejected,pendingLogical:this.handoff?.pending??0,pendingGpu:this.gpuFinishes.size,pendingEntries:this.handoff?.diagnostics,historyVisibility:this.historyTraces,protectionQueue:this.protectionQueueLength,fault:this.handoffFault,traces:this.traceHandoff?this.handoffTraces:[]},frameState:{lastFrameAt:this.lastFrameAt,disposed:this.disposed,operationMode:this.operationMode,pointer:this.pointer,finishing:this.finishing,historySyncing:this.historySyncing,inputBarrier:this.inputBarrier,pendingRawCount:this.session?.pendingRawCount??0,formalCommands:r?.document.count??0,inflight:r?.inflight,viewPending:r?.viewPending,navigationActive:r?.navigationActive,navigationUntil:r?.navigationUntil,guardPreparing:r?.guardPreparing,overlayViewPending:!!r?.overlayViewPending,overlayPending:r?.proxy?.pending.size,overlayFinalizations:r?.proxy?.finalizations.size,viewFence:!!r?.backend.viewFence,viewSubmission:!!r?.backend.viewSubmission,cancellingStroke:!!r?.cancellingStroke,needsFrame:r?.needsFrame,jobs:r?.document.jobs.length,presentationHeld:r?.backend.presentationHeld,glFence:!!r?.backend.fence,pending:!!r?.backend.pending,errors:r?.errors,sessionErrors:this.session?.errors},checkpoint:{...this.checkpointMetrics},strokeReplayFallbacks:this.historyReplayFallbacks,fullDocumentRebuilds:this.session?.fullDocumentRebuilds??0,fullReplayStrokes:this.session?.fullReplayStrokes??0,cancelledStrokeCount:this.session?.cancelledStrokeCount??0,projectionRestoreMode:this._projectionRestoreMode};}
  get interacting(){return !!this.navigation?.touching||this.busy;}
  get initializationError(){return this._initializationError;}get backendSelection(){return this.renderer?.info.selection??null;}get backend(){return String(this.renderer?.info.backend??'未取得');}get rendererDesynchronized(){return Boolean(this.renderer?.info.desynchronized);}get rendererAlpha(){return Boolean(this.renderer?.info.alpha);}get rendererPremultipliedAlpha(){return Boolean(this.renderer?.info.premultipliedAlpha);}get rendererArtworkAlpha(){return Boolean(this.renderer?.info.artworkAlpha);}get presentationOpaque(){return Boolean(this.renderer?.info.presentationOpaque);}get presentationMode(){return this.backend==='canvas2d'?'canvas2d':'worker-images';}get presentationAlpha(){return this.renderer?.info.alpha??null;}get presentationDesynchronized(){return this.renderer?.info.desynchronized??null;}get presentationFrames(){return this.presentedFrames;}get presentationLastAt(){return this.lastPresentedAt;}get projectionRestoreMs(){return this._projectionRestoreMs;}get projectionRestoreMode(){return this._projectionRestoreMode;}get projectionCacheRevision(){return this._projectionCacheRevision;}get browserPredictionSamples(){return this.session?.browserPredictions??0;}get brushName(){return this.preset?.name??'未選択';}get brushId(){return this.preset?.id??'未選択';}get blendMode(){return this.preset?.blend??'normal';}get eraserType(){return this.preset?.id==='foundation-hard-eraser'?'hard':this.preset?.id==='foundation-soft-eraser'?'soft':this.preset?.blend==='erase'?'erase':null;}get brushSize(){return this.preset?.size??0;}get historyPatchHits(){return this.session?.historyPatchHits??0;}get historyReplayFallbacks(){return this.session?.historyReplayFallbacks??0;}get busy(){return this.inputActive||this.hasPendingStrokes;}
  private releaseOverlays(){
    this.deferred.dispose();
    this.sampler.dispose();
    this.ruler.dispose();
    this.clearPaperBlocks();
    this.retireCommittedFill();
    this.showStrokeStylePreview(null);
    this.showMovingFrame(null);
    this.endCorrectionHold();
    this.clearSymmetryStrokePreview();
    cancelAnimationFrame(this.symmetryFrame);
    this.symmetryOverlay?.remove();
    this.cancelLayerPickHold();
    void this.showLayerOutline(null);
    this.showArtworkPreview(null);
    this.showFillGesturePreview(null);
    this.setMaskInspection();
    this.activeGuide=null;this.selectionRect=null;
    this.updateSelectionOverlay();this.updateGuideOverlay();
    this.setCanvasEditGesture(null);
  }

  destroy(reuseDevice=false,park=false){
    if(this.disposed)return;
    if(reuseDevice&&!this.busy){
      const doc=this.controller.document;
      const key=park&&!this.artworkPreview&&!this.structurePreview&&!this.inspectedLayer&&
        !this.layerCompPreview&&!this.layerBlendPreview&&!this.isolationPreview
        ?[doc.root.documentId,doc.writerEpochId,doc.head].join('/'):null;
      (this.renderer as unknown as {offerForSwitch?:(key:string|null)=>void}|null)?.offerForSwitch?.(key);
    }
    this.disposed=true;
    try{this.releaseOverlays();}
    finally{
      window.clearTimeout(this.capacityTimer);
      cancelAnimationFrame(this.frameId);
      this.resizeObserver?.disconnect();
      this.densityMedia?.removeEventListener('change',this.densityChanged);
      this.abort.abort();
      this.navigation?.dispose();this.navigation=null;

      // Drop only this surface's references. History and a parked renderer
      // may still own the very same tile buffers.
      delete this.fillRead;
      this.recentChanges.clear();this.recentBytes=0;
      this.paintIndex=null;
      if(this.renderer)this.renderer.onPresentation=null;
      // initialize() can fail after obtaining a host but before attaching
      // its session. When attached, session.destroy() owns host teardown.
      if(this.session)this.session.destroy();
      else this.renderer?.destroy();
    }
  }
}
