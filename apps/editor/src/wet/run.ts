import {prepareBroad} from './broad';
import {TILE} from '@illustro/brush-rt';
import type {Area,Patch,Point,WetJob,WetSettings} from './paint';
import {WetPath,type DabBatch,type WetDab} from './dynamics';
import {WetEngine,type Request,type Reply,type StrokePacket} from './engine';
import {touchedBlocks,WetRaster,type WetBlock,type WetInput,type WetResume} from './raster';

let serial=0;
const local=new WetEngine();
const inFlight=new Map<number,{resolve:(reply:Reply)=>void;reject:(reason:unknown)=>void}>();
let ready:Promise<Worker|null>|undefined;
let localOnly=false;

// Wait for the module to load before transferring buffers. A blocked or
// unavailable worker can then fall back to the exact same local renderer.
function connect(){
  return ready??=new Promise<Worker|null>(resolve=>{
    if(typeof Worker==='undefined'){localOnly=true;resolve(null);return;}
    try{
      const worker=new Worker(new URL('./worker.ts',import.meta.url),{type:'module'});
      worker.onmessage=(event:MessageEvent<Reply|{kind:'ready'}>)=>{
        const reply=event.data;
        if(reply.kind==='ready'){resolve(worker);return;}
        const task=inFlight.get(reply.id);
        if(reply.kind==='error')task?.reject(Error(reply.message));
        else task?.resolve(reply);
      };
      worker.onerror=worker.onmessageerror=()=>{
        worker.terminate();
        localOnly=true;
        ready=Promise.resolve(null);
        resolve(null);
        for(const task of inFlight.values())task.reject(Error('筆の画素処理に失敗しました。'));
      };
    }catch{localOnly=true;resolve(null);}
  });
}
// Selection is an opportunity to overlap startup with the user moving to the canvas.
export function prepareWetWorker(){void prepareBroad();void connect();}

function release(id:number){
  if(ready)void ready.then(worker=>{
    if(worker)worker.postMessage({kind:'release',id});
    else void local.process({kind:'release',id});
  });
}
async function request(packet:Request,signal:AbortSignal,transfer:Transferable[]=[]){
  const worker=await connect();
  signal.throwIfAborted();
  if(!worker){
    const result=await local.process(packet);
    signal.throwIfAborted();
    if(!result)throw Error('筆の処理が中断されました。');
    return result;
  }
  const id=packet.id;
  const abort=()=>inFlight.get(id)?.reject(signal.reason);
  try{
    return await new Promise<Reply>((resolve,reject)=>{
      inFlight.set(id,{resolve,reject});
      signal.addEventListener('abort',abort,{once:true});
      worker.postMessage(packet,transfer);
    });
  }finally{
    signal.removeEventListener('abort',abort);
    inFlight.delete(id);
  }
}

export async function runWet(job:WetJob,signal:AbortSignal){
  signal.throwIfAborted();
  const id=++serial;
  try{
    // Repair callers may still need their original snapshot. Do not detach it.
    const reply=await request({kind:'repair',id,job},signal);
    if(reply.kind!=='repair')throw Error('修復結果を取得できません。');
    return {pixels:reply.pixels,changed:reply.changed};
  }finally{release(id);}
}

