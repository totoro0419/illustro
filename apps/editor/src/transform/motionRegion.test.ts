import {expect,it} from 'vitest';
import {initialTransform,transformRaster,type Transform} from './geometry';
import {gridMesh} from './mesh';
import {changedMotion,renderMotionRegion} from './motionRegion';

const width=319,height=203;
const src=Uint8Array.from({length:width*height*4},(_,i)=>Math.imul(i+1,2654435761)>>>24);
function compare(before:Transform,after:Transform){
  for(const [w,h] of [[127,81],[width,height]] as const){
    const rect=changedMotion(before,after,width,height,w,h)!;
    expect(rect.width*rect.height).toBeLessThan(w*h/2);
    const patch=renderMotionRegion(src,width,height,after,w,h,rect);
    const render=(t:Transform)=>transformRaster(src,width,height,t,null,w,h,false,t.mode==='liquify'?
      transformRaster(src,width,height,{...t,liquify:[]},null,w,h):undefined);
    const actual=render(before),expected=render(after);
    for(let j=0;j<rect.height;j++)
      actual.set(patch.subarray(j*rect.width*4,(j+1)*rect.width*4),((j+rect.y)*w+rect.x)*4);
    expect(actual.findIndex((n,i)=>n!==expected[i])).toBe(-1);
  }
}
it('a sparse dab update reproduces the entire image including a changed prefix and an erased tail',()=>{
  for(const interpolation of ['nearest','bilinear'] as const){
    const stroke={mode:'push' as const,strength:.73,radius:27,points:[
      {x:12,y:90,pressure:1},{x:101,y:115,pressure:.75},{x:139,y:119,pressure:.38}]};
    const a:Transform={...initialTransform,interpolation,mode:'liquify',liquify:[stroke]};
    const b={...a,liquify:[{...stroke,points:[...stroke.points.slice(0,-1),
      {x:127,y:117,pressure:.65},{x:152,y:121,pressure:1}]}]};
    compare(a,b);compare(b,a);
    expect(changedMotion(b,{...a,liquify:[{...stroke,mode:'protect'}]},width,height,120,98)).toBeUndefined();
  }
});
it('mesh updates cover both sides of moving edges, including vacated pixels',()=>{
  const bounds={x:19,y:16,width:270,height:153};
  const controls=gridMesh(bounds,6,6);
  const a:Transform={...initialTransform,mode:'mesh-grid',interpolation:'bilinear',mesh:{bounds,controls}};
  for(const index of [0,14,32,35]){
    const points=controls.points.map((p,i)=>index===i?{...p,x:p.x+14.25,y:p.y-9.75}:p);
    const b={...a,mesh:{bounds,controls:{...controls,points}}};
    compare(a,b);compare(b,a);
  }
});
