import {emptyTiles,markRasterSnapshot} from './snapshotTiles';
import type {CoreDocument,FillInk} from '@illustro/core';
import type {Delta,Tile} from './paintRuns';

const side=128;
const words=(a:Uint8Array)=>new Uint32Array(a.buffer,a.byteOffset,a.byteLength/4);
const origin=(key:string)=>key.split(',').map(n=>Number(n)*side) as [number,number];

// A changed pixel (e.g. an eraser or a new stroke) supersedes its old pair.
export function originalInk(image:Uint8Array,width:number,height:number,state?:FillInk|null){
 if(!state||state.width!==width||state.height!==height)return image;
 const ink=image.slice(),out=words(ink);
 for(const [key,runs] of Object.entries(state.tiles)){
  const [x,y]=origin(key);
  for(let i=0;i<runs.length;i+=4){
   const original=runs[i+2]!,shown=runs[i+3]!;
   for(let j=runs[i]!;j<runs[i+1]!;j++){
    const u=x+(j&127),p=(y+(j>>7))*width+u;
    if(u<width&&out[p]===shown)out[p]=original;
   }
  }
 }
 return ink;
}

// Reopening a filled sheet may leave only the saved inverse intervals and
// the immutable Core layer. A full blank-to-colour interval and the same
// verified Core word prove that this child can remain completely untouched.
// For a modified or padded child apply the original per-pixel display guard.
export function restoreSheetInk(state:FillInk,read:(u:number,v:number)=>number|Uint32Array,
 plane:()=>ReturnType<CoreDocument['resolvedPlane']>){
 const {width,height,tiles}=state,cols=Math.ceil(width/side),rows=Math.ceil(height/side);
 const keys=Object.keys(tiles);
 if(keys.length*2<cols*rows)return;
 const full=(r:readonly number[])=>r.length===4&&r[0]===0&&r[1]===side*side&&r[2]===0;
 let uniform=0;
 for(const key of keys){
  // The original reader also accepts legacy keys with leading zeros.
  // Preserve its entry order if multiple spellings could name one child.
  if(!/^(0|[1-9]\d*),(0|[1-9]\d*)$/.test(key))return;
  if(full(tiles[key]!))uniform++;
 }
 if(uniform*2<cols*rows)return;
 // A clipped parent can also be a single visible colour. Core checks the
 // entire in-bounds area, including RGB underneath zero alpha.
 const blocksAcross=Math.ceil(cols/2),flat=new Map<number,number>(),source=plane();
 if(source?.size===side*2)for(let i=0;i<source.count;i++){
  const b=source.uniform(i);
  if(b)flat.set(b.y/source.size*blocksAcross+b.x/source.size,b.solid);
 }
 const clear=(runs:readonly number[],word:number,x:number,y:number)=>{
  const w=Math.min(side,width-x),h=Math.min(side,height-y);
  if(w===side)return runs.length===4&&runs[0]===0&&runs[1]===h*side&&runs[2]===0&&runs[3]===word;
  if(runs.length!==4*h)return false;
  for(let j=0;j<h;j++){
   const i=j*4,start=j*side;
   if(runs[i]!==start||runs[i+1]!==start+w||runs[i+2]!==0||runs[i+3]!==word)return false;
  }
  return true;
 };
 const pixels=new Uint8Array(width*height*4),out=words(pixels),blocks=new Uint8Array(cols*rows);
 const previous:Tile[]=[],colors=new Map<string,Uint8Array>();
 let scratch:Uint32Array|undefined;
 for(let v=0;v<rows;v++)for(let u=0;u<cols;u++){
  const key=u+','+v,data=flat.get((v>>1)*blocksAcross+(u>>1))??read(u,v),runs=tiles[key];
  const x=u*side,y=v*side,w=Math.min(side,width-x),h=Math.min(side,height-y);
  if(typeof data==='number'&&(runs?.length?clear(runs,data,x,y):!data)){
   // Keep the previous display once per swatch for Undo. This also
   // avoids rereading all padded children of the same block for paint.
   const tag=data+':'+(w*256+h);
   let image=colors.get(tag);
   if(!image&&colors.size<8){
    image=flatPixels(data,w,h);
    colors.set(tag,image);
   }
   if(image)previous.push(!data||w===side&&h===side?{key,pixels:image,solid:data}:
    markFlatEdge({key,pixels:image},data));
   continue;
  }
  // Core's mixed reader returns an owned copy. Never pass a retained
  // history tile here: the inverse intervals are applied in place.
  const tile=typeof data==='number'?(scratch??=new Uint32Array(side*side)).fill(data):data;
  if(runs)for(let i=0;i<runs.length;i+=4){
   const shown=runs[i+3]!,original=runs[i+2]!;
   for(let j=runs[i]!;j<runs[i+1]!;j++)if(tile[j]===shown)tile[j]=original;
  }
  let first=0;
  while(first<tile.length&&!tile[first])first++;
  if(first===tile.length)continue;
  blocks[v*cols+u]=1;
  for(let j=0;j<h;j++)out.set(tile.subarray(j*side,j*side+w),(y+j)*width+x);
 }
 markRasterSnapshot(pixels,width,height,blocks);
 return {pixels,previous};
}