const span=TILE*2;
// 40 resident source + output pages occupy 20 MiB, plus optional masks.
// Cold pages keep only the actually painted rectangle, no source or halo.
const maxResident=40;
export const initialWetBudget=49152;
// An unqueued live stroke can own a short prefix on the UI thread. Its
// renderer is the same one as in the worker. Ownership moves only once.
type Prefix={
  accepts:(through:number)=>boolean;
  read:(area:Area)=>WetInput|undefined;
  borrow?:(area:Area)=>Uint8ClampedArray|undefined;
  show:()=>void;
  handOff:()=>void;
};
export function startWetStream(settings:WetSettings,width:number,height:number,alphaLocked:boolean,signal:AbortSignal,
  read:(area:Area)=>Promise<WetInput>,update:(patches:Patch[],processedPoints:number,processedDabs:number)=>void,
  prefix?:Prefix){
  signal.throwIfAborted();
  const id=++serial,columns=Math.ceil(width/span);
  // A stream has one owner of geometry. Standalone point input keeps lazy
  // generation and cancellation between packets. LivePaint supplies dabs.
  let path:WetPath|null|undefined,pending:Point[]=[];
  const resident=new Set<number>(),cold=new Map<number,WetResume>();
  let prepared:DabBatch[]=[],carried:Float64Array|undefined,raster:WetRaster|undefined;
  let active=false,ended=false,closed=false,started=false,processedDabs=0;
  let resolve!:()=>void,reject!:(reason:unknown)=>void;
  const done=new Promise<void>((ok,fail)=>{resolve=ok;reject=fail;});
  // Errors during pen-down are surfaced by finish(), even when it is called
  // many frames later. A cancelled stroke need not call finish() at all.
  void done.catch(()=>{});
  prepareWetWorker();
  let budget=initialWetBudget;

  function close(){
    closed=true;pending=[];prepared=[];resident.clear();cold.clear();raster=undefined;
    signal.removeEventListener('abort',abort);
    if(started)release(id);
  }
  function abort(){close();reject(signal.reason);}
  signal.addEventListener('abort',abort,{once:true});

  function areaOf(key:number):Area{
    const x=key%columns*span,y=Math.floor(key/columns)*span;
    return {x,y,width:Math.min(width-x,span),height:Math.min(height-y,span)};
  }

  async function load(key:number):Promise<WetBlock>{
    const input=await read(areaOf(key));
    const resume=cold.get(key);
    cold.delete(key);
    return {key,input,...(resume?{resume}:{})};
  }

  // The live preview has already advanced pressure, charge, spacing and
  // orientation. Keep the exact same dabs but regroup them according to
  // worker throughput, coalescing short pointer packets without resampling.
  let processed=0;
  function* packets(input:DabBatch[]){
    let dabs:WetDab[]=[],work=0;
    for(const batch of input){
      for(const dab of batch.dabs){
        if(work>=budget||dabs.length===256){
          yield {dabs,processed};
          dabs=[];work=0;
        }
        dabs.push(dab);work+=4*dab.r*dab.r;
      }
      processed=batch.processed;
    }
    yield {dabs,processed,last:true};
  }

  // Bound both an individual update and work accumulated by several
  // coalesced pen events in a single display interval.
  let overBudget=false,windowStart=0,spent=0;
  function paintPrefix(owner:Prefix,keys:Set<number>,dabs:readonly WetDab[],points:number){
    if(overBudget||keys.size>8)return false;
    const start=performance.now(),incoming:WetBlock[]=[];
    if(start-windowStart>=16){windowStart=start;spent=0;}
    if(spent>=4||dabs.reduce((n,d)=>n+4*d.r*d.r,0)>initialWetBudget)return false;
    for(const key of keys){
      if(resident.has(key))continue;
      if(resident.size+incoming.length>=8)return false;
      const input=owner.read(areaOf(key));
      if(!input)return false;
      incoming.push({key,input});
    }
    raster??=new WetRaster(settings,alphaLocked,{x:0,y:0,width,height},span);
    for(const block of incoming){raster.add(block);resident.add(block.key);}
    for(const dab of dabs)raster.stamp(dab);
    processedDabs+=dabs.length;
    update(raster.patches(owner.borrow),points,processedDabs);
    owner.show();
    const elapsed=performance.now()-start;
    spent+=elapsed;
    overBudget=elapsed>4;
    return true;
  }

  async function pump(){
    try{
      while(!closed&&(pending.length||prepared.length||ended)){
        const final=ended;
        const batches=path?path.batches(pending,final,()=>budget):packets(prepared);
        pending=[];prepared=[];
        for(const batch of batches){
          const {dabs,processed}=batch;
          const last=final&&'last' in batch;
          signal.throwIfAborted();
          if(!dabs.length){update([],processed,processedDabs);continue;}
          const keys=touchedBlocks(dabs,width,height,span,settings.flat??0),missing:number[]=[],outgoing:number[]=[];
          if(prefix){
            const through=processedDabs+dabs.length;
            if(prefix.accepts(through)&&paintPrefix(prefix,keys,dabs,processed))continue;
            // Resume from uncomposited pigment. An edge in the displayed
            // patch must never become a donor on the next packet.
            if(raster){
              carried=raster.charge();
              for(const key of resident){
                const page=raster.release(key);
                if(page)cold.set(key,page);
              }
              resident.clear();raster=undefined;
            }
            prefix.handOff();prefix=undefined;
          }
          for(const key of keys){
            if(!resident.delete(key))missing.push(key);
            resident.add(key);
          }
          while(resident.size>Math.max(maxResident,keys.size)){
            const key=resident.values().next().value!;
            resident.delete(key);outgoing.push(key);
          }
          const incoming:WetBlock[]=[];
          for(let i=0;i<missing.length;i+=4){
            incoming.push(...await Promise.all(missing.slice(i,i+4).map(load)));
            signal.throwIfAborted();
          }
          const transfer=new Set<Transferable>();
          for(const {input,resume} of incoming){
            if(input.destination.pixels)transfer.add(input.destination.pixels.buffer);
            if(input.reference?.pixels)transfer.add(input.reference.pixels.buffer);
            if(input.selection)transfer.add(input.selection.buffer);
            if(resume)transfer.add(resume.pixels.buffer);
            if(resume?.pool)transfer.add(resume.pool.buffer);
          }
          const packet:StrokePacket={kind:'stroke',id,dabs,incoming,outgoing,...(last?{last:true}:{}),
            ...(!started?{setup:{settings,width,height,alphaLocked,span,...(carried?{carried}:{})}}:{})};
          const sent=performance.now();
          started=true;
          const reply=await request(packet,signal,[...transfer]);
          signal.throwIfAborted();
          if(reply.kind!=='stroke')throw Error('筆の描画結果を取得できません。');
          if(last)started=false;
          carried=undefined;
          for(const {key,resume} of reply.evicted)cold.set(key,resume);
          processedDabs+=dabs.length;
          update(reply.patches,processed,processedDabs);
          // Aim for steady updates during bursts, including long single
          // segments. Changing packet size never changes spacing or quality.
          const elapsed=performance.now()-sent;
          const work=dabs.reduce((sum,dab)=>sum+4*dab.r*dab.r,0);
          if(work>budget*.5||elapsed>24){
            // A wide stroke can fill the old cap in two dabs. Let the
            // dedicated worker join more already-queued contacts when it
            // has headroom, without waiting for input or moving the first
            // reply. Preserve the shorter slice on the main thread.
            const wide=!localOnly&&settings.size>=96&&(settings.mode==='water'||settings.mode==='oil');
            const target=localOnly?8:wide?13:17;
            const limit=wide?262144:98304;
            budget=Math.max(12288,Math.min(limit,(budget+work*target/Math.max(2,elapsed))*.5));
          }
          if(localOnly&&!closed)await new Promise(r=>setTimeout(r,0));
        }
        if(final){close();resolve();return;}
      }
    }catch(error){
      if(!closed){close();reject(error);}
    }finally{active=false;}
  }
  function schedule(){
    if(active||closed)return;
    active=true;
    queueMicrotask(()=>void pump());
  }
  return {
    appendBatch(batch:DabBatch){
      if(closed||ended||!batch.dabs.length)return;
      if(path)throw Error('筆跡の入力方式が変わりました。');
      path=null;
      prepared.push(batch);
      schedule();
    },
    append(points:readonly Point[]){
      if(closed||ended||!points.length)return;
      if(path===null)throw Error('筆跡の入力方式が変わりました。');
      path??=new WetPath(settings);
      for(const point of points)pending.push(point);
      schedule();
    },
    finish(){ended=true;schedule();return done;},
  };
}
