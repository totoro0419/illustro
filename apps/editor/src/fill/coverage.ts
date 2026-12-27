import {colorChannels,destinationEligible,roundedEdge,type FillSettings} from './pixels';
import type {LineIndex,Runs,Region} from './lineIndex';
import {growOrShrink,type MaskData} from '../selection/mask';
import {emptyTiles} from './snapshotTiles';

export function rectangles(selected:Set<Region>){
 let length=0;
 for(const r of selected)for(const p of r.parts)length+=p.rects.length;
 const rects=new Uint32Array(length);
 let offset=0;
 for(const r of selected)for(const p of r.parts){rects.set(p.rects,offset);offset+=p.rects.length;}
 return rects;
}
export function expandMask(a:Runs,width:number,height:number):MaskData{
 const alpha=new Uint8Array(width*height);
 for(let i=0;i<a.length;i+=5)for(let y=a[i+1]!,end=y+a[i+3]!;y<end;y++){
  const p=y*width+a[i]!;
  alpha.fill(a[i+4]!,p,p+a[i+2]!);
 }
 return {width,height,alpha};
}
export function appendRow(out:number[],x:number,y:number,a:Uint8Array,start:number,w:number){
 for(let p=start;p<start+w;){
  const v=a[p]!,left=p++;
  while(p<start+w&&a[p]===v)p++;
  if(!v)continue;
  const n=out.length,l=x+left-start;
  // Adjacent equal spans form one rectangle. This keeps a rectangular
  // mask eligible for tile-level painting and preserves traversal order.
  if(n&&out[n-5]===l&&out[n-3]===p-left&&out[n-1]===v&&y===out[n-4]!+out[n-2]!)out[n-2]!++;
  else out.push(l,y,p-left,1,v);
 }
}
export function packMask({width,height,alpha}:MaskData){
 const out:number[]=[];
 for(let y=0;y<height;y++)appendRow(out,0,y,alpha,y*width,width);
 return Uint32Array.from(out);
}
// Split the selected area into exact interiors and boundary cells. An interior
// cell needs no distance transform if its entire halo is covered. All reads
// use original coverage, never a previously grown neighbouring cell.
function edges(index:LineIndex,a:Runs,s:FillSettings,shape:boolean,selected:Set<Region>){
 const {width:W,height:H}=index,edge=s.edge??0,r=Math.min(24,Math.abs(edge));
 const pad=Math.ceil(r)+(s.antialias?1:0),size=64,cols=Math.ceil(W/size);
 const cells=new Map<number,number[]>(),out:number[]=[];
 for(let i=0;i<a.length;i+=5){
  const x=a[i]!,y=a[i+1]!,w=a[i+2]!,h=a[i+3]!;
  for(let j=Math.max(0,y-pad)>>6;j<=Math.min(H-1,y+h-1+pad)>>6;j++)
   for(let k=Math.max(0,x-pad)>>6;k<=Math.min(W-1,x+w-1+pad)>>6;k++){
    const key=j*cols+k;
    let list=cells.get(key);if(!list)cells.set(key,list=[]);
    list.push(i);
   }
 }
 for(const [key,list] of cells){
  const x=key%cols*size,y=Math.floor(key/cols)*size,w=Math.min(size,W-x),h=Math.min(size,H-y);
  const l=Math.max(0,x-pad),t=Math.max(0,y-pad),width=Math.min(W,x+w+pad)-l,height=Math.min(H,y+h+pad)-t;
  let solid=0;
  for(const i of list)if(a[i+4]===255){
   solid+=(Math.min(l+width,a[i]!+a[i+2]!)-Math.max(l,a[i]!))*(Math.min(t+height,a[i+1]!+a[i+3]!)-Math.max(t,a[i+1]!));
  }
  if(solid===width*height){out.push(x,y,w,h,255);continue;}
  let alpha:Uint8Array=new Uint8Array(width*height);
  for(const i of list){
   const start=Math.max(l,a[i]!)-l,end=Math.min(width,a[i]!+a[i+2]!-l);
   for(let j=Math.max(t,a[i+1]!)-t;j<Math.min(height,a[i+1]!+a[i+3]!-t);j++)
    alpha.fill(a[i+4]!,j*width+start,j*width+end);
  }
  if(r)alpha=s.edgeShape==='round'?roundedEdge({width,height,alpha},r,edge>0):
   growOrShrink({width,height,alpha},r,edge>0?'grow':'shrink').alpha;
  if(s.antialias)alpha=roundedEdge({width,height,alpha},1,true);
  for(let j=y;j<y+h;j++){
   const start=(j-t)*width+x-l;
   // Expansion can enter the line itself but not another unselected island.
   if(!shape)for(let k=0;k<w;k++){
    if(!alpha[start+k])continue;
    const other=index.at(x+k,j);
    if(other&&!selected.has(other))alpha[start+k]=0;
   }
   appendRow(out,x,j,alpha,start,w);
  }
 }
 return Uint32Array.from(out);
}
export function coverage(index:LineIndex,choice:{selected:Set<Region>;partial:Runs|undefined;shape?:boolean},s:FillSettings,
 selection:MaskData|null,target:Uint8Array|null){
 const under=s.underpaint&&!choice.shape&&!s.edge;
 // When every island is selected, the ownership wave can only assign
 // walls (including delayed centre lines) to a selected island. Encode
 // that union directly, before applying selection/colour restrictions.
 const all=under&&!choice.partial&&choice.selected.size>0&&choice.selected.size===index.regions.length&&
  index.regions.every(region=>choice.selected.has(region));
 let a:Runs=all?Uint32Array.of(0,0,index.width,index.height,255):choice.partial??rectangles(choice.selected);
 if(under&&!all)a=index.underpaint(choice.selected,a);
 // A solid sheet has no interior edge to smooth. Keeping the one rectangle
 // also allows the paint stage to recognize fully covered child tiles.
 if(!all&&(s.edge||s.antialias))a=edges(index,a,s,!!choice.shape,choice.selected);
 if(!selection&&(!s.condition||s.condition==='all'))return a;
 const rgb=colorChannels(s.matchColor??s.color),out:number[]=[],row=new Uint8Array(index.width);
 const blank=!selection&&target&&(s.condition==='transparent'||s.condition==='color')
  ?emptyTiles(target,index.width,index.height):undefined;
 const filter=(x:number,top:number,w:number,bottom:number,amount:number)=>{
  for(let y=top;y<bottom;y++){
   if(amount===255&&selection&&(!s.condition||s.condition==='all')){
    appendRow(out,x,y,selection.alpha,y*index.width+x,w);
    continue;
   }
   for(let j=0;j<w;j++){
    const p=y*index.width+x+j;
    row[j]=destinationEligible(target,p,s,rgb)?Math.round(amount*(selection?.alpha[p]??255)/255):0;
   }
   appendRow(out,x,y,row,0,w);
  }
 };
 for(let i=0;i<a.length;i+=5){
  const x=a[i]!,y=a[i+1]!,w=a[i+2]!,end=x+w,bottom=y+a[i+3]!,amount=a[i+4]!;
  if(!blank){filter(x,y,w,bottom,amount);continue;}
  // Empty destination tiles satisfy a transparency test everywhere
  // and a colour match nowhere. A selection still needs per-pixel alpha.
  for(let v=y;v<bottom;v+=128-v%128)for(let u=x;u<end;u+=128-u%128){
   const size=Math.min(end-u,128-u%128),stop=Math.min(bottom,v+128-v%128);
   if(!blank(u,v))filter(u,v,size,stop,amount);
   else if(s.condition==='transparent'&&amount)out.push(u,v,size,stop-v,amount);
  }
 }
 return Uint32Array.from(out);
}
