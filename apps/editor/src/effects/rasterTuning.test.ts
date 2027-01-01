import {expect,it} from 'vitest';
import {applyRasterEffects,mixFiltered} from './rasterFilters';
import {newEffect,type EffectStep} from './rasterSettings';
import {rasterTuning,type RasterEffectRequest} from './rasterTuning';

const width=29,height=23;
const source=Uint8Array.from({length:width*height*4},(_,i)=>(i*13+(i>>>3))&255);
const request=(step:EffectStep):RasterEffectRequest=>({width,height,source,steps:[step],mask:null,alphaLocked:false});

it('transfers a superseded full preview back and remixes each strength from the same original',async()=>{
  const before=source.slice();
  for(const kind of ['gaussian','box','motion','radial','lens','sharpen','unsharp','highPass','median'] as const){
    let runs=0;
    const render=rasterTuning(async()=>{runs++;return null;},source.byteLength);
    const step=newEffect(kind);
    let returned:Uint8ClampedArray|undefined;
    for(const strength of [100,42,13,100,74,20]){
      const blend=strength===74?'multiply' as const:'normal' as const;
      const settings={...request({...step,strength,blend}),alphaLocked:strength===13};
      const output=await render(settings,returned);
      const pixels=structuredClone(output.pixels,{transfer:[output.pixels.buffer]});
      const expected=applyRasterEffects(source,width,height,settings.steps,null,settings.alphaLocked);
      expect(pixels.every((value,i)=>value===expected[i])).toBe(true);
      returned=output.full?structuredClone(pixels,{transfer:[pixels.buffer]}):undefined;
    }
    expect(runs).toBe(1);
    expect(source).toEqual(before);
  }
});

it('invalidates on new inputs, coordinates, filter parameters, missing loans and mask changes',async()=>{
  let runs=0;
  const render=rasterTuning(async()=>{runs++;return null;},source.byteLength);
  const step={...newEffect('gaussian'),strength:48};
  const base=request(step),changed={...base,source:source.slice().reverse()};
  const inputs:RasterEffectRequest[]=[
    request(newEffect('gaussian')),base,
    request({...step,values:[6,1]}),base,
    changed,{...changed,height:width,width:height},base,
    {...base,mask:Uint8Array.from({length:width*height},(_,i)=>i%256)},
    {...base,steps:[step,newEffect('brightness')]},
    request({...step,values:[0,0],blend:'difference'}),base,
  ];
  for(const input of inputs){
    const {source,width,height,steps,mask}=input;
    const output=await render(input);
    const expected=applyRasterEffects(source,width,height,steps,mask);
    expect(output.pixels.every((value,i)=>value===expected[i])).toBe(true);
  }
  expect(runs).toBe(inputs.length);
  const limited=rasterTuning(async()=>{runs++;return null;},source.byteLength-1);
  expect((await limited(inputs[0]!)).full).toBe(false);
  await limited(base);await limited(base);
  expect(runs).toBe(inputs.length+3);
});

it('matches masked scalar blending on every input/output alpha pair including hidden RGB',()=>{
  const input=new Uint8Array(256*256*4),filtered=input.slice(),mask=new Uint8Array(256**2).fill(255);
  for(let i=0;i<256**2;i++){
    input.set([23,(i*71)&255,191,i>>>8],i*4);
    filtered.set([67,165,(i*29)&255,i&255],i*4);
  }
  for(const strength of [5,37,50,73,99])for(const locked of [false,true]){
    const step={...newEffect('gaussian'),strength};
    const out=new Uint8ClampedArray(filtered),ref=out.slice();
    mixFiltered(input,filtered,ref,256,step,mask,locked,false);
    mixFiltered(input,out,out,256,step,null,locked,false);
    expect(out.every((v,i)=>v===ref[i])).toBe(true);
  }
});
