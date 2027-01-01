// In a disposable build, put stage8 in old/ and copy this to apps/editor/src/hotpaths.test.ts.
import {it,expect} from 'vitest';
import {writeFileSync} from 'node:fs';
import {gaussianRows} from './effects/gaussian';
import {transformRaster,initialTransform,type Transform} from './transform/geometry';
import {gaussianRows as oldBlur} from '../../../old/apps/editor/src/effects/gaussian';
import {transformRaster as oldWarp} from '../../../old/apps/editor/src/transform/geometry';
it('matches stage8 bytes and times isolated computations',()=>{
 let checks=0,seed=99;
 function equal(a:Uint8ClampedArray,b:Uint8ClampedArray){
   expect(Buffer.compare(new Uint8Array(a.buffer),new Uint8Array(b.buffer))).toBe(0);checks++;
 }
 function generate(w:number,h:number,offset=0){
   const arr=new Uint8Array(w*h*4+offset).subarray(offset);
   for(let i=0;i<arr.length;i++){seed=(Math.imul(seed,1664525)+1013904223)>>>0;arr[i]=seed>>>24;}
   return arr;
 }
 const stroke={mode:'push' as const,radius:11,strength:.85,points:[{x:10,y:12,pressure:1},{x:19,y:8,pressure:.5}]};
 const modes:Transform['mode'][]=['liquify','twist','push','pinch','expand','restore','affine','perspective'];
 for(const offset of [0,1]){
   const w=49,h=63,src=generate(w,h,offset);
   for(let y=1;y<h;y++)if(y%17)src.copyWithin(y*w*4,(y-1)*w*4,y*w*4);
   src.fill(0,0,w*8);src[0]=43;
   for(const r of [1,2,5,15,33,75])equal(oldBlur(src,w,h,r),gaussianRows(src,w,h,r));
   for(const mode of modes)for(const interpolation of ['nearest','bilinear','area'] as const){
     const t={...initialTransform,mode,interpolation,radius:8,cx:13.4,cy:26,angle:24,warpX:3,warpY:-4,liquify:[stroke,{...stroke,mode:'protect' as const,points:[{x:45,y:35,pressure:.8}]}]};
     for(const size of [w,27])equal(oldWarp(src,w,h,t,null,size,h,true),transformRaster(src,w,h,t,null,size,h,true));
   }
 }
 const width=4000,src=generate(width,width),times:Record<string,number[][]>={};
 function measure(name:string,a:()=>Uint8ClampedArray,b:()=>Uint8ClampedArray){
   const pair=[[],[]] as number[][];times[name]=pair;
   for(const order of [[0,1],[1,0],[0,1]]){
     let prior:Uint8ClampedArray|undefined;
     for(const id of order){
       const run=id?b:a,start=performance.now(),out=run();
       pair[id]!.push(Math.round((performance.now()-start)*10)/10);
       if(prior)equal(prior,out);
       prior=out;
     }
   }
 }
 for(const t of [{...initialTransform,angle:24,cx:2000,cy:2000},{...initialTransform,mode:'liquify' as const,liquify:[{...stroke,radius:140,points:[{x:2000,y:2000,pressure:1},{x:2050,y:2010,pressure:.6}]}]}]){
   measure(t.mode,()=>oldWarp(src,width,width,t),()=>transformRaster(src,width,width,t));
 }
 for(const name of ['dense','repeated']){
   if(name==='repeated')for(let y=1;y<width;y++)if(y%200)src.copyWithin(y*width*4,(y-1)*width*4,y*width*4);
   measure(name,()=>oldBlur(src,width,width,6),()=>gaussianRows(src,width,width,6));
 }
 writeFileSync('hotpaths.json',JSON.stringify({width,checks,times},null,2)+'\n');
},240000);
