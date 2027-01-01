import {renderFrozenArtwork,type FrozenExport} from '../export/basicExport';

export async function gradientRender(input:FrozenExport,signal:AbortSignal){
  signal.throwIfAborted();
  if(typeof OffscreenCanvas!=='undefined'&&input.width*input.height>262144){
    let worker:Worker|undefined;
    try{
      worker=new Worker(new URL('./gradient.worker.ts',import.meta.url),{type:'module'});
      const image=await new Promise<Uint8ClampedArray|null>((resolve,reject)=>{
        signal.addEventListener('abort',()=>reject(signal.reason),{once:true});
        worker!.onmessage=e=>resolve(e.data);
        worker!.onerror=worker!.onmessageerror=()=>resolve(null);
        worker!.postMessage(input);
      });
      if(image)return image;
    }catch{signal.throwIfAborted();}
    finally{worker?.terminate();}
  }
  signal.throwIfAborted();
  return renderFrozenArtwork(input);
}
