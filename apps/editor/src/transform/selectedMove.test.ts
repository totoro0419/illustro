import {it,expect} from 'vitest';
import {initialTransform,transformRaster} from './geometry';
import {moveSelectedCenters} from '../fill/moveCenters';

it('preserves partial selection, clipped edges and overlapping line centers',()=>{
  const width=17,height=13,alpha=Uint8Array.from({length:width*height},(_,p)=>p*37%256);
  const mask={width,height,alpha},source=new Uint8Array(width*height*4),path:number[]=[];
  for(let p=0;p<alpha.length;p++)if(p%3){path.push(p);source[p*4+3]=255;}
  for(const dx of [-20,-2,0,5]){
    const result=transformRaster(source,width,height,{...initialTransform,dx,dy:1},mask);
    const expected=Array.from(alpha.keys()).filter(p=>result[p*4+3]!>=64);
    expect(moveSelectedCenters(path,mask,dx,1)).toEqual(expected);
  }
});
it('matches the general inverse sampler for subpixel movement',()=>{
  const width=29,height=19,alpha=Uint8Array.from({length:width*height},(_,p)=>p*37%256);
  const mask={width,height,alpha},source=Uint8Array.from({length:width*height*4},(_,p)=>p*31%256);
  for(const dx of [-2.5,0,4.1])for(const interpolation of ['bilinear','nearest'] as const){
    const pose={...initialTransform,dx,dy:-.25,cx:3.5,cy:4,interpolation};
    expect(transformRaster(source,width,height,pose,mask)).toEqual(
      transformRaster(source,width,height,{...pose,mode:'perspective',perspective:0},mask));
  }
});

it('translates partially selected semitransparent pixels exactly for every sampler, without touching the source',()=>{
  const width=21,height=14;
  const source=Uint8Array.from({length:width*height*4},(_,i)=>i*83%256);
  const alpha=Uint8Array.from({length:width*height},(_,p)=>[0,255,0,255,p*71%256,1][p%6]!);
  for(let i=0;i<alpha.length;i++){
    if(i%5===0)source[i*4+3]=0;
    if(i%7===0)source[i*4+3]=255;
  }
  const saved=source.slice(),mask={width,height,alpha};
  const unaligned=new Uint8Array(source.length+1).subarray(1);unaligned.set(source);
  for(const [dx,dy] of [[0,0],[1,0],[0,-1],[-6,5],[20,-13],[70,0],[0,20],[-100,-100]] as const){
    for(const interpolation of ['nearest','bilinear','area'] as const){
      const pose={...initialTransform,dx,dy,cx:5.5,cy:7,interpolation};
      const actual=transformRaster(source,width,height,pose,mask);
      // An unaligned byte view always uses the general inverse sampler.
      expect(actual).toEqual(transformRaster(unaligned,width,height,pose,mask));
    }
  }
  expect(source).toEqual(saved);
});
