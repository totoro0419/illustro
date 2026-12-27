import {yieldRasterTask} from '../rasterSteps';
import type {SourceLease} from './sourceLease';
import type {AffineDetails} from './affineDetails';
import type {TransformJob,CachedTransformJob} from './worker';

type PreviewJob=Omit<TransformJob,'pixels'>&{pixels:Uint8Array|SourceLease};
export type TransformResult=Uint8ClampedArray<ArrayBuffer>|import('@illustro/core').RasterBlockTransfer;

export function runTransform(job:TransformJob,signal?:AbortSignal,details?:AffineDetails):Promise<Uint8ClampedArray<ArrayBuffer>>;
export function runTransform(job:TransformJob,signal:AbortSignal|undefined,details:AffineDetails|undefined,transferBlocks:boolean):Promise<TransformResult>;
export function runTransform(job:TransformJob,signal?:AbortSignal,details?:AffineDetails,transferBlocks=false){
  return new Promise<TransformResult>((resolve,reject)=>{
    if(signal?.aborted){reject(signal.reason);return;}
    const worker=new Worker(new URL('./worker.ts',import.meta.url),{type:'module'});
    const close=()=>{signal?.removeEventListener('abort',abort);worker.terminate();};
    const abort=()=>{close();reject(signal?.reason);};
    signal?.addEventListener('abort',abort,{once:true});
    worker.onmessage=({data})=>{
      close();
      if(details){details.selection=data.selection;details.bounds=data.bounds;details.centers=data.centers;}
      if(data.error)reject(new Error(data.error));else resolve(data.pixels);
    };
    worker.onerror=event=>{
      close();
      reject(new Error(event.message||'変形の計算に失敗しました。'));
    };
    worker.postMessage({...job,transferBlocks});
  });
}

/**
 * Transform session. It serializes requests through one worker, reuses the
 * last source image/selection and skips superseded queued requests.
 * A full-size render can reuse the immutable input, never preview output.
 */
