import {describe,expect,it} from 'vitest';
import {defaultWet,paintWet,tileAlignedArea,type WetJob} from './paint';
const area={x:0,y:0,width:12,height:8};
const patch=()=>({area,pixels:new Uint8ClampedArray(area.width*area.height*4)});
const at=(x:number,y:number)=>(y*area.width+x)*4;
const job=():WetJob=>({destination:patch(),reference:null,selection:null,
  points:[{x:5.5,y:4.5}],offset:{x:0,y:0},alphaLocked:false,settings:{...defaultWet,size:5,strength:1,color:[255,0,0]}});
describe('wet and repair brushes',()=>{
  it('blurs a translucent edge in premultiplied color',()=>{
    const run=job();run.destination.pixels.set([255,120,10,255],at(6,4));
    const {pixels}=paintWet({...run,settings:{...run.settings,mode:'blur'}});
    expect([...pixels.slice(at(5,4),at(5,4)+3)]).toEqual([255,120,10]);
    expect(pixels[at(5,4)+3]).toBeGreaterThan(0);
  });
  it('clones from an immutable snapshot and honors the selection',()=>{
    const run=job(),source=patch(),selection=new Uint8Array(area.width*area.height);
    source.pixels.set([45,75,195,255],at(2,2));selection[at(5,4)/4]=255;
    const result=paintWet({...run,reference:source,selection,offset:{x:-3,y:-2},settings:{...run.settings,mode:'clone'}});
    expect([...result.pixels.slice(at(5,4),at(5,4)+4)]).toEqual([45,75,195,255]);
    expect(run.destination.pixels.some(Boolean)).toBe(false);expect(source.pixels[at(2,2)]).toBe(45);
  });
  it('produces deterministic paper and pigment texture for a saved stroke',()=>{
    const run=job(),settings={...run.settings,mode:'water' as const};
    const a=paintWet({...run,settings}),b=paintWet({...run,settings});
    expect(a.changed).toBe(true);expect(a).toEqual(b);
    expect(tileAlignedArea({x:290,y:10,width:60,height:2},400,700,256)).toEqual({x:256,y:0,width:144,height:256});
  });
});

it('copies a shaped patch with the original feathered coverage and no rectangular fringe',()=>{
  const run=job(),reference=patch(),selection=new Uint8Array(area.width*area.height);
  reference.pixels.set([30,60,90,255],at(2,2));
  reference.pixels.set([170,90,20,255],at(3,2));
  selection[at(5,4)/4]=128;
  const result=paintWet({...run,reference,selection,shapePatch:true,offset:{x:-3,y:-2},
    points:[{x:5,y:4},{x:7,y:5}],settings:{...run.settings,mode:'patch',strength:1}});
  expect([...result.pixels.slice(at(5,4),at(5,4)+4)]).toEqual([30,60,90,128]);
  expect(result.pixels[at(6,4)+3]).toBe(0);
});

it('uses independent water and pigment settings to soften and mix a watercolor stroke',()=>{
  const run=job();
  for(let y=0;y<area.height;y++) for(let x=0;x<6;x++)run.destination.pixels.set([30,65,235,180],at(x,y));
  const settings={...run.settings,mode:'water' as const,pigment:.8,diffusion:.75};
  const dry=paintWet({...run,settings:{...settings,water:0}}).pixels;
  const wet=paintWet({...run,settings:{...settings,water:1}}).pixels;
  const noPigment=paintWet({...run,settings:{...settings,water:1,pigment:0}}).pixels;
  expect(wet).not.toEqual(dry);
  expect(wet).not.toEqual(noPigment);
  expect(wet[at(6,4)]).toBeGreaterThan(30);
  expect(wet[at(6,4)+2]).toBeGreaterThan(0);
  expect(noPigment[at(6,4)+2]).toBeGreaterThan(200);
});

 it('copies straight RGBA exactly at full clone coverage, including transparency',()=>{
   const run=job(),reference=patch();run.destination.pixels.set([200,20,80,255],at(5,4));
   reference.pixels.set([30,80,190,128],at(2,2));
   const result=paintWet({...run,reference,offset:{x:-3,y:-2},settings:{...run.settings,mode:'clone'}});
   expect([...result.pixels.slice(at(5,4),at(5,4)+4)]).toEqual([30,80,190,128]);
   expect([...run.destination.pixels.slice(at(5,4),at(5,4)+4)]).toEqual([200,20,80,255]);
 });

