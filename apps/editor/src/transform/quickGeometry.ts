import type {TransformPoint as Point,TransformQuad} from '@illustro/core';
import type {Transform} from './geometry';

// Midpoints follow the four corners and rotation control (indices 5..8).
// The opposing edge is fixed, even on a rotated or mirrored layer.
export function stretchEdge(base:Transform,index:number,delta:Point,width:number,height:number):Transform{
  const a=base.angle*Math.PI/180,c=Math.cos(a),s=Math.sin(a);
  const horizontal=index===6||index===8;
  const sign=index===5||index===8?-1:1;
  const u=horizontal?delta.x*c+delta.y*s:0,v=horizontal?0:delta.y*c-delta.x*s;
  const sx=base.sx+sign*u/width,sy=base.sy+sign*v/height;
  if(!Number.isFinite(sx*sy)||Math.abs(sx*sy)<1e-6)return base;
  return {...base,sx,sy,dx:base.dx+(c*u-s*v)/2,dy:base.dy+(s*u+c*v)/2};
}

// Drag along the nearer of the two adjacent edge directions. Move the
// other end equally inwards/outwards, keeping the edge midpoint stationary.
export function trapezoidCorners(q:TransformQuad,index:number,p:Point):TransformQuad{
  const a=q[index]!,dx=p.x-a.x,dy=p.y-a.y;
  const axes=[(index+1)%4,(index+3)%4].map(i=>{
    const b=q[i]!,x=b.x-a.x,y=b.y-a.y,length=Math.hypot(x,y)||1;
    return {i,x,y,length,along:(dx*x+dy*y)/length};
  });
  const axis=Math.abs(axes[0]!.along)>=Math.abs(axes[1]!.along)?axes[0]!:axes[1]!;
  const k=Math.min(.495,axis.along/axis.length);
  const result:[Point,Point,Point,Point]=[...q],b=q[axis.i]!;
  result[index]={x:a.x+axis.x*k,y:a.y+axis.y*k};
  result[axis.i]={x:b.x-axis.x*k,y:b.y-axis.y*k};
  return result;
}
