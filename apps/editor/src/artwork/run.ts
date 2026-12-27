import type {ArtworkJob,ArtworkWorkerJob} from './worker';
import {renderArtwork} from './render';
import {ensureFont,artworkWorkerFont,verticalTextForRendering} from './fonts';
import type {ArtworkWorkerFont} from './workerFonts';
import {textFontAssetIds} from './textStyles';
import {canRenderTextInArtworkWorker} from './textWorkerSafety';
import {artworkQueuePosition,artworkWorkerFallbackAllowed,type ArtworkPriority} from './workerQueuePolicy';

// Keep a small number of drawing workers alive. Creating one for every preview
// causes repeated startup and can overload the browser during rapid edits.
type ArtworkPixels=Uint8ClampedArray<ArrayBuffer>;
type ArtworkTask={job:ArtworkWorkerJob;resolve:(pixels:ArtworkPixels)=>void;reject:(error:Error)=>void;signal?:AbortSignal;abortHandler?:()=>void;priority:ArtworkPriority};
type WorkerSlot={worker:Worker;active:ArtworkTask|null;projection?:{id:number;mask:WeakRef<object>;size:string}};
let nextProjection=0;
const MAX_WORKERS=2;
const pending:ArtworkTask[]=[];
const slots:WorkerSlot[]=[];
let mainCanvas:HTMLCanvasElement|null=null;

function asError(error:unknown):Error{
  return error instanceof Error?error:new Error(String(error));
}

function abortError(){return new DOMException('画像の更新が取り消されました。','AbortError');}

function finishTask(task:ArtworkTask,pixels?:ArtworkPixels,error?:Error){
  if(task.abortHandler)task.signal?.removeEventListener('abort',task.abortHandler);
  if(error)task.reject(error);
  else if(pixels)task.resolve(pixels);
  else task.reject(new Error('表示用の画像を取得できませんでした。'));
}

function cancelTask(task:ArtworkTask){
  const queued=pending.indexOf(task);
  if(queued!==-1)pending.splice(queued,1);
  const slot=slots.find(item=>item.active===task);
  if(slot){
    // Every slot has at most one active task, so canceling it cannot
    // interrupt an unrelated preview.
    slot.active=null;
    slot.worker.terminate();
    const index=slots.indexOf(slot);
    if(index!==-1)slots.splice(index,1);
  }
  finishTask(task,undefined,abortError());
  pumpArtwork();
}

function pumpArtwork(){
  while(pending.length){
    let slot=slots.find(item=>item.active===null);
    if(!slot){
      if(slots.length>=MAX_WORKERS)return;
      let worker:Worker;
      try{worker=new Worker(new URL('./worker.ts',import.meta.url),{type:'module'});}
      catch(error){finishTask(pending.shift()!,undefined,asError(error));continue;}
      slot={worker,active:null};
      const current=slot;
      worker.onmessage=({data}:MessageEvent<{pixels?:ArtworkPixels;error?:string}>)=>{
        const task=current.active;
        current.active=null;
        if(!task)return;
        if(data?.error)finishTask(task,undefined,new Error(data.error));
        else if(data?.pixels instanceof Uint8ClampedArray)finishTask(task,data.pixels);
        else finishTask(task,undefined,new Error('表示用の画像を取得できませんでした。'));
        pumpArtwork();
      };
      worker.onerror=event=>{
        const task=current.active;
        current.active=null;
        current.worker.terminate();
        const index=slots.indexOf(current);
        if(index!==-1)slots.splice(index,1);
        if(task)finishTask(task,undefined,new Error(event.message||'描画Workerが停止しました。'));
        pumpArtwork();
      };
      slots.push(current);
    }
    const task=pending.shift()!;
    slot.active=task;
    try{
      const job=task.job,mask=job.mask;
      // One immutable, bounded preview projection per Worker. Full artwork
      // keeps its original input and cannot depend on an evictable preview.
      const usesMask=job.previewMask||job.content.kind==='gradient'&&job.content.follow==='mask';
      if(task.priority==='preview'&&usesMask&&mask?.enabled&&mask.shape==='pixels'&&typeof WeakRef!=='undefined'&&
        Object.isFrozen(mask)&&Object.isFrozen(mask.tiles)&&job.outputWidth*job.outputHeight<=1024*1024){
        const size=[job.width,job.height,job.outputWidth,job.outputHeight].join('/');
        const prior=slot.projection;
        if(prior?.size===size&&prior.mask.deref()===mask){
          slot.worker.postMessage({...job,mask:null,projectionId:prior.id});
        }else{
          const id=++nextProjection;
          slot.worker.postMessage({...job,projectionId:id});
          slot.projection={id,mask:new WeakRef(mask),size};
        }
      }else{
        delete slot.projection;
        // Thumbnail coverage is applied once on the host after both
        // comparison halves are rendered. Avoid cloning unused tile data.
        slot.worker.postMessage(mask&&!usesMask?{...job,mask:null}:job);
      }
    }
    catch(error){slot.active=null;finishTask(task,undefined,asError(error));}
  }
}

export async function runArtwork(job:ArtworkJob,options:Readonly<{signal?:AbortSignal;priority?:ArtworkPriority}>={}):Promise<ArtworkPixels>{
  const signal=options.signal;
  if(signal?.aborted)throw abortError();
  if(job.content.kind==='text')await Promise.all(textFontAssetIds(job.content).map(ensureFont));
  if(job.content.kind==='text'&&job.content.vertical){
    const vertical=await verticalTextForRendering(job.content);
    if(vertical)job={...job,content:vertical};
  }
  if(signal?.aborted)throw abortError();
  let fonts:ArtworkWorkerFont[]=[];
  if(job.content.kind==='text'&&typeof OffscreenCanvas!=='undefined'){
    try{fonts=await Promise.all(textFontAssetIds(job.content).map(artworkWorkerFont));}catch{/* Preserve the document's already loaded faces. */}
  }
  if(signal?.aborted)throw abortError();
  const workerText=canRenderTextInArtworkWorker(job.content,fonts.map(font=>font.family));
  if((job.content.kind==='text'&&!workerText)||typeof OffscreenCanvas==='undefined'){
    mainCanvas??=document.createElement('canvas');
    return renderArtwork(job.content,job,mainCanvas);
  }
  return new Promise<ArtworkPixels>((resolve,reject)=>{
    const task:ArtworkTask={job:fonts.length?{...job,fonts}:job,resolve,reject,priority:options.priority??'interactive',...(signal?{signal}:{})};
    if(signal){
      task.abortHandler=()=>cancelTask(task);
      signal.addEventListener('abort',task.abortHandler,{once:true});
      if(signal.aborted){cancelTask(task);return;}
    }
    pending.splice(artworkQueuePosition(pending.map(item=>item.priority),task.priority),0,task);
    pumpArtwork();
  }).catch(error=>{
    if(!artworkWorkerFallbackAllowed(job.content.kind,workerText,!!signal?.aborted))throw error;
    // Unsupported worker FontFace loading falls back to the already loaded
    // document face, never to a substitute font.
    // Fall back to the original compatible main-thread renderer.
    mainCanvas??=document.createElement('canvas');
    return renderArtwork(job.content,job,mainCanvas);
  });
}
