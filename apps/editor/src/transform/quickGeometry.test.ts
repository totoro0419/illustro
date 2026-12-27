import {describe,it,expect} from 'vitest';
import {initialTransform} from './geometry';
import {stretchEdge,trapezoidCorners} from './quickGeometry';

describe('direct transform handles',()=>{
 const box=[{x:0,y:0},{x:100,y:0},{x:100,y:50},{x:0,y:50}] as const;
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
 it('pairs the correct corners without crossing',()=>{
   expect(trapezoidCorners(box,0,{x:15,y:3})).toEqual([{x:15,y:0},{x:85,y:0},box[2],box[3]]);
   expect(trapezoidCorners(box,2,{x:100,y:60})).toEqual([box[0],{x:100,y:-10},{x:100,y:60},box[3]]);
   const q=trapezoidCorners(box,0,{x:130,y:1});
   expect(q[0].x).toBeLessThan(q[1].x);
 });
});
