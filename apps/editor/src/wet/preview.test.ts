import {expect,it} from 'vitest';
import {prepareBroad} from './broad';
import {wetPresets} from './presets';
import {WetRaster} from './raster';
import {WetPath} from './dynamics';

it('keeps thick live marks and the final raster identical across intermediate frames',()=>{
 const area={x:0,y:0,width:384,height:288};
 for(const id of ['wet-01','wet-08','wet-14','wet-21','wet-24','wet-26','wet-28']){
  const s={...wetPresets.find(p=>p.id===id)!.settings,size:192,color:[10,30,70]};
  const source=new Uint8ClampedArray(area.width*area.height*4);
  if(id!=='wet-01'&&id!=='wet-08'){
   for(let i=0;i<source.length;i+=4){source[i]=189;source[i+3]=(i>>2)%192;}
  }
  const out=source.slice(),preview=WetRaster.preview(s,false,area,out,source,null,false);
  const r=new WetRaster(s,false,area,area.width);
  r.add({key:0,input:{destination:{area,pixels:source},selection:null,reference:null}});
  const points=[{x:115,y:144,pressure:1},{x:273,y:144,pressure:1}];
  for(const batch of new WetPath(s).batches(points,true)){
   for(const dab of batch.dabs){preview.stamp(dab);r.stamp(dab);}
   preview.pixels(); // Never mix the display-only edge back into pigment.
  }
  const exact=r.patches()[0]!.pixels,shown=preview.pixels();
  expect(shown.every((v,i)=>v===exact[i]),id).toBe(true);
 }
});

it('matches the packed oil scanline on unaligned output with a feathered mask and locked alpha',()=>{
  const area={x:0,y:0,width:190,height:122},n=area.width*area.height;
  const source=Uint8ClampedArray.from({length:n*4},(_,i)=>(i*37+(i>>5))&255);
  const selection=Uint8Array.from({length:n},(_,i)=>i%11?(i*7)&255:0);
  const out=new Uint8ClampedArray(n*4+1).subarray(1);
  out.set(source);
  const settings={...wetPresets[13]!.settings,size:192,color:[183,47,68]};
  const preview=WetRaster.preview(settings,true,area,out,source,selection,false);
  const raster=new WetRaster(settings,true,area,256);
  raster.add({key:0,input:{destination:{area,pixels:source},selection,reference:null}});
  const points=[{x:31,y:43,pressure:.47},{x:165,y:70,pressure:1},{x:89,y:38,pressure:.61}];
  for(const batch of new WetPath(settings).batches(points,true)){
    for(const dab of batch.dabs){preview.stamp(dab);raster.stamp(dab);}
  }
  expect(out.some((v,i)=>v!==source[i])).toBe(true);
  expect(out.every((v,i)=>(i%4!==3&&selection[i>>2]!==0)||v===source[i])).toBe(true);
  const expected=raster.patches()[0]!.pixels;
  expect(out.findIndex((v,i)=>v!==expected[i])).toBe(-1);
});

it('matches scalar oil, water and blur colour and damage on odd rows, rotated tips and a partial last page',async()=>{
  await prepareBroad();
  const area={x:256,y:512,width:255,height:157},n=area.width*area.height;
  const source=Uint8ClampedArray.from({length:n*4},(_,i)=>(i*37+(i>>5))&255);
  for(const id of [1,4,9,13,14,24,25]){
    const s={...wetPresets[id-1]!.settings,size:256,color:[255,0,98]};
    const separate=id===4||id===14;
    const out=separate?new Uint8ClampedArray(n*4):source.slice();
    const unaligned=new Uint8ClampedArray(n*4+1).subarray(1);
    unaligned.set(out);
    // The unaligned view cannot use the packed SIMD path.
    const scalar=WetRaster.preview(s,false,area,unaligned,source,null,separate);
    const packed=WetRaster.preview(s,false,area,out,source,null,separate);
    const points=[{x:383.5,y:590.5,pressure:1},{x:510.7,y:637,pressure:.48},{x:386,y:568.3,pressure:.9}];
    for(const batch of new WetPath(s).batches(points,true))for(const dab of batch.dabs){
      scalar.stamp(dab);packed.stamp(dab);
      expect(packed.damage()).toEqual(scalar.damage());
      const expected=scalar.pixels();
      expect(packed.pixels().findIndex((v,i)=>v!==expected[i])).toBe(-1);
    }
  }
});

