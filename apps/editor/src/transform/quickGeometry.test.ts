import type {TransformQuad} from '@illustro/core';
import {describe,it,expect} from 'vitest';
import {initialTransform} from './geometry';
import {quadrilateralMapping,rectCorners} from './quadrilateral';
import {stretchEdge,trapezoidCorners,dragCorner} from './quickGeometry';

describe('direct transform handles',()=>{
 const box=[{x:0,y:0},{x:100,y:0},{x:100,y:50},{x:0,y:50}] as const;
 it('moves the adjacent skew handle including the last-to-first edge, without mutating the source',()=>{
   for(let i=0;i<4;i++){
     const point={x:box[i]!.x+11,y:box[i]!.y-3};
     for(const skew of [true,false]){
       const corners=dragCorner(box,i,point,skew);
       expect(corners).toEqual(box.map((p,j)=>j===i||skew&&j===(i+1)%4?{x:p.x+11,y:p.y-3}:p));
       expect(dragCorner(box,i,box[i]!,skew)).toBe(box);
     }
   }
 });
 it('stretches just one dimension, even on a mirrored and rotated image',()=>{
   const t=stretchEdge({...initialTransform,angle:90,sx:-1},6,{x:10,y:-20},100,50);
   expect(t.sx).toBeCloseTo(-1.2);
   expect(t.sy).toBe(1);
   expect(t.dx).toBeCloseTo(0);
   expect(t.dy-50*t.sx).toBeCloseTo(50);
 });
 it('keeps the bottom stationary and rejects a collapsed image',()=>{
   const t=stretchEdge(initialTransform,5,{x:2,y:20},100,50);
   expect(t.sy).toBeCloseTo(.6);
   expect(t.dy+25*t.sy).toBeCloseTo(25);
   expect(stretchEdge(initialTransform,5,{x:0,y:50},100,50)).toBe(initialTransform);
 });
 it('drags any one corner in both axes without moving the other three',()=>{
   const bounds={x:0,y:0,width:100,height:50};
   for(const original of [box,[box[1],box[0],box[3],box[2]] as const]){
     let q:TransformQuad=original;
     for(const i of [0,2,1,3]){
       const p={x:q[i]!.x+7+i,y:q[i]!.y+3-i*2};
       const next=trapezoidCorners(q,i,p);
       expect(next).toEqual(q.map((corner,j)=>i===j?p:corner));
       const mapping=quadrilateralMapping(bounds,next,'projective');
       box.forEach(({x,y},j)=>{
         const projected=mapping.forward(x,y);
         expect(projected.x).toBeCloseTo(next[j]!.x);
         expect(projected.y).toBeCloseTo(next[j]!.y);
       });
       q=next;
     }
   }
 });
 it('maps the preview back to the same source pixels on an offset selection',()=>{
   const bounds={x:420,y:155,width:210,height:90},corners=rectCorners(bounds);
   const q=trapezoidCorners(corners,1,{x:601,y:179});
   const mapping=quadrilateralMapping(bounds,q,'projective'),m=mapping.cssMatrix!();
   for(const {x,y} of [...corners,{x:525,y:200}]){
     const w=m[3]! * x+m[7]! * y+m[15]!;
     expect(w).toBeGreaterThan(0);
     const u=(m[0]! * x+m[4]! * y+m[12]!)/w,v=(m[1]! * x+m[5]! * y+m[13]!)/w;
     const source=mapping.inverse(u,v);
     expect(source.x).toBeCloseTo(x,7);
     expect(source.y).toBeCloseTo(y,7);
   }
 });
 it('stops before crossing a fixed side or the diagonal, without pulling the neighbours',()=>{
   for(const p of [{x:130,y:1},{x:-1,y:80},{x:60,y:30}]){
     const q=trapezoidCorners(box,0,p);
     expect(q.slice(1)).toEqual(box.slice(1));
     expect(q[0]).not.toEqual(box[0]);
     expect(q[0].x/100+q[0].y/50).toBeLessThan(1);
     expect(()=>quadrilateralMapping({x:0,y:0,width:100,height:50},q,'projective')).not.toThrow();
   }
 });
});