// Straight RGBA, including RGB under zero alpha. A single word is enough
// for the entire block only when every in-bounds pixel really is identical.
export function constantInk(words:Uint32Array,width:number,x:number,y:number,w=side,h=side){
 const value=words[y*width+x]!;
 for(let j=0;j<h;j++){
  const p=(y+j)*width+x;
  for(let k=p;k<p+w;k++)if(words[k]!==value)return;
 }
 return value;
}

// A 128px edge tile must keep transparent padding in GPU and document
// storage. Carry the visible colour separately from a full solid tile so
// both the renderer and ink history can reuse the same proof.
export function markFlatEdge(tile:Delta['next'][number],value:number){
 tile.clippedSolid=value;
 return tile;
}
// The RGBA word and both 1–128 dimensions fit in an exact 48-bit key.
// A zero word has the same transparent padding at every size.
export function flatKey(value:number,w:number,h:number){
 return value?value*65536+w*256+h:0;
}
export function flatPixels(value:number,w:number,h:number){
 const plane=new Uint32Array(side*side);
 if(w===side)plane.fill(value,0,h*side);
 else for(let j=0;j<h*side;j+=side)plane.fill(value,j,j+w);
 return new Uint8Array(plane.buffer);
}

// With an opaque base the old display cancels out of underInk. Paint
// consecutive equal samples once, and produce the inverse intervals from
// the same samples, preserving RGB even when the ink alpha is zero.
export function underpaintBlock(lines:Uint8Array,src:Uint32Array,width:number,x:number,y:number,w:number,h:number,
 color:number,rgb:readonly number[]){
 const out=new Uint32Array(side*side),bytes=new Uint8ClampedArray(out.buffer),runs:number[]=[];
 if(w===side)out.fill(color,0,h*side);
 else for(let j=0;j<h*side;j+=side)out.fill(color,j,j+w);
 let flat=true,clear=true;
 for(let v=0;v<h;v++){
  const offset=(y+v)*width+x;
  for(let u=0;u<w;){
   const q=offset+u,j=v*side+u,original=src[q]!;
   const alpha=lines[q*4+3]!;
   let shown=color;
   if(alpha===255)shown=original;
   else if(alpha){
    underInk(bytes,j*4,lines,q*4,rgb,1);
    shown=out[j]!;
   }
   if(original)clear=false;
   while(++u<w&&src[offset+u]===original){}
   const end=v*side+u;
   if(shown!==color){
    flat=false;
    if(end===j+1)out[j]=shown;
    else out.fill(shown,j,end);
   }
   if(original===shown)continue;
   const n=runs.length;
   if(n&&runs[n-3]===j&&runs[n-2]===original&&runs[n-1]===shown)runs[n-3]=end;
   else runs.push(j,end,original,shown);
   // Textured images are better served by the ordinary pixel path.
   if(runs.length>8192)return;
  }
 }
 return {out,flat,clear,runs:Object.freeze(runs)};
}

