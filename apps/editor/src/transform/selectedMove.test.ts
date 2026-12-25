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
