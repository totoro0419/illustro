import {emptyTiles} from './snapshotTiles';
import {constantInk,flatKey,flatPixels,markFlatEdge,rememberBlock,underInk,underpaintBlock} from './ink';
import {applyColor,colorChannels,type FillSettings} from './pixels';
import type {Runs} from './lineIndex';

export type TileReader=((u:number,v:number)=>number|Uint32Array)&{previousTiles?:WeakRef<readonly Tile[]>};
export type Tile={key:string;pixels:Uint8Array;solid?:number;clippedSolid?:number};
export type Delta={blocks:string[];previous:Tile[];next:Tile[];changed?:string[];overlay?:{runs:Runs;rgb:number[]}};
const size=128;
function read(target:Uint32Array,width:number,height:number,x:number,y:number){
 const pixels=new Uint32Array(size*size);
 const w=Math.min(size,width-x),h=Math.min(size,height-y);
 for(let j=0;j<h;j++){
  const start=(y+j)*width+x;
  pixels.set(target.subarray(start,start+w),size*j);
 }
 return pixels;
}
// Immutable uniform tiles share one allocation per distinct value, including
// transparent Undo. The canonical writer still receives all four siblings.
export function paintRuns(target:Uint8Array|TileReader,width:number,height:number,runs:Runs,s:FillSettings,locked:boolean,lines?:Uint8Array):Delta|undefined{
 if(!s.opacity||locked&&s.erase)return;
 const base=typeof target==='function'?null:new Uint32Array(target.buffer,target.byteOffset,width*height);
 // The exact displayed tiles of the preceding fill are already owned by
 // history. Reuse their immutable images, retaining no extra history here.
 const prior=typeof target==='function'?target.previousTiles?.deref():undefined;
 const cached=prior?new Map<string,Tile>():undefined;
 if(prior&&cached)for(const t of prior){
  // Never depend on a detached or partially transferred history plane.
  if(t.pixels.byteLength===size*size*4&&t.pixels.buffer.byteLength===t.pixels.byteLength)cached.set(t.key,t);
 }
 const blank=emptyTiles(lines,width,height);
 const baseBlank=typeof target==='function'?undefined:target===lines?blank:emptyTiles(target,width,height);
 const load=typeof target==='function'?target:(u:number,v:number)=>
  baseBlank?.(u*size,v*size)?0:read(base!,width,height,u*size,v*size);
 const rgb=colorChannels(s.color);
 const ink=new Uint32Array(new Uint8Array([...rgb,255]).buffer)[0]!;
 const original=lines===target?base:lines&&lines.byteOffset%4===0?new Uint32Array(lines.buffer,lines.byteOffset,width*height):null;
 const cols=Math.ceil(width/size),jobs=new Map<number,number[]>(),blocks=new Set<number>();
 for(let i=0;i<runs.length;i+=5){
  const x=runs[i]!,y=runs[i+1]!,w=runs[i+2]!,h=runs[i+3]!;
  for(let v=y>>7;v<=(y+h-1)>>7;v++)for(let u=x>>7;u<=(x+w-1)>>7;u++){
   const id=v*cols+u;
   let list=jobs.get(id);if(!list)jobs.set(id,list=[]);
   list.push(i);
  }
 }
 const previous:Tile[]=[],next:Tile[]=[],changed:string[]=[],solids=new Map<number,Uint8Array>();
 const uniform=(key:string,solid:number):Tile=>{
  let pixels=solids.get(solid);
  if(!pixels){pixels=new Uint8Array(new Uint32Array(size*size).fill(solid).buffer);if(solids.size<64)solids.set(solid,pixels);}
  return {key,pixels,solid};
 };
 // Each colour can have three additional right/bottom edge shapes.
 // Keep their transparent padding, even when blending two flat colours.
 const edges=new Map<number,Uint8Array>();
 const filled=(key:string,value:number,w:number,h:number):Tile=>{
  if(!value||w===size&&h===size)return uniform(key,value);
  const id=flatKey(value,w,h);
  let pixels=edges.get(id);
  if(!pixels){
   pixels=flatPixels(value,w,h);if(edges.size<64)edges.set(id,pixels);
  }
  return markFlatEdge({key,pixels},value);
 };
 const tile=(key:string,words:Uint32Array):Tile=>{
  if(words.byteLength!==words.buffer.byteLength)words=words.slice();
  const first=words[0]!;
  for(let j=1;j<words.length;j++)if(words[j]!==first)return {key,pixels:new Uint8Array(words.buffer)};
  let pixels=solids.get(first);
  if(!pixels){pixels=new Uint8Array(words.buffer);if(solids.size<64)solids.set(first,pixels);}
  return {key,pixels,solid:first};
 };
 // A cleared ink plane changes no colour beneath the stroke. Preserve
 // this proof for the opaque renderer and Undo/Redo, even on underpaint.
 let clearInk=!lines||!!blank;
 // At most 32 blocks of 8192 numbers before normal history takes over.
 let remaining=32;
 const sample=new Uint8ClampedArray(4),word=new Uint32Array(sample.buffer);
 const visited=new Set<number>();
 for(const [id,list] of jobs){
  const u=id%cols,v=Math.floor(id/cols),x=u*size,y=v*size,key=u+','+v;
  const first=list[0]!,w=Math.min(size,width-x),h=Math.min(size,height-y);
  const empty=blank?.(x,y),known=cached?.get(key);
  if(lines&&!empty)clearInk=false;
  const covered=list.length===1&&runs[first]!<=x&&runs[first+1]!<=y&&
   runs[first]!+runs[first+2]!>=x+w&&runs[first+1]!+runs[first+3]!>=y+h;
  let loaded:Uint32Array|number|undefined;
  if(covered&&!locked&&s.opacity===1&&runs[first+4]===255){
   // A few tiles of real ink should not turn a full recolour into two
   // separate per-pixel passes. Bound temporary work for detailed images.
   if(blank&&!empty&&original&&lines&&!s.erase&&remaining){
    const result=underpaintBlock(lines,original,width,x,y,w,h,ink,rgb);
    if(result){
     remaining--;
     if(lines===target&&!result.runs.length)continue;
     const data=known??(lines===target&&result.clear?0:load(u,v));
     const before=typeof data==='number'?uniform(key,data):data instanceof Uint32Array?tile(key,data):data;
     const words=new Uint32Array(before.pixels.buffer,before.pixels.byteOffset,size*size);
     let k=0;while(k<words.length&&words[k]===result.out[k])k++;
     if(k===words.length)continue;
     const after=result.flat?filled(key,ink,w,h):tile(key,result.out);
     rememberBlock(lines,after,result.runs);
     previous.push(before);next.push(after);
     visited.add(id);changed.push(key);blocks.add((v&~1)*cols+(u&~1));
     continue;
    }
    remaining=0;
   }
   // The area index knows where to paint, not which layer supplied the
   // boundary. Check the original ink on this layer before replacing it.
   const line=empty?0:original?constantInk(original,width,x,y,w,h):undefined;
   if(!lines||line===0&&!s.erase){
    const value=s.erase?0:ink;
    const solid=baseBlank?.(x,y)?0:base?(base===original?line:constantInk(base,width,x,y,w,h)):undefined;
    const input=known??solid??load(u,v);
    if(input===value)continue;
    const before=typeof input==='number'?filled(key,input,w,h):input instanceof Uint32Array?tile(key,input):input;
    if(before.solid===value||before.clippedSolid===value)continue;
    const after=filled(key,value,w,h);
    if(after.solid===undefined&&before.solid===undefined){
     const a=new Uint32Array(before.pixels.buffer),b=new Uint32Array(after.pixels.buffer);
     let j=0;while(j<a.length&&a[j]===b[j])j++;
     if(j===a.length)continue;
    }
    previous.push(before);
    next.push(after);
    visited.add(id);changed.push(key);blocks.add((v&~1)*cols+(u&~1));
    continue;
   }
  }else if(covered){
   // A translucent paint, alpha-locked recolour or eraser still has
   // identical inputs across a flat child. Use the scalar blend itself
   // once so that channel rounding and hidden RGB match the pixel path.
   const line=!lines||empty?0:original?constantInk(original,width,x,y,w,h):undefined;
   if(line!==undefined){
    let prior=known?.solid??known?.clippedSolid;
    if(prior===undefined){
     if(base)prior=baseBlank?.(x,y)?0:base===original?line:constantInk(base,width,x,y,w,h);
     else{
      loaded=known?new Uint32Array(known.pixels.buffer,known.pixels.byteOffset,size*size):load(u,v);
      prior=typeof loaded==='number'?loaded:constantInk(loaded,size,0,0,w,h);
     }
    }
    if(prior!==undefined){
     const amount=runs[first+4]!*s.opacity/255;
     word[0]=prior;
     if(lines)underInk(sample,0,lines,(y*width+x)*4,rgb,amount);
     else applyColor(sample,0,rgb,amount,s.erase,locked);
     const value=word[0]!;
     if(prior===value)continue;
     previous.push(known??filled(key,prior,w,h));next.push(filled(key,value,w,h));
     visited.add(id);changed.push(key);blocks.add((v&~1)*cols+(u&~1));
     continue;
    }
   }
  }
  const data=loaded??(known?known.solid??new Uint32Array(known.pixels.buffer,known.pixels.byteOffset,size*size):load(u,v));
  const before=typeof data==='number'?new Uint32Array(size*size).fill(data):data;
  const after=before.slice(),bytes=new Uint8ClampedArray(after.buffer);
  for(const i of list){
   const start=Math.max(0,runs[i]!-x),end=Math.min(size,runs[i]!+runs[i+2]!-x),a=runs[i+4]!*s.opacity/255;
   for(let j=Math.max(0,runs[i+1]!-y);j<Math.min(size,runs[i+1]!+runs[i+3]!-y);j++){
    if(lines&&empty&&a===1)after.fill(ink,j*size+start,j*size+end);
    else if(lines){
     const offset=(y+j)*width+x;
     // In a partial tile the same colour can still span an entire row.
     // Only an opaque base cancels the previous display completely.
     if(a===1&&original){
      for(let k=start;k<end;){
       const first=k++,color=original[offset+first]!;
       const p=j*size+first,q=(offset+first)*4,alpha=lines[q+3]!;
       if(!alpha)after[p]=ink;
       else if(alpha===255)after[p]=color;
       else underInk(bytes,p*4,lines,q,rgb,1);
       if(k===end||original[offset+k]!==color)continue;
       while(++k<end&&original[offset+k]===color){}
       after.fill(after[p]!,p+1,j*size+k);
      }
      continue;
     }
     for(let k=start;k<end;k++){
      const q=(offset+k)*4;
      if(a===1&&!lines[q+3])after[j*size+k]=ink;
      else underInk(bytes,(j*size+k)*4,lines,q,rgb,a);
     }
    }else if(a===1&&!s.erase&&!locked)after.fill(ink,j*size+start,j*size+end);
    else for(let p=j*size+start;p<j*size+end;p++)applyColor(bytes,p*4,rgb,a,s.erase,locked);
   }
  }
  let j=0;while(j<before.length&&before[j]===after[j])j++;
  if(j===before.length)continue;
  visited.add(id);changed.push(key);blocks.add((v&~1)*cols+(u&~1));
  previous.push(known??tile(key,before));next.push(tile(key,after));
 }
 if(!blocks.size)return;
 const names:string[]=[];
 for(const id of blocks){
  const u=id%cols,v=Math.floor(id/cols);
  names.push(u/2+','+v/2);
  for(let j=v;j<v+2&&j*size<height;j++)for(let i=u;i<u+2&&i<cols;i++){
   if(visited.has(j*cols+i))continue;
   const key=i+','+j,data=cached?.get(key)??load(i,j);
   const sibling=typeof data==='number'?uniform(key,data):data instanceof Uint32Array?tile(key,data):data;
   previous.push(sibling);next.push(sibling);
  }
 }
 const delta:Delta={blocks:names,previous,next,changed};
 // The compositor checks for upper layers only on changed keys. Never
 // stamp an unchanged tile just because a fill rectangle includes it.
 if(clearInk&&visited.size===jobs.size&&!locked&&!s.erase&&s.opacity===1&&runs.length<=100000){
  for(let i=4;i<runs.length;i+=5)if(runs[i]!==255)return delta;
  delta.overlay={runs,rgb};
 }
 return delta;
}
