import {sparseInput} from './footprint';
import {constantInk,underInk} from './ink';
import {applyColor,colorChannels,type FillSettings} from './pixels';
import type {Runs} from './lineIndex';

export type TileReader=(u:number,v:number)=>number|Uint32Array;
export type Tile={key:string;pixels:Uint8Array;solid?:number};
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
 const empty=typeof target==='function'?undefined:sparseInput(target,width,height);
 const inkKeys=sparseInput(lines,width,height);
 const load=typeof target==='function'?target:(u:number,v:number)=>
  empty&&!empty.has(v*cols+u)?0:read(base!,width,height,u*size,v*size);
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
 // Clipped swatches retain the exact zero padding of their 128px
 // backing. Reuse the THREE possible shapes as well as full interiors.
 const clipped=new Map<string,Uint8Array>();
 const swatch=(key:string,value:number,w:number,h:number):Tile=>{
  if(!value||w===size&&h===size)return uniform(key,value);
  const tag=w+','+h;
  let pixels=clipped.get(tag);
  if(!pixels){
   const words=new Uint32Array(size*size);
   for(let j=0;j<h;j++)words.fill(value,j*size,j*size+w);
   pixels=new Uint8Array(words.buffer);clipped.set(tag,pixels);
  }
  return {key,pixels};
 };
 const tile=(key:string,words:Uint32Array):Tile=>{
  const first=words[0]!;
  for(let j=1;j<words.length;j++)if(words[j]!==first)return {key,pixels:new Uint8Array(words.buffer)};
  let pixels=solids.get(first);
  if(!pixels){pixels=new Uint8Array(words.buffer);if(solids.size<64)solids.set(first,pixels);}
  return {key,pixels,solid:first};
 };
 const visited=new Set<number>();
 for(const [id,list] of jobs){
  const u=id%cols,v=Math.floor(id/cols),x=u*size,y=v*size,key=u+','+v;
  const first=list[0]!;
  const full=list.length===1&&!locked&&s.opacity===1&&runs[first+4]===255&&runs[first]!<=x&&runs[first+1]!<=y&&
   runs[first]!+runs[first+2]!>=Math.min(width,x+size)&&runs[first+1]!+runs[first+3]!>=Math.min(height,y+size);
  if(full){
   // The area index knows where to paint, not which layer supplied the
   // boundary. Check the original ink on this layer before replacing it.
   const interior=x+size<=width&&y+size<=height;
   const line=inkKeys&&!inkKeys.has(id)?0:original&&interior?constantInk(original,width,x,y):undefined;
   if(!lines||line===0&&!s.erase){
    const value=s.erase?0:ink;
    const solid=empty&&!empty.has(id)?0:base&&interior?(base===original?line:constantInk(base,width,x,y)):undefined;
    const input=solid??load(u,v);
    if(input===value)continue;
    const before=typeof input==='number'?uniform(key,input):tile(key,input);
    if(before.solid===value)continue;
    const update=swatch(key,value,Math.min(size,width-x),Math.min(size,height-y));
    if(update.solid===undefined&&before.solid===undefined){
     const a=new Uint32Array(before.pixels.buffer,before.pixels.byteOffset,size*size),b=new Uint32Array(update.pixels.buffer);
     let i=0;while(i<a.length&&a[i]===b[i])i++;
     if(i===a.length)continue;
    }
    previous.push(before);next.push(update);
    visited.add(id);changed.push(key);blocks.add((v&~1)*cols+(u&~1));
    continue;
   }
  }
  const data=load(u,v),before=typeof data==='number'?new Uint32Array(size*size).fill(data):data;
  const after=before.slice(),bytes=new Uint8ClampedArray(after.buffer);
  for(const i of list){
   const start=Math.max(0,runs[i]!-x),end=Math.min(size,runs[i]!+runs[i+2]!-x),a=runs[i+4]!*s.opacity/255;
   for(let j=Math.max(0,runs[i+1]!-y);j<Math.min(size,runs[i+1]!+runs[i+3]!-y);j++){
    if(lines){
     const offset=(y+j)*width+x;
     // At full strength the previous destination has coefficient zero.
     // Evaluate one straight-RGBA blend per run of equal source pixels.
     if(a===1&&original){
      for(let k=start;k<end;){
       const first=k++,color=original[offset+first]!;
       while(k<end&&original[offset+k]===color)k++;
       const p=j*size+first,q=(offset+first)*4;
       if(!lines[q+3])after[p]=ink;
       else underInk(bytes,p*4,lines,q,rgb,1);
       if(k>first+1)after.fill(after[p]!,p+1,j*size+k);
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
  previous.push(tile(key,before));next.push(tile(key,after));
 }
 if(!blocks.size)return;
 const names:string[]=[];
 for(const id of blocks){
  const u=id%cols,v=Math.floor(id/cols);
  names.push(u/2+','+v/2);
  for(let j=v;j<v+2&&j*size<height;j++)for(let i=u;i<u+2&&i<cols;i++){
   if(visited.has(j*cols+i))continue;
   const data=load(i,j),key=i+','+j;
   const sibling=typeof data==='number'?uniform(key,data):tile(key,data);
   previous.push(sibling);next.push(sibling);
  }
 }
 const delta:Delta={blocks:names,previous,next,changed};
 if(!lines&&!locked&&!s.erase&&s.opacity===1&&runs.length<=100000){
  for(let i=4;i<runs.length;i+=5)if(runs[i]!==255)return delta;
  delta.overlay={runs,rgb};
 }
 return delta;
}