it('keeps raw water and its wet edge separate when switching between wide and narrow contacts',async()=>{
  await prepareBroad();
  const area={x:256,y:0,width:127,height:123},n=area.width*area.height;
  const pixels=new Uint8ClampedArray(n*4);
  const settings={...wetPresets[0]!.settings,size:192,color:[40,11,144]};
  // The fully opaque selection exercises the scalar path with the same coverage.
  const runs=[null,new Uint8Array(n).fill(255)].map(selection=>({
    raster:new WetRaster(settings,false,area,256),
    input:{destination:{area,pixels},reference:null,selection}
  }));
  for(const {raster,input} of runs)raster.add({key:0,input});
  for(const [x,pressure,pigment] of [[300,1,0],[355,.82,.5],[313,.01,.6],[320,.97,0],[305,1,.73]] as const){
    const dab=[...new WetPath(settings).batches([{x,y:76,pressure}],true)][0]!.dabs[0]!;
    const [wide,scalar]=runs.map(({raster,input})=>{
      raster.stamp({...dab,pigment});
      const patches=raster.patches(),resume=raster.release(0);
      raster.add({key:0,input,...(resume?{resume}:{})});
      return {patches,resume};
    });
    expect(wide!.patches.map(p=>p.area)).toEqual(scalar!.patches.map(p=>p.area));
    for(const [i,p] of wide!.patches.entries())expect(p.pixels.findIndex((v,j)=>v!==scalar!.patches[i]!.pixels[j])).toBe(-1);
    expect(wide!.resume?.area).toEqual(scalar!.resume?.area);
    if(wide!.resume){
      const expected=scalar!.resume!;
      expect(wide!.resume.pixels.findIndex((v,i)=>v!==expected.pixels[i])).toBe(-1);
      expect(wide!.resume.pool!.findIndex((v,i)=>v!==expected.pool![i])).toBe(-1);
    }
    expect(!!wide!.resume?.pool).toBe(x!==300);
  }
});

it('reuses the display contour without baking it into the next contact or repainting the old path',()=>{
  const area={x:256,y:512,width:226,height:196};
  const settings={...wetPresets[0]!.settings,size:32,color:[42,75,132]};
  const source=new Uint8ClampedArray(area.width*area.height*4);
  const ink=WetRaster.preview(settings,false,area,source.slice(),source,null,false);
  const exact=new WetRaster(settings,false,area,256);
  exact.add({key:0,input:{destination:{area,pixels:source},reference:null,selection:null}});
  const points=[{x:296,y:555},{x:438,y:582},{x:311,y:560},{x:461,y:699}];
  let first:Uint8ClampedArray|undefined,count=0;
  for(const batch of new WetPath(settings).batches(points,true))for(const dab of batch.dabs){
    ink.stamp(dab);exact.stamp(dab);
    const update=ink.damage()!;
    expect(update.width).toBeLessThan(42);
    const shown=ink.pixels();
    first??=shown;
    expect(shown===first).toBe(true);
    expect(ink.damage()).toBeNull();
    count++;
  }
  expect(count).toBeGreaterThan(40);
  const final=exact.patches()[0]!.pixels;
  expect(ink.pixels().every((v,i)=>v===final[i])).toBe(true);
});

it('rechecks a missing neighbour at the next contact and clips a partial last page',async()=>{
  await prepareBroad();
  const grid={span:256,bounds:{x:0,y:0,width:3000,height:3000}};
  const area={x:2816,y:256,width:184,height:256};
  const src=new Uint8ClampedArray(area.width*area.height*4).fill(196);
  const above={area:{...area,y:0},pixels:new Uint8ClampedArray(src.length).fill(42)};
  for(const id of [1,24,25]){
    const settings={...wetPresets[id-1]!.settings,size:128,color:[240,92,54]};
    let ready=false,reads=0;
    const neighbour=(x:number,y:number)=>{
      reads++;
      return ready&&x>=area.x&&x<3000&&y<256?above:undefined;
    };
    const plain=WetRaster.preview(settings,false,area,src.slice(),src,null,false,neighbour);
    const live=WetRaster.preview(settings,false,area,src.slice(),src,null,false,neighbour,grid);
    for(const pressure of [1,1,.12,.9]){
      const dab=[...new WetPath(settings).batches([{x:2980,y:260,pressure}],true)][0]!.dabs[0]!;
      reads=0;plain.stamp(dab);
      const unrestricted=reads;
      reads=0;live.stamp(dab);
      if(!ready)expect(reads).toBeLessThan(unrestricted);
      expect(live.damage()).toEqual(plain.damage());
      const expected=plain.pixels();
      expect(live.pixels().findIndex((v,i)=>v!==expected[i])).toBe(-1);
      ready=true;
    }
    expect(live.local()).toBe(false);
    expect(live.pixels().some((v,i)=>v!==src[i])).toBe(true);
  }
});