it('changes repair brush boundary hardness without changing the full-coverage center',()=>{
 const run=job(),reference=patch();
 for(let y=0;y<area.height;y++)for(let x=0;x<area.width;x++)reference.pixels.set([30,80,190,255],at(x,y));
 for(const mode of ['clone','heal'] as const){
   const settings={...run.settings,mode,size:10,strength:1};
   const soft=paintWet({...run,reference,settings:{...settings,edge:0}}).pixels;
   const hard=paintWet({...run,reference,settings:{...settings,edge:100/100}}).pixels;
   expect([...soft.slice(at(5,4),at(5,4)+4)]).toEqual([30,80,190,255]);
   expect([...hard.slice(at(5,4),at(5,4)+4)]).toEqual([30,80,190,255]);
   expect(hard[at(9,4)+3]).toBe(255);
   expect(soft[at(9,4)+3]).toBeGreaterThan(0);
   expect(soft[at(9,4)+3]).toBeLessThan(255);
 }
});

it('samples clone offsets from pixel centers under subpixel pointer jitter',()=>{
 const run=job(),reference=patch();
 reference.pixels.set([12,34,56,255],at(2,2));reference.pixels.set([210,30,40,255],at(1,1));
 for(const jitter of [-.24,.24]){
  const result=paintWet({...run,reference,offset:{x:-3+jitter,y:-2+jitter},settings:{...run.settings,mode:'clone'}});
  expect([...result.pixels.slice(at(5,4),at(5,4)+4)]).toEqual([12,34,56,255]);
 }
});

import {paintChunks} from './paint';
import {wetPresets} from './presets';
it('retains mixed colors, brush load and wet edges across chunks for all presets',()=>{
 const run=job();
 for(let y=0;y<area.height;y++)for(let x=0;x<5;x++)run.destination.pixels.set([28,94,196,255],at(x,y));
 const results=new Set<string>();
 for(const preset of wetPresets){
   const test={...run,settings:{...preset.settings,size:6,color:[212,70,15]},points:[{x:2,y:3},{x:9,y:6}]};
   const chunks=paintChunks(test,1);
   let step=chunks.next();expect(step.done).toBe(false);
   while(!step.done)step=chunks.next();
   expect(step.value).toEqual(paintWet(test));
   expect(step.value.changed).toBe(true);
   results.add(String(step.value.pixels));
 }
 expect(results.size).toBe(wetPresets.length);
});

import {WetPath} from './dynamics';
import {WetRaster} from './raster';
import {prepareBroad} from './broad';

it('matches a single masked page across excluded, full and feathered blocks without changing the donor',async()=>{
  await prepareBroad();
  const span=128,width=span*3,height=97,bounds={x:0,y:0,width,height};
  const pixels=Uint8ClampedArray.from({length:4*width*height},(_,i)=>(31*i+(i>>8))&255);
  const selection=Uint8Array.from({length:width*height},(_,i)=>{
    const x=i%width;
    return x<span?0:x<2*span?255:255-(x-2*span)*2;
  });
  const points=[{x:6,y:72,pressure:.93},{x:192,y:45,pressure:1},{x:341,y:30,pressure:.85}];
  for(const preset of [0,12,13]){
    const settings={...wetPresets[preset]!.settings,size:148,color:[186,78,23]};
    const expected=paintWet({destination:{area:bounds,pixels},selection,settings,points,
      alphaLocked:false,reference:null,offset:{x:0,y:0}});
    const raster=new WetRaster(settings,false,bounds,span);
    const pages=Array.from({length:3},(_,key)=>{
      const area={x:key*span,y:0,width:span,height};
      const data=new Uint8ClampedArray(span*height*4),mask=new Uint8Array(span*height);
      for(let y=0;y<height;y++){
        const at=y*width+area.x;
        data.set(pixels.subarray(at*4,(at+span)*4),y*span*4);
        mask.set(selection.subarray(at,at+span),y*span);
      }
      raster.add({key,input:{destination:{area,pixels:data},reference:null,selection:mask}});
      return data;
    });
    for(const {dabs} of new WetPath(settings).batches(points,true))for(const dab of dabs)raster.stamp(dab);
    const final=raster.finish();
    expect(final.length).toBe(2);
    const actual=pixels.slice();
    for(const patch of final){
      expect(patch.pixels.buffer).not.toBe(pages[patch.area.x/span]!.buffer);
      for(let y=0;y<height;y++)actual.set(patch.pixels.subarray(y*span*4,(y+1)*span*4),(y*width+patch.area.x)*4);
    }
    expect(actual.findIndex((v,i)=>v!==expected.pixels[i])).toBe(-1);
  }
});
