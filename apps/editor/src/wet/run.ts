import {TILE} from '@illustro/brush-rt';
import type {Area,Patch,Point,WetJob,WetSettings} from './paint';
import {WetPath} from './dynamics';
import {WetEngine,type Request,type Reply,type StrokePacket} from './engine';
import {touchedBlocks,type WetBlock,type WetInput,type WetResume} from './raster';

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
export function prepareWetWorker(){void connect();}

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
export function startWetStream(settings:WetSettings,width:number,height:number,alphaLocked:boolean,signal:AbortSignal,
  read:(area:Area)=>Promise<WetInput>,update:(patches:Patch[],processedPoints:number,processedDabs:number)=>void){
  signal.throwIfAborted();
  const id=++serial,path=new WetPath(settings),columns=Math.ceil(width/span);
  const resident=new Set<number>(),cold=new Map<number,WetResume>();
  let pending:Point[]=[],active=false,ended=false,closed=false,started=false,processedDabs=0;
  let resolve!:()=>void,reject!:(reason:unknown)=>void;
  const done=new Promise<void>((ok,fail)=>{resolve=ok;reject=fail;});
  // Errors during pen-down are surfaced by finish(), even when it is called
  // many frames later. A cancelled stroke need not call finish() at all.
  void done.catch(()=>{});
  prepareWetWorker();
  let budget=49152;

  function close(){
    closed=true;pending=[];resident.clear();cold.clear();
    signal.removeEventListener('abort',abort);
    release(id);
  }
  function abort(){close();reject(signal.reason);}
  signal.addEventListener('abort',abort,{once:true});

  async function load(key:number):Promise<WetBlock>{
    const x=key%columns*span,y=Math.floor(key/columns)*span;
    const input=await read({x,y,width:Math.min(width-x,span),height:Math.min(height-y,span)});
    const resume=cold.get(key);
    cold.delete(key);
    return {key,input,...(resume?{resume}:{})};
  }

  async function pump(){
    try{
      while(!closed&&(pending.length||ended)){
        const points=pending,final=ended;
        pending=[];
        for(const {dabs,processed} of path.batches(points,final,()=>budget)){
          signal.throwIfAborted();
          if(!dabs.length){update([],processed,processedDabs);continue;}
          const keys=touchedBlocks(dabs,width,height,span),missing:number[]=[],outgoing:number[]=[];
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
            transfer.add(input.destination.pixels.buffer);
            if(input.reference)transfer.add(input.reference.pixels.buffer);
            if(input.selection)transfer.add(input.selection.buffer);
            if(resume)transfer.add(resume.pixels.buffer);
            if(resume?.pool)transfer.add(resume.pool.buffer);
          }
          const packet:StrokePacket={kind:'stroke',id,dabs,incoming,outgoing,
            ...(!started?{setup:{settings,width,height,alphaLocked,span}}:{})};
          const sent=performance.now();
          const reply=await request(packet,signal,[...transfer]);
          signal.throwIfAborted();
          if(reply.kind!=='stroke')throw Error('筆の描画結果を取得できません。');
          started=true;
          for(const {key,resume} of reply.evicted)cold.set(key,resume);
          processedDabs+=dabs.length;
          update(reply.patches,processed,processedDabs);
          // Aim for steady updates during bursts, including long single
          // segments. Changing packet size never changes spacing or quality.
          const elapsed=performance.now()-sent;
          const work=dabs.reduce((sum,dab)=>sum+4*dab.r*dab.r,0);
          if(work>budget*.5||elapsed>24){
            const target=localOnly?8:17;
            budget=Math.max(12288,Math.min(98304,(budget+work*target/Math.max(2,elapsed))*.5));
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
    append(points:readonly Point[]){
      if(closed||ended||!points.length)return;
      for(const point of points)pending.push(point);
      schedule();
    },
    finish(){ended=true;schedule();return done;},
  };
}
