import {applyRasterEffects} from './rasterFilters';
import {readEffectSteps,type EffectStep} from './rasterSettings';

export type RasterEffectRequest=Readonly<{source:Uint8Array;width:number;height:number;steps:readonly EffectStep[];mask:Uint8Array|null;alphaLocked:boolean}>;
// Only split a full-frame, single Gaussian. Include the entire vertical
// neighbourhood at each seam and discard the overlap after filtering.
async function parallelBlur({source,width,height,steps,mask,alphaLocked}:RasterEffectRequest){
  if(mask||alphaLocked||steps.length!==1||width*height<2_000_000||
     source.length!==width*height*4||typeof Worker==='undefined')return null;
  const step=readEffectSteps(steps)?.[0];
  if(step?.kind!=='gaussian'||!step.enabled||step.strength!==100||step.mask||
     step.blend&&step.blend!=='normal')return null;
  const [radius=0,preserve]=step.values;
  const count=Math.min(4,navigator.hardwareConcurrency-1,Math.floor(height/256));
  if(!Number.isInteger(radius)||radius<1||!(count>=2))return null;
  const workers:Worker[]=[],stride=width*4;
  try{
    const out=new Uint8ClampedArray(source.length);
    await Promise.all(Array.from({length:count},(_,i)=>new Promise<void>((resolve,reject)=>{
      const first=Math.floor(height*i/count),end=Math.floor(height*(i+1)/count);
      const start=Math.max(0,first-radius),stop=Math.min(height,end+radius);
      const worker=new Worker(new URL('./gaussian.worker.ts',import.meta.url),{type:'module'});
      workers.push(worker);
      worker.onerror=e=>{e.preventDefault();reject(e);};
      worker.onmessageerror=reject;
      worker.onmessage=({data}:MessageEvent<Uint8ClampedArray>)=>{
        if(!(data instanceof Uint8ClampedArray)||data.length!==(stop-start)*stride)return reject();
        out.set(data.subarray((first-start)*stride,(end-start)*stride),first*stride);
        worker.terminate();
        resolve();
      };
      const band=source.slice(start*stride,stop*stride);
      worker.postMessage({source:band,width,radius},[band.buffer]);
    })));
    if(preserve)for(let i=0;i<out.length;i+=4){
      out[i+3]=source[i+3]!;
      if(!out[i+3])out[i]=out[i+1]=out[i+2]=0;
    }
    return out;
  }catch{
    // Nested workers may be unavailable. The original source is still intact.
    return null;
  }finally{for(const worker of workers)worker.terminate();}
}

let input:Pick<RasterEffectRequest,'source'|'mask'>|null=null;
self.onmessage=async (event:MessageEvent<Omit<RasterEffectRequest,'source'>&{source:Uint8Array|null}>)=>{
  try{
    const {width,height,steps,alphaLocked}=event.data;
    if(event.data.source)input={source:event.data.source,mask:event.data.mask};
    if(!input)throw Error('効果を適用する元画像がありません。');
    const {source,mask}=input;
    const pixels=await parallelBlur({...event.data,source,mask})??applyRasterEffects(source,width,height,steps,mask,alphaLocked);
    self.postMessage({pixels},{transfer:[pixels.buffer]});
  }catch(error){self.postMessage({error:error instanceof Error?error.message:String(error)});}
};
