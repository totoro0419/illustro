import {applyRasterEffects,mixFiltered} from './rasterFilters';
import {readEffectSteps,type EffectStep} from './rasterSettings';

export type RasterEffectRequest=Readonly<{source:Uint8Array;width:number;height:number;steps:readonly EffectStep[];mask:Uint8Array|null;alphaLocked:boolean}>;
const eligible=new Set(['gaussian','box','motion','radial','lens','sharpen','unsharp','highPass','median']);

// One immutable input per worker. Reuse only the unblended result of a
// single neighbourhood operation with identical parameters. The panel
// can lend a superseded 100% preview back without cloning any pixels.
export function rasterTuning(parallel:(request:RasterEffectRequest)=>Promise<Uint8ClampedArray|null>,budget:number){
  let last:{source:Uint8Array;width:number;height:number;step:EffectStep;raw:Uint8ClampedArray|null}|undefined;
  return async(request:RasterEffectRequest,returned?:Uint8ClampedArray)=>{
    const {source,width,height,steps,mask,alphaLocked}=request;
    const candidate=steps.length===1?steps[0]:undefined;
    const step=candidate&&candidate.enabled&&candidate.strength>0&&!mask&&!candidate.mask&&!candidate.resource&&
      eligible.has(candidate.kind)&&source.length===width*height*4&&source.byteLength<=budget
      ?readEffectSteps(steps)?.[0]:undefined;
    // At zero radius/amount some filters are true no-ops even with a
    // non-normal blend. Leave those and scoped recipes on the normal path.
    if(!step||!step.values[0]){
      last=undefined;
      return {pixels:await parallel(request)??applyRasterEffects(source,width,height,steps,mask,alphaLocked),full:false};
    }
    const values=last?.step.values;
    let raw=last&&values&&last.source===source&&last.width===width&&last.height===height&&
      last.step.kind===step.kind&&step.values.every((value,i)=>value===values[i])
      ?last.raw??returned:undefined;
    last=undefined;
    if(!(raw instanceof Uint8ClampedArray)||raw.length!==source.length||raw.buffer===source.buffer){
      const full=[{...step,strength:100,blend:'normal' as const}];
      raw=await parallel({...request,steps:full,alphaLocked:false})??applyRasterEffects(source,width,height,full,null);
    }
    const full=step.strength===100&&!alphaLocked&&(!step.blend||step.blend==='normal');
    last={source,width,height,step,raw:full?null:raw};
    if(full)return {pixels:raw,full};
    const pixels=new Uint8ClampedArray(source.length);
    mixFiltered(source,raw,pixels,width,step,null,alphaLocked,false);
    return {pixels,full};
  };
}