export function createTransformPreviewRunner(){
  const worker=new Worker(new URL('./worker.ts',import.meta.url),{type:'module'});
  let disposed=false,source:PreviewJob['pixels']|null=null,selection:TransformJob['selection']=null;
  let postPaint:TransformJob['postPaint']=undefined;
  let lastPreviewMask:TransformJob['previewMask'];
  let originalPreset:NonNullable<TransformJob['originalStroke']>['preset']|null=null;
  let queue:Promise<void>=Promise.resolve();
  let cancelCurrent:((reason:unknown)=>void)|null=null;
  // Structured cloning a dense layer can monopolize the input thread.
  // Prepare one transferable copy in short slices. A superseding pose may
  // claim an already prepared source; disposal cancels at the next slice.
  type Staged={input:Uint8Array;bytes:Uint8Array<ArrayBuffer>};
  let picture:Staged|undefined,coverage:Staged|undefined;
  async function stage(input:Uint8Array):Promise<Staged>{
    const bytes=new Uint8Array(input.length),chunk=512*1024;
    let start=performance.now();
    for(let i=0;i<bytes.length;i+=chunk){
      bytes.set(input.subarray(i,i+chunk),i);
      if(i+chunk<bytes.length&&performance.now()-start>=3){
        await yieldRasterTask();
        if(disposed)throw Error('変形プレビューを終了しました。');
        start=performance.now();
      }
    }
    return {input,bytes};
  }
  function run(job:PreviewJob,signal?:AbortSignal,details?:AffineDetails,transferSource?:boolean):Promise<Uint8ClampedArray<ArrayBuffer>>;
  function run(job:PreviewJob,signal:AbortSignal|undefined,details:AffineDetails|undefined,transferSource:boolean,transferBlocks:boolean):Promise<TransformResult>;
  function run(job:PreviewJob,signal?:AbortSignal,details?:AffineDetails,transferSource=false,transferBlocks=false){
    const task=queue.then(()=>new Promise<TransformResult>((resolve,reject)=>{
      if(disposed||signal?.aborted){reject(signal?.reason??Error('変形プレビューを終了しました。'));return;}
      let stream:ReturnType<SourceLease['open']>|undefined;
      const complete=()=>{stream?.close();worker.onmessage=null;worker.onerror=null;cancelCurrent=null;};
      cancelCurrent=reason=>{complete();reject(reason);};
      worker.onmessage=({data})=>{
        complete();
        if(data.error&&stream||data.retired)source=null;
        if(data.retired&&details)details.retired=data.retired;
        if(details){details.selection=data.selection;details.bounds=data.bounds;details.centers=data.centers;}
        if(disposed||signal?.aborted)reject(signal?.reason??Error('古いプレビューを取り消しました。'));
        else if(data.error)reject(new Error(data.error));
        else resolve(data.pixels);
      };
      worker.onerror=event=>{
        complete();disposed=true;worker.terminate();
        reject(new Error(event.message||'変形プレビューを計算できませんでした。'));
      };
      const {pixels,selection:mask,postPaint:brushPasses,previewMask,originalStroke,...rest}=job;
      const message:CachedTransformJob={...rest,kind:'cached',
        ...(selection===mask?{}:{selection:mask}),
        ...(postPaint===brushPasses?{}:{postPaint:brushPasses}),
        ...(lastPreviewMask===previewMask?{}:{previewMask}),
        ...(originalStroke?{originalStroke:{samples:originalStroke.samples,seed:originalStroke.seed,alphaLocked:originalStroke.alphaLocked,
          ...(originalPreset===originalStroke.preset?{}:{preset:originalStroke.preset})}}:{})};
      const dispatch=async()=>{
        const transfer:Transferable[]=[];
        const check=()=>{
          if(disposed||signal?.aborted)throw signal?.reason??Error('変形プレビューを終了しました。');
        };
        if(source!==pixels){
          if(!(pixels instanceof Uint8Array)){
            // Finish the shared input even when the initial pose has
            // been superseded. Disposal closes the port immediately.
            stream=pixels.open();
            message.input=stream.port;
            transfer.push(stream.port);
          }else if(transferSource&&pixels.buffer instanceof ArrayBuffer){
            message.pixels=pixels;
            transfer.push(pixels.buffer);
          }else if(pixels.length>=2*1024*1024){
            if(picture?.input!==pixels){picture=undefined;picture=await stage(pixels);}
            message.pixels=picture.bytes;
            transfer.push(picture.bytes.buffer);
          }else message.pixels=pixels;
        }
        if(message.selection&&message.selection.alpha.length>=2*1024*1024){
          const alpha=message.selection.alpha;
          if(coverage?.input!==alpha){coverage=undefined;coverage=await stage(alpha);}
          message.selection={...message.selection,alpha:coverage.bytes};
          transfer.push(coverage.bytes.buffer);
        }
        check();
        worker.postMessage({...message,transferBlocks,...(transferBlocks&&details?.retireInput?{retireInput:true}:{})},transfer);
        picture=coverage=undefined;
        source=pixels;selection=mask;postPaint=brushPasses;lastPreviewMask=previewMask;
        if(originalStroke)originalPreset=originalStroke.preset;
      };
      void dispatch().catch(error=>{if(!disposed)complete();reject(error);});
    }));
    queue=task.then(()=>undefined,()=>undefined);
    // Return promptly when a queued or running preview is superseded.
    // Keep the worker task serialized until its response arrives so that
    // later requests never attach handlers to the previous worker response.
    if(!signal)return task;
    let onAbort:()=>void=()=>{};
    const canceled=new Promise<never>((_resolve,reject)=>{
      onAbort=()=>reject(signal.reason??Error('古いプレビューを取り消しました。'));
      signal.addEventListener('abort',onAbort,{once:true});
      if(signal.aborted)onAbort();
    });
    return Promise.race([task,canceled]).finally(()=>{
      signal.removeEventListener('abort',onAbort);
    });
  }
  function dispose(){
    if(disposed)return;
    disposed=true;
    cancelCurrent?.(Error('変形プレビューを終了しました。'));
    worker.terminate();picture=coverage=undefined;source=null;selection=null;postPaint=undefined;originalPreset=null;
  }
  function finish(job:PreviewJob,signal?:AbortSignal,details?:AffineDetails,transferBlocks=false){
    if(disposed)return runTransform({...job,pixels:job.pixels instanceof Uint8Array?job.pixels:job.pixels.pixels()},signal,details,transferBlocks);
    // Reset preview-only brush passes and protection explicitly. The
    // document applies post-paint once after receiving the full-sized result.
    return run({...job,showProtection:false,postPaint:[]},signal,details,false,transferBlocks);
  }
  return {run,dispose,finish};
}
