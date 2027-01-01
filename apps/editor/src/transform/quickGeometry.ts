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

// Only the grabbed corner follows the pointer. Each side of the triangle
// formed by the other three corners is a boundary: crossing one would fold
// the image. Clip the drag along its own direction, including on mirrors.
export function trapezoidCorners(q:TransformQuad,index:number,p:Point):TransformQuad{
  const start=q[index]!;
  if(!Number.isFinite(p.x)||!Number.isFinite(p.y)||start.x===p.x&&start.y===p.y)return q;
  let amount=1;
  const fixed=[q[(index+1)%4]!,q[(index+2)%4]!,q[(index+3)%4]!];
  for(const [i,a] of fixed.entries()){
    const b=fixed[(i+1)%3]!;
    const dx=b.x-a.x,dy=b.y-a.y;
    const side=(point:Point)=>dx*(point.y-a.y)-dy*(point.x-a.x);
    const from=side(start),to=side(p)*Math.sign(from),distance=Math.abs(from);
    // Stay slightly above validQuadrilateral's area tolerance near a fold.
    const limit=Math.min(distance,Math.max(.004,.01*Math.hypot(dx,dy)));
    if(to<limit)amount=Math.min(amount,(distance-limit)/(distance-to));
  }
  if(!amount)return q;
  const next:[Point,Point,Point,Point]=[...q];
  next[index]=amount===1?{x:p.x,y:p.y}:{x:start.x+(p.x-start.x)*amount,y:start.y+(p.y-start.y)*amount};
  return next;
}

// Skew translates a complete edge. Use the very same corners for the
// handles, in-flight projection and release, including the wraparound edge.
export function dragCorner(quad:TransformQuad,index:number,p:Point,skew:boolean):TransformQuad{
  const previous=quad[index]!;
  if(p.x===previous.x&&p.y===previous.y)return quad;
  const corners:[Point,Point,Point,Point]=[...quad];
  corners[index]=p;
  if(skew){
    const next=(index+1)%4,adjacent=quad[next]!;
    corners[next]={x:adjacent.x+p.x-previous.x,y:adjacent.y+p.y-previous.y};
  }
  return corners;
}
