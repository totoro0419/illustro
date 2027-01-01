import {applyMask} from './maskPixels';
import type {MaskData} from './mask';
// Retain at most one idle worker between copy, cut, and move. Active
// requests keep independent workers and cannot consume each other's reply.
let idle:Worker|null=null,expiry=0;
function acquire(){
  if(!idle)return new Worker(new URL('./clipboard.worker.ts',import.meta.url),{type:'module'});
  const worker=idle;idle=null;clearTimeout(expiry);
  return worker;
}
function release(worker:Worker){
  if(idle){worker.terminate();return;}
  idle=worker;
  expiry=window.setTimeout(()=>{
    if(idle===worker){idle=null;worker.terminate();}
  },15000);
}

/** Run a bounded pixel job outside the main UI thread. */
export function runMaskedPixelJob(
  source:Uint8Array|Uint8ClampedArray,mask:MaskData,
  action:'copy'|'cut'|'move',dx=0,dy=0,takeMask=false
):Promise<Uint8ClampedArray>{
  if(!Number.isSafeInteger(mask.width)||!Number.isSafeInteger(mask.height)||mask.width<1||mask.height<1||
    mask.alpha.length>64_000_000||mask.width*mask.height*4!==source.length||mask.alpha.length!==mask.width*mask.height)
    return Promise.reject(Error('選択範囲と画像の大きさが異なります。'));
  // Isolate even an aliased subarray. A <=64 KiB copy finishes in a
  // bounded pass without worker startup, messaging or mask duplication.
  if(action!=='move'&&mask.alpha.length<=16384){
    const pixels=new Uint8ClampedArray(source);
    applyMask(pixels,mask.alpha,action==='copy');
    return Promise.resolve(pixels);
  }
  let worker:Worker;
  try{worker=acquire();}
  catch{return Promise.reject(Error('画像処理を別の処理で開始できませんでした。'));}
  // The pixel readback is an independent owned snapshot. Transfer its ArrayBuffer
  // without copying the 4k canvas; the mask gets a copy because it remains active.
  const pixels=source.byteOffset===0&&source.byteLength===source.buffer.byteLength
    ?new Uint8ClampedArray(source.buffer as ArrayBuffer)
    :new Uint8ClampedArray(source);
  // A freshly cropped mask already belongs exclusively to this request.
  const selection=takeMask&&mask.alpha.buffer!==pixels.buffer&&mask.alpha.buffer instanceof ArrayBuffer&&
    !mask.alpha.byteOffset&&mask.alpha.byteLength===mask.alpha.buffer.byteLength?mask.alpha:mask.alpha.slice();
  return new Promise((resolve,reject)=>{
    const timeout=window.setTimeout(()=>{
      finish();reject(Error('選択画像の処理を完了できませんでした。もう一度お試しください。'));
    },60000);
    const finish=(reuse=false)=>{
      clearTimeout(timeout);
      worker.onmessage=worker.onerror=worker.onmessageerror=null;
      if(reuse)release(worker);else worker.terminate();
    };
    worker.onmessage=(event:MessageEvent<{ok:boolean;pixels?:Uint8ClampedArray;error?:string}>)=>{
      if(event.data?.ok&&event.data.pixels instanceof Uint8ClampedArray&&event.data.pixels.length===mask.width*mask.height*4){
        finish(true);resolve(event.data.pixels);
      }else{finish();reject(Error(event.data?.error??'選択画像を処理できませんでした。'));}
    };
    worker.onerror=event=>{
      finish();reject(Error(event.message||'選択画像の処理に失敗しました。'));
    };
    worker.onmessageerror=()=>{finish();reject(Error('選択画像を処理できませんでした。'));};
    try{
      worker.postMessage({id:1,type:action,width:mask.width,height:mask.height,image:pixels,
        mask:selection,dx,dy},[pixels.buffer,selection.buffer]);
    }catch(error){finish();reject(error);}
  });
}