// This is a one-shot handoff between two stages of one fill. Never
// retain the full image through the patch's longer-lived undo history.
const computed=new WeakMap<Uint8Array,WeakMap<Tile,readonly number[]>>();
export function rememberBlock(lines:Uint8Array,tile:Tile,runs:readonly number[]){
 let partial=computed.get(lines);
 if(!partial)computed.set(lines,partial=new WeakMap());
 partial.set(tile,runs);
}

export function rememberInk(ink:Uint8Array,width:number,height:number,delta:Delta,state?:FillInk|null):FillInk{
 const tiles={...((state?.width===width&&state.height===height)?state.tiles:{})};
 const src=words(ink),empty=emptyTiles(ink,width,height),partial=empty&&computed.get(ink);
 // Each fill normally has one flat colour. Immutable blank-to-colour
 // spans then have at most four shapes, even on a padded canvas edge.
 let common:number|undefined;
 const reusable=new Map<number,readonly number[]>();
 for(const [index,tile] of delta.next.entries()){
  if(tile===delta.previous[index])continue;
  const ready=partial?.get(tile);
  if(ready){
   partial!.delete(tile);
   if(ready.length)tiles[tile.key]=ready;
   else delete tiles[tile.key];
   continue;
  }
  const [x,y]=origin(tile.key),shown=words(tile.pixels),runs:number[]=[];
  // Uniform interiors are one reversible interval, including recolouring
  // an earlier fill. Never infer the original line from the displayed paint.
  const flat=tile.solid??tile.clippedSolid;
  if(flat!==undefined){
   const w=Math.min(side,width-x),h=Math.min(side,height-y);
   const a=empty?.(x,y)?0:constantInk(src,width,x,y,w,h);
   if(a!==undefined){
    if(a===flat){delete tiles[tile.key];continue;}
    const shape=w*256+h,share=a===0&&(common??=flat)===flat;
    const known=share&&reusable.get(shape);
    if(known){tiles[tile.key]=known;continue;}
    if(w===side)runs.push(0,h*side,a,flat);
    else for(let j=0;j<h*side;j+=side)runs.push(j,j+w,a,flat);
    tiles[tile.key]=Object.freeze(runs);
    if(share)reusable.set(shape,tiles[tile.key]!);
    continue;
   }
  }
  for(let v=0;v<side&&y+v<height;v++)for(let u=0;u<side&&x+u<width;u++){
   const j=v*side+u,a=src[(y+v)*width+x+u]!,b=shown[j]!;
   if(a===b)continue;
   const n=runs.length;
   if(n&&runs[n-3]===j&&runs[n-2]===a&&runs[n-1]===b)runs[n-3]=j+1;
   else runs.push(j,j+1,a,b);
  }
  if(runs.length)tiles[tile.key]=Object.freeze(runs);
  else delete tiles[tile.key];
 }
 return Object.freeze({...(state?.image?{image:state.image}:{}),...(state?.excluded?{excluded:true}:{}),width,height,tiles:Object.freeze(tiles)});
}

// Blend the previous display toward (original ink OVER new opaque base).
// This keeps ink alpha constant, including repeated translucent fills.
export function underInk(out:Uint8ClampedArray,p:number,ink:Uint8Array,q:number,rgb:readonly number[],amount:number){
 const line=ink[q+3]!/255,prior=out[p+3]!/255*(1-amount),alpha=amount+prior;
 if(!alpha)return;
 for(let c=0;c<3;c++)out[p+c]=(prior*out[p+c]!+amount*(line*ink[q+c]!+(1-line)*rgb[c]!))/alpha;
 out[p+3]=alpha*255;
}
