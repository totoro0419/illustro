import {expect,it} from 'vitest';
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
