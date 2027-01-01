import {splitEight} from '../interaction/route';
import type {LineIndex,Region} from './lineIndex';
import type {FillSettings} from './pixels';
import type {Point} from '../transform/geometry';

// Same four samples and Uint8 truncation as rasterizeSelection. Store only
// transitions in coverage, including fractional pixels along the lasso.
export function insideLoop(index:LineIndex,points:readonly Point[],s:FillSettings){
 const eight=splitEight(points);
 if(!eight)return singleLoop(index,points,s);
 const a=singleLoop(index,eight.loops[0],s),b=singleLoop(index,eight.loops[1],s);
 // Rasterize both freeform lobes together for a single antialiased crossing.
 if(a.shape&&b.shape)return singleLoop(index,points,s);
 const partial=new Uint32Array(a.partial.length+b.partial.length);
 partial.set(a.partial);partial.set(b.partial,a.partial.length);
 return {selected:new Set([...a.selected,...b.selected]),partial,shape:a.shape||b.shape};
}
function singleLoop(index:LineIndex,points:readonly Point[],s:FillSettings){
 if(points.length<3)throw Error('塗る範囲を一筆で囲んでください。');
 const {width,height}=index,rows=new Map<number,number[]>();
 let top=height,bottom=0,left=width,right=0,area=0;
 for(const p of points){
  top=Math.min(top,Math.floor(p.y));bottom=Math.max(bottom,Math.ceil(p.y));
  left=Math.min(left,Math.floor(p.x));right=Math.max(right,Math.ceil(p.x));
 }
 for(let y=Math.max(0,top);y<Math.min(height,bottom);y++){
  const changes:number[]=[];
  for(const dy of [.25,.75]){
   const sy=y+dy,hits:number[]=[];
   for(let i=0,j=points.length-1;i<points.length;j=i++){
    const a=points[i]!,b=points[j]!;
    if((a.y>sy)!==(b.y>sy))hits.push((b.x-a.x)*(sy-a.y)/(b.y-a.y)+a.x);
   }
   hits.sort((a,b)=>a-b);
   for(let i=0;i+1<hits.length;i+=2)for(const dx of [.25,.75]){
    const start=Math.max(0,Math.ceil(hits[i]!-dx)),end=Math.min(width,Math.ceil(hits[i+1]!-dx));
    if(end>start)changes.push(start*2,end*2+1);
   }
  }
  changes.sort((a,b)=>a-b);
  const row:number[]=[];
  let x=0,n=0;
  for(const change of changes){
   const end=change>>1;
   if(n&&x<end){row.push(x,end,Math.floor(n*255/4));area+=end-x;}
   n+=change&1?-1:1;x=end;
  }
  if(row.length)rows.set(y,row);
 }
 const selected=new Set<Region>(),excluded=new Set(s.excluded);
 let covered=0;
 const out:number[]=[];
 for(const r of index.regions){
  if(r.right<=left||r.bottom<=top||r.left>=right||r.top>=bottom)continue;
  let inside=0;
  const start=out.length;
  for(const part of r.parts){
   const a=part.rects;
   for(let i=0;i<a.length;i+=5){
    const x=a[i]!,end=x+a[i+2]!,y=a[i+1]!,h=a[i+3]!;
    if(end<=left||x>=right)continue;
    let full=true,mark=out.length;
    for(let j=y;j<y+h;j++){
     const row=rows.get(j);
     if(!row){full=false;continue;}
     for(let k=0;k<row.length;k+=3){
      if(row[k]!>=end)break;
      const l=Math.max(x,row[k]!),w=Math.min(end,row[k+1]!)-l;
      if(w<=0)continue;
      inside+=w;
      if(!r.outside){
       out.push(l,j,w,1,row[k+2]!);
       if(w!==end-x||row[k+2]!==255)full=false;
      }
     }
    }
    if(!r.outside&&full&&out.length-mark===5*h){out.length=mark;out.push(x,y,end-x,h,255);}
   }
  }
  covered+=inside;
  if(!r.outside&&inside===r.area&&!excluded.has(r.id))selected.add(r);
  else out.length=start;
 }
 // A loop wholly inside one open or enclosed area paints its own shape.
 // Crossing ink still selects only complete regions.
 if(s.emptyLoopAsShape&&area===covered&&!selected.size&&!excluded.size){
  for(const [y,row] of rows)for(let i=0;i<row.length;i+=3)out.push(row[i]!,y,row[i+1]!-row[i]!,1,row[i+2]!);
  return {selected,partial:Uint32Array.from(out),shape:true};
 }
 return {selected,partial:Uint32Array.from(out),shape:false};
}
