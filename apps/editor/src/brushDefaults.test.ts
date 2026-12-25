import {describe,expect,it} from 'vitest';
import {CanonicalBuilder,compilePreset,cpuReference,referenceBrushes,validateRecord} from '@illustro/brush-rt';
import {standardBrushes} from './brushStarterPresets';
import {wetPresets} from './wet/presets';
import {wetWidth} from './wet/pressure';

describe('editor brush defaults',()=>{
 const dry=standardBrushes(referenceBrushes);
 it('ships exactly 150 distinct entries with valid sizes and adjustable ranges',()=>{
  const catalog=[...dry,...wetPresets];
  expect(dry).toHaveLength(120);
  expect(wetPresets).toHaveLength(30);
  expect(new Set(catalog.map(p=>p.id)).size).toBe(150);
  expect(new Set(catalog.map(p=>p.name)).size).toBe(150);
  for(const p of dry){
   compilePreset(p,{forceFadeGeometry:'adaptive-v1'});
   const [min,max]=p.uiSizeRange!;
   expect(min<=p.size&&p.size<=max&&max<=p.limits.size[1],p.id).toBe(true);
  }
  for(const {settings:s,id} of wetPresets){
   expect(s.size>=1&&s.size<=256&&Number.isInteger(s.size),id).toBe(true);
   expect(Object.values(s).every(v=>typeof v!=='number'||Number.isFinite(v)),id).toBe(true);
   const widths=[0,.15,.5,.8,1].map(pressure=>wetWidth(s,pressure));
   expect(widths.every((w,i)=>w>(widths[i-1]??0)),id).toBe(true);
   expect(widths[1]!/s.size,id).toBeLessThan(.37);
   expect(widths[3]!/s.size,id).toBeGreaterThan(.85);
   expect(widths[4],id).toBeCloseTo(s.size);
  }
 });
 it('keeps narrow starts independent from the upper slider limit',()=>{
  const byName=(name:string)=>dry.find(p=>p.name===name)!;
  for(const [name,size,maximum] of [['細い毛束',7,153],['太い毛束',22,441],['乱れ毛',13,279],['髪の流れ',32,666]] as const){
   const p=byName(name);
   expect(p.size).toBe(size);expect(p.uiSizeRange?.[1]).toBe(maximum);
  }
  expect(wetPresets.find(p=>p.name==='毛束筆')!.settings.size).toBe(24);
  expect(wetPresets.find(p=>p.name==='毛束ぼかし')!.settings.size).toBe(32);
 });
 it('keeps the body of a sparse pen stroke between tapered endpoints',()=>{
  for(const id of ['foundation-g-pen','illustro-comic-v1','illustro-anime-v1']){
   const p=dry.find(brush=>brush.id===id)!;
   const b=new CanonicalBuilder(p,[37,55],0,{forceFadeGeometry:'adaptive-v1',studioInput:true,freehandStabilizationScale:1});
   b.accept({x:10,y:20,t:0,pressure:1,pointerType:'pen'});
   b.accept({x:110,y:20,t:16,pressure:1,pointerType:'pen'});
   b.release({x:110,y:20,t:17,pressure:0,pointerType:'pen'});
   b.finish();
   const record=b.record();
   validateRecord(record);
   const pixels=cpuReference(record,120,40);
   const width=(x:number)=>{
    let alpha=0;
    for(let y=0;y<40;y++)alpha+=pixels[(y*120+x)*4+3]!;
    return alpha/255;
   };
   expect(width(60),id).toBeGreaterThan(.9*p.size);
   expect(width(109),id).toBeLessThan(.75*p.size);
  }
 });
 it('renders increasing ink and graphite coverage at three pressures and respects fixed-width tips',()=>{
  const coverage=(id:string,pressure:number)=>{
   const p=dry.find(p=>p.id===id)!;
   const builder=new CanonicalBuilder(p,[371,552],0,{forceFadeGeometry:'adaptive-v1',studioInput:true,freehandStabilizationScale:1});
   for(let i=0;i<25;i++)builder.accept({x:10+i*4,y:20,t:i*9,pressure,pointerType:'pen'});
   builder.finish();
   const record=builder.record();
   validateRecord(record);
   const pixels=cpuReference(record,120,40);
   let sum=0;
   for(let x=30;x<90;x++)for(let y=0;y<40;y++)sum+=pixels[(y*120+x)*4+3]!;
   return sum;
  };
  for(const id of ['foundation-g-pen','foundation-pencil','illustro-comic-v1']){
   const weak=coverage(id,.15),mid=coverage(id,.5),strong=coverage(id,1);
   expect(weak,id).toBeGreaterThan(0);expect(weak,id).toBeLessThan(mid);expect(mid,id).toBeLessThan(strong);
  }
  expect(coverage('foundation-technical',.15)).toBe(coverage('foundation-technical',1));
 });
});

it('evaluates large built-in tip geometry in all four quadrants at 128px',()=>{
 const tip=standardBrushes(referenceBrushes).find(p=>p.name==='桜')!.resources.head!;
 expect(tip.width).toBe(128);
 const quadrants=[false,false,false,false];
 tip.alpha.forEach((a,i)=>{
  if(a>.5)quadrants[Number(i%128>=64)+2*Number(i>=128*64)]=true;
 });
 expect(quadrants.every(Boolean)).toBe(true);
});
