import {BoundaryWindow,boundaryData,boundaryPixels,boundaryExtents,occupiedBlocks,splitSource,splitTarget,type Boundary} from './sourceBlocks';
import {openBoundary} from './openBoundary';
import type {Point} from '../transform/geometry';
import type {FillJob} from './worker';
import {NoFillRegion,previewNeedsTarget,type GapCandidate,type RegionGraph} from './pixels';
import type {MaskData} from '../selection/mask';
import {previewPalette,type FillRangePreview,type LiveFillContext} from './liveExactPreview';

export type LiveBoundary=Omit<LiveFillContext,'source'>&{source:Boundary};
type WithBoundary<T>=T extends {type:'prepare-lines'|'fill'}?Omit<T,'source'>&{source:Boundary}:
  T extends {type:'live-fill'}?Omit<T,'context'>&{context?:LiveBoundary}:T;
type FillRequest=WithBoundary<FillJob>;

type Response={localPreview?:boolean;noRegion?:boolean;runs?:Uint32Array;preview?:FillRangePreview;previewMissing?:boolean;graph?:RegionGraph;boundary?:readonly Point[];gaps?:readonly GapCandidate[];mask?:MaskData;diagnostics?:Readonly<{remaining:Uint8Array;bridges:Uint8Array}>;pixels?:Uint8ClampedArray<ArrayBuffer>|null;error?:string};
type Task={job:FillRequest;resolve:(value:Response)=>void;reject:(error:Error)=>void;signal?:AbortSignal|undefined;abort?:()=>void;timeout?:ReturnType<typeof setTimeout>};

// A single reusable worker avoids repeated startup and prevents simultaneous
// 4000x4000 fill jobs from exhausting memory. Jobs are executed in input order.
// Captured source arrays are immutable for the lifetime of a fill candidate.
const sourceIds=new WeakMap<Uint8Array,number>();
const updates=new WeakMap<Uint8Array,{base:number;dirty:number[]}>();
export function registerFillUpdate(source:Uint8Array,previous:Uint8Array,dirty:number[]){
  const base=sourceIds.get(previous);
  if(base)updates.set(source,{base,dirty});
}
let serial=0,resident=0;
const queue:Task[]=[];
let active:Task|null=null,worker:Worker|null=null,idleTimer:ReturnType<typeof setTimeout>|undefined;
const TIMEOUT_MS=120_000;

function shutdown(){
  worker?.terminate();worker=null;resident=0;
}
function settle(task:Task,error?:Error,result?:Response){
  if(task.timeout)clearTimeout(task.timeout);
  if(task.abort&&task.signal)task.signal.removeEventListener('abort',task.abort);
  if(active===task)active=null;
  if(error)task.reject(error);else task.resolve(result!);
  pump();
}
function failActive(error:Error){
  const task=active;
  shutdown();
  if(task)settle(task,error);
}
function fillWorker(){
  if(!worker){
    const created=new Worker(new URL('./worker.ts',import.meta.url),{type:'module'});
    created.onmessage=({data}:MessageEvent<Response>)=>{
      if(worker!==created||!active)return;
      if(data.error)settle(active,data.noRegion?new NoFillRegion():new Error(data.error));else settle(active,undefined,data);
    };
    created.onerror=event=>{
      if(worker===created)failActive(new Error(event.message||'塗りつぶしの計算に失敗しました。'));
    };
    created.onmessageerror=()=>{
      if(worker===created)failActive(new Error('塗りつぶしの結果を受け取れませんでした。'));
    };
    worker=created;
  }
  return worker;
}
// A live brush read is already in flight. Compile the fill worker in
// parallel without sending a source, pre-empting a job or delaying a tap.
export function prepareFillWorker(){
  if(worker||typeof Worker==='undefined')return;
  try{fillWorker();pump();}catch{/* An explicit request will retry. */}
}
function pump(){
  if(active||!queue.length){
    if(!active&&!queue.length){
      if(idleTimer)clearTimeout(idleTimer);
      idleTimer=setTimeout(()=>{if(!active&&!queue.length)shutdown();},30_000);
    }
    return;
  }
  if(idleTimer)clearTimeout(idleTimer);
  const task=queue.shift()!;
  active=task;
  try{
    const port=fillWorker();
    task.timeout=setTimeout(()=>{
      if(active===task)failActive(new Error('塗りつぶしの計算が長時間終わりませんでした。再試行してください。'));
    },TIMEOUT_MS);
    const job=task.job;
    // Single-flight FIFO. Only omit the immutable source after a successful
    // send to this worker. Termination also invalidates the resident ID.
    const image=job.type==='fill'||job.type==='prepare-lines'?job:job.type==='live-fill'?job.context:null;
    if(!image){port.postMessage(job);return;}
    const source=boundaryData(image.source);
    if(!sourceIds.has(source))sourceIds.set(source,++serial);
    const sourceId=sourceIds.get(source)!,update=updates.get(source);
    const shared='target' in image&&image.target===image.source;
    // The usual blue overlay only depends on coverage, not the current
    // paint layer. Re-request the target if settings change mid-gesture.
    const omitted=!shared&&job.type==='live-fill'&&!!job.context?.target&&
      !previewNeedsTarget(job.settings,job.context.alphaLocked);
    const omitTarget=shared||omitted||job.type==='fill'&&job.sparse&&job.settings.condition!=='color'&&job.settings.condition!=='transparent';
    const meta={sourceId,shared,omitted,occupied:occupiedBlocks(source),extents:boundaryExtents(source),...(update?.base===resident?{base:resident,dirty:update.dirty}:{})};
    const pieces=sourceId!==resident&&(image.source instanceof BoundaryWindow||source.length>2_000_000)?
      splitSource(image.source,image.width,image.height,meta.dirty):undefined;
    const targetPieces=!omitTarget&&'target' in image&&image.target?
      splitTarget(image.target,image.width,image.height):undefined;
    const fields={source:sourceId===resident||pieces?null:boundaryPixels(image.source),...(omitTarget||targetPieces?{target:null}:{})};
    const transfer=pieces?.map(p=>p.rgba.buffer)??[];
    if(targetPieces)for(const p of targetPieces)transfer.push(p.rgba.buffer);
    port.postMessage(job.type==='live-fill'?{...job,...meta,pieces,targetPieces,context:{...image,...fields}}:
      {...job,...fields,...meta,pieces,targetPieces},transfer);
    resident=sourceId;
  }catch(error){
    failActive(error instanceof Error?error:new Error(String(error)));
  }
}

