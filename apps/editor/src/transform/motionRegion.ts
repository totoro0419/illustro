import type {Point,Transform} from './geometry';
import {inverseTransform} from './geometry';
import {liquifyMapping} from './liquify';
import {triangles} from './mesh';
import {packedRGBA,resampleMapped} from './resample';

export type MotionRegion={x:number;y:number;width:number;height:number};
const same=(p:Point,q:Point)=>p.x===q.x&&p.y===q.y;

// Compare to the last *installed* CPU frame, never the last submitted pose.
// Rasterization still reads the original source at document coordinates.
export function changedMotion(before:Transform,after:Transform,width:number,height:number,w:number,h:number):MotionRegion|undefined{
  if(!packedRGBA||before.mode!==after.mode||before.interpolation!==after.interpolation||
    after.interpolation==='area')return;
  let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;
  const cover=(p:Point,r=0)=>{
    left=Math.min(left,p.x-r);right=Math.max(right,p.x+r);
    top=Math.min(top,p.y-r);bottom=Math.max(bottom,p.y+r);
  };
  if(after.mode==='liquify'){
    const a=before.liquify??[],b=after.liquify??[];
    // Protection is also sampled at the displaced point. An edit there
    // could change the appearance of a distant unmodified dab.
    for(const strokes of [a,b])if(strokes.some(s=>s.mode==='protect'||s.mode==='unprotect'))return;
    let k=0;
    while(k<a.length&&a[k]===b[k])k++;
    for(;k<Math.max(a.length,b.length);k++){
      const prev=a[k],next=b[k];
      if(prev===next)continue;
      let i=0;
      if(prev&&next&&prev.mode===next.mode&&prev.strength===next.strength&&prev.radius===next.radius){
        while(i<prev.points.length&&i<next.points.length){
          const p=prev.points[i]!,q=next.points[i]!;
          if(!same(p,q)||p.pressure!==q.pressure)break;
          i++;
        }
      }
      for(const stroke of [prev,next])if(stroke)for(let j=i;j<stroke.points.length;j++){
        const p=stroke.points[j]!;
        cover(p,stroke.radius*Math.max(.2,Math.sqrt(p.pressure)));
      }
    }
  }else if((after.mode==='mesh-grid'||after.mode==='cage')&&before.mesh&&after.mesh){
    const a=triangles(before.mesh.bounds,before.mesh.controls),b=triangles(after.mesh.bounds,after.mesh.controls);
    if(a.length!==b.length)return;
    for(let i=0;i<a.length;i++){
      const p=a[i]!,q=b[i]!;
      if(p.target.every((v,j)=>same(v,q.target[j]!)&&same(p.source[j]!,q.source[j]!)))continue;
      // Include the vacated footprint as well as its new location.
      for(const point of p.target)cover(point);
      for(const point of q.target)cover(point);
    }
  }else return;
  const x=Math.max(0,Math.floor(left*w/width)-1),y=Math.max(0,Math.floor(top*h/height)-1);
  const r=Math.min(w,Math.ceil(right*w/width)+1),d=Math.min(h,Math.ceil(bottom*h/height)+1);
  if(!(x<r&&y<d)||(r-x)*(d-y)>=w*h*.9)return;
  return {x,y,width:r-x,height:d-y};
}

export function renderMotionRegion(source:Uint8Array,width:number,height:number,t:Transform,
  w:number,h:number,rect:MotionRegion){
  const {x,y,width:stride,height:rows}=rect;
  const out=new Uint8ClampedArray(stride*rows*4);
  const field=t.mode==='liquify'?liquifyMapping(t.liquify??[]):undefined;
  const inverse=field?.inverse??inverseTransform(t,width,height);
  return resampleMapped(source,out,width,height,w,h,inverse,t.interpolation==='nearest',
    x,y,x+stride,y+rows,undefined,{stride,offset:-x-y*stride,opaque:false,preparedRows:field?.rows(x+stride,width/w)});
}
