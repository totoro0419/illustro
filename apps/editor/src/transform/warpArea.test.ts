import {describe,expect,it} from 'vitest';
import {initialTransform,transformRaster,type Transform} from './geometry';

describe('C07-014 area filtering of four-corner and curved transforms',()=>{
 it('includes narrow repeating stripes during 64x four-corner reduction',()=>{
  const width=2048,height=4,source=new Uint8Array(width*height*4);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
   const value=x%64<2?255:0;source.set([value,value,value,255],(y*width+x)*4);
  }
  for(const mode of ['free','projective','skew'] as const){
   const settings:Transform={...initialTransform,mode,interpolation:'area',quadrilateral:{
    bounds:{x:0,y:0,width,height},corners:[{x:0,y:0},{x:32,y:0},{x:32,y:height},{x:0,y:height}]}};
   const result=transformRaster(source,width,height,settings);
   for(let x=1;x<31;x++){
    expect(result[(width+x)*4]).toBe(8);expect(result[(width+x)*4+3]).toBe(255);
   }
  }
 });
 it('keeps partial selected alpha and transparent colors during perspective reduction',()=>{
  const width=128,height=16,source=new Uint8Array(width*height*4),alpha=new Uint8Array(width*height).fill(128);
  for(let i=0;i<width*height;i++)source.set(i%2?[0,0,255,0]:[255,0,0,255],i*4);
  const settings={...initialTransform,mode:'perspective' as const,interpolation:'area' as const,
   sx:.125,sy:.5,perspective:.3,cx:0,cy:0};
  const result=transformRaster(source,width,height,settings,{width,height,alpha});
  const at=(4*width+5)*4;
  expect(result[at]).toBeGreaterThan(240);expect(result[at+2]).toBe(0);
  expect(result[at+3]).toBeGreaterThan(0);expect(result[at+3]).toBeLessThan(180);
 });
});

it('keeps the stationary cutout when the whole destination lies outside the canvas',()=>{
  const width=51,height=47,source=Uint8Array.from({length:width*height*4},(_,i)=>i*27%256);
  const mask={width,height,alpha:Uint8Array.from({length:width*height},(_,i)=>[0,255,i%255][i%3]!)};
  const settings:Transform={...initialTransform,mode:'projective',interpolation:'area',quadrilateral:{
    bounds:{x:0,y:0,width,height},corners:[{x:100,y:0},{x:151,y:0},{x:151,y:47},{x:100,y:47}]}};
  for(const [w,h] of [[width,height],[13,12]] as const){
    const out=transformRaster(source,width,height,settings,mask,w,h);
    const expected=new Uint8ClampedArray(w*h*4);
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const p=Math.floor((y+.5)*(height/h))*width+Math.floor((x+.5)*(width/w)),i=(y*w+x)*4;
      const a=source[p*4+3]!/255*(1-mask.alpha[p]!/255);
      if(!a)continue;
      expected.set(source.subarray(p*4,p*4+3),i);expected[i+3]=a*255;
    }
    expect(out.every((v,i)=>v===expected[i])).toBe(true);
  }
});