// A single outside island with underpaint covers every wall as well.
// Keep the ordinary worker for restricted hits and non-boundary images.
function outsideFill(job:FillRequest){
  const image=job.type==='live-fill'?job.context:job.type==='prepare-lines'||job.type==='fill'?job:null;
  if(!image)return;
  const {source,width:w,height:h}=image;
  const ids=occupiedBlocks(boundaryData(source));
  if(!ids||(source instanceof BoundaryWindow?source.width!==w||source.height!==h:source.length!==w*h*4))return;
  if(job.type==='prepare-lines'){
    if(!ids.length)return {};
    const s=job.settings;
    // Restricted fills still need their line index. Start it during
    // preparation instead of deferring that cost to the first tap.
    if(s.method==='line'&&s.underpaint&&!s.erase&&!s.edge&&(!s.condition||s.condition==='all')&&
       !s.included?.length&&!s.excluded?.length&&openBoundary(job))return {};
    return;
  }
  if(job.type!=='fill'&&job.type!=='live-fill')return;
  const s=job.settings,p=job.points[0];
  if(s.method!=='line'||s.closedOnly||s.edge||s.excluded?.length||s.included?.length||
     s.condition&&s.condition!=='all'||!p||!(p.x>=0&&p.x<image.width&&p.y>=0&&p.y<image.height))return;
  if(job.type==='fill'){
    if(!job.sparse||job.graph||job.selection||job.diagnostics)return;
    if(ids.length){
      if(!s.underpaint||!openBoundary(job))return;
      const x=Math.floor(p.x),y=Math.floor(p.y);
      if(source instanceof BoundaryWindow){
        const u=x-source.x,v=y-source.y;
        if(u>=0&&u<source.w&&v>=0&&v<source.h&&source.data[(v*source.w+u)*4+3])return;
      }else if(source[(y*w+x)*4+3])return;
    }
    return {runs:Uint32Array.of(0,0,image.width,image.height,255)};
  }
  if(ids.length)return;
  const ctx=job.context;
  if(!ctx||ctx.selection||previewNeedsTarget(s,ctx.alphaLocked))return;
  // No island analysis, image transfer or worker startup for a known
  // uniform overlay. The next gesture update must still include context.
  const scale=Math.min(1,512/Math.max(ctx.width,ctx.height));
  const width=Math.max(1,Math.round(ctx.width*scale)),height=Math.max(1,Math.round(ctx.height*scale));
  const level=Math.round(112*(ctx.asSelection?1:s.opacity));
  const words=new Uint32Array(width*height).fill(previewPalette(ctx,s)[level]!);
  return {localPreview:true,preview:{width,height,pixels:new Uint8ClampedArray(words.buffer)}};
}

/** Abort terminates the active computation; queued work is preserved. */
export function releaseLiveFillPreview(id:string){
  worker?.postMessage({type:'live-end',id});
}
export function runFill(job:FillRequest,signal?:AbortSignal):Promise<Response>{
  return new Promise<Response>((resolve,reject)=>{
    if(signal?.aborted){reject(new DOMException('塗りつぶしを中断しました。','AbortError'));return;}
    // Preparation is optional. It must not displace the resident source
    // or add latency behind a live gesture or an ordered edit.
    if(job.type==='prepare-lines'&&(active||queue.length)){resolve({});return;}
    if(!active&&!queue.length){
      const flat=outsideFill(job);
      if(flat){resolve(flat);return;}
    }
    const task:Task={job,resolve,reject,signal};
    task.abort=()=>{
      const error=new DOMException('塗りつぶしを中断しました。','AbortError');
      if(active===task)failActive(error);
      else{
        const index=queue.indexOf(task);
        if(index>=0){queue.splice(index,1);settle(task,error);}
      }
    };
    signal?.addEventListener('abort',task.abort,{once:true});
    queue.push(task);pump();
  });
}
