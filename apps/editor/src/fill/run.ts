import {occupiedBlocks,splitSource} from './sourceBlocks';
import type {Point} from '../transform/geometry';
import type {FillJob} from './worker';
import {NoFillRegion,previewNeedsTarget,type GapCandidate,type RegionGraph} from './pixels';
import type {MaskData} from '../selection/mask';
import type {FillRangePreview} from './liveExactPreview';

type Response={noRegion?:boolean;runs?:Uint32Array;preview?:FillRangePreview;previewMissing?:boolean;graph?:RegionGraph;boundary?:readonly Point[];gaps?:readonly GapCandidate[];mask?:MaskData;diagnostics?:Readonly<{remaining:Uint8Array;bridges:Uint8Array}>;pixels?:Uint8ClampedArray<ArrayBuffer>|null;error?:string};
type Task={job:FillJob;resolve:(value:Response)=>void;reject:(error:Error)=>void;signal?:AbortSignal|undefined;abort?:()=>void;timeout?:ReturnType<typeof setTimeout>};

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
    task.timeout=setTimeout(()=>{
      if(active===task)failActive(new Error('塗りつぶしの計算が長時間終わりませんでした。再試行してください。'));
    },TIMEOUT_MS);
    const job=task.job;
    // Single-flight FIFO. Only omit the immutable source after a successful
    // send to this worker. Termination also invalidates the resident ID.
    const image=job.type==='fill'||job.type==='prepare-lines'?job:job.type==='live-fill'?job.context:null;
    if(!image){worker.postMessage(job);return;}
    if(!sourceIds.has(image.source))sourceIds.set(image.source,++serial);
    const sourceId=sourceIds.get(image.source)!,update=updates.get(image.source);
    const shared='target' in image&&image.target===image.source;
    // The usual blue overlay only depends on coverage, not the current
    // paint layer. Re-request the target if settings change mid-gesture.
    const omitted=!shared&&job.type==='live-fill'&&!!job.context?.target&&
      !previewNeedsTarget(job.settings,job.context.alphaLocked);
    const omitTarget=shared||omitted||job.type==='fill'&&job.sparse&&job.settings.condition!=='color'&&job.settings.condition!=='transparent';
    const meta={sourceId,shared,omitted,occupied:occupiedBlocks(image.source),...(update?.base===resident?{base:resident,dirty:update.dirty}:{})};
    const pieces=sourceId!==resident&&image.source.length>2_000_000?
      splitSource(image.source,image.width,image.height,meta.dirty):undefined;
    const fields={...(sourceId===resident||pieces?{source:null}:{}),...(omitTarget?{target:null}:{})};
    worker.postMessage(job.type==='live-fill'?{...job,...meta,pieces,context:{...image,...fields}}:
      {...job,...fields,...meta,pieces},pieces?.map(p=>p.rgba.buffer)??[]);
    resident=sourceId;
  }catch(error){
    failActive(error instanceof Error?error:new Error(String(error)));
  }
}

/** Abort terminates the active computation; queued work is preserved. */
export function releaseLiveFillPreview(id:string){
  worker?.postMessage({type:'live-end',id});
}
export function runFill(job:FillJob,signal?:AbortSignal):Promise<Response>{
  return new Promise<Response>((resolve,reject)=>{
    if(signal?.aborted){reject(new DOMException('塗りつぶしを中断しました。','AbortError'));return;}
    // Only internal boundary captures register an empty set. An
    // unrestricted in-bounds seed then reaches exactly the whole paper.
    if(!active&&!queue.length&&job.type==='fill'&&job.sparse&&!job.graph&&!job.diagnostics&&
      !job.selection&&job.settings.method==='line'&&!job.settings.closedOnly&&
      (!job.settings.condition||job.settings.condition==='all')&&!job.settings.edge&&
      !job.settings.excluded?.length&&occupiedBlocks(job.source)?.length===0&&
      job.points.length===1&&job.points[0]!.x>=0&&job.points[0]!.x<job.width&&
      job.points[0]!.y>=0&&job.points[0]!.y<job.height){
      resolve({runs:Uint32Array.of(0,0,job.width,job.height,255)});return;
    }
    // Preparation is optional. It must not displace the resident source
    // or add latency behind a live gesture or an ordered edit.
    if(job.type==='prepare-lines'&&(active||queue.length)){resolve({});return;}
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
