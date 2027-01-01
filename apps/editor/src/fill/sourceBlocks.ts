import {SIDE} from './lineIndex';
import {emptyTiles,markRasterSnapshot} from './snapshotTiles';

// A binary capture for one sparse layer may live entirely inside a few
// children. Expose it separately from RGBA arrays so an absolute pixel
// address can never silently read a cropped image.
export type Boundary=Uint8Array|BoundaryWindow;
export class BoundaryWindow{
 readonly data:Uint8Array;
 private expanded?:Uint8Array;
 constructor(readonly x:number,readonly y:number,readonly w:number,readonly h:number,
  readonly width:number,readonly height:number){
  this.data=new Uint8Array(w*h*4);
 }
 get pixels(){
  if(this.expanded)return this.expanded;
  const {x,y,w,h,width,height,data}=this,pixels=new Uint8Array(width*height*4);
  for(let j=0;j<h;j++)pixels.set(data.subarray(j*w*4,(j+1)*w*4),((y+j)*width+x)*4);
  const ids=occupiedBlocks(data);
  if(ids)recordBoundary(pixels,width,height,new Set(ids),undefined,boundaryExtents(data));
  return this.expanded=pixels;
 }
}
export const boundaryPixels=(source:Boundary)=>source instanceof BoundaryWindow?source.pixels:source;
export const boundaryData=(source:Boundary)=>source instanceof BoundaryWindow?source.data:source;
// Only internal boundary captures are registered. Their immutable pixels
// are either empty, ink or a corrected path. Record occupied blocks during
// composition, avoiding another scan of every transparent pixel at send time.
const boundaryBlocks=new WeakMap<Uint8Array,number[]>();
export function occupiedBlocks(source:Uint8Array){return boundaryBlocks.get(source);}
const bounds=new WeakMap<Uint8Array,{width:number;height:number;extents:Uint32Array}>();
export function boundaryExtents(source:Uint8Array,width?:number,height?:number){
 const known=bounds.get(source);
 if(width!==undefined&&(known?.width!==width||known.height!==height))return;
 return known?.extents;
}
export function recordBoundary(image:Boundary,width:number,height:number,occupied:Set<number>,last?:Boundary,extents?:Uint32Array){
 const source=boundaryData(image),previous=last&&boundaryData(last);
 const ids=Array.from(occupied);
 boundaryBlocks.set(source,ids);
 if(extents)bounds.set(source,{width,height,extents});
 const prior=previous&&boundaryBlocks.get(previous);
 if(!previous||!prior)return;
 const cols=Math.ceil(width/SIDE),dirty:number[]=[];
 const a=new Uint32Array(source.buffer,source.byteOffset,source.length/4),b=new Uint32Array(previous.buffer,previous.byteOffset,previous.length/4);
 const before=boundaryExtents(previous,width,height);
 const now=image instanceof BoundaryWindow?image:null,old=last instanceof BoundaryWindow?last:null;
 if((now||old)&&(!extents||!before))return;
 // Compare the actual reference after masks, clipping, centre lines and
 // background classification. A change can propagate beyond a brush dab.
 for(const id of new Set([...ids,...prior])){
  let x=id%cols*SIDE,y=Math.floor(id/cols)*SIDE,end=Math.min(height,y+SIDE),w=Math.min(width-x,SIDE);
  if(extents&&before){
   const k=id*4;
   // A changed bound proves at least one ink pixel appeared or vanished.
   if(extents[k]!==before[k]||extents[k+1]!==before[k+1]||
      extents[k+2]!==before[k+2]||extents[k+3]!==before[k+3]){
    dirty.push(id);if(dirty.length>48)return;continue;
   }
   x=extents[k]!;y=extents[k+1]!;w=extents[k+2]!-x;end=extents[k+3]!;
  }
  rows:for(let j=y;j<end;j++){
   // A stroke can move or enlarge the capture window. Compare the two
   // rows in document coordinates even when the strides are different.
   const start=now?(j-now.y)*now.w+x-now.x:j*width+x;
   const priorStart=old?(j-old.y)*old.w+x-old.x:j*width+x;
   for(let i=0;i<w;i++)if(a[start+i]!==b[priorStart+i]){
    dirty.push(id);
    if(dirty.length>48)return;
    break rows;
   }
  }
 }
 return dirty;
}
type Piece={id:number;rgba:Uint8Array<ArrayBuffer>;crop?:{x:number;y:number;w:number;h:number}};
// Target-dependent fills (e.g. erase preview or colour matching) need all
// four original channels. The boundary's ink bounds cannot prove that a
// target pixel is empty. Only use the immutable target's own inventory.
export function splitTarget(target:Uint8Array,width:number,height:number){
 if(target.length<=2_000_000||SIDE!==256||boundaryExtents(target))return;
 const blank=emptyTiles(target,width,height);
 if(!blank)return;
 const ids=new Set<number>(),cols=Math.ceil(width/SIDE);
 for(let y=0;y<height;y+=128)for(let x=0;x<width;x+=128){
  if(blank(x,y))continue;
  ids.add(Math.floor(y/SIDE)*cols+Math.floor(x/SIDE));
  // Cap extra copy work at 4 MiB or a quarter of the image.
  if(ids.size>16||ids.size*SIDE*SIDE*4>width*height)return;
 }
 return splitSource(target,width,height,[...ids]);
}
export function joinTarget(pieces:Piece[],width:number,height:number){
 const target=joinSource(pieces,width,height);
 const cols=Math.ceil(width/128),rows=Math.ceil(height/128),parents=Math.ceil(width/SIDE);
 const occupied=new Uint8Array(cols*rows);
 for(const {id} of pieces){
  const x=id%parents*2,y=Math.floor(id/parents)*2;
  for(let j=y;j<y+2&&j<rows;j++)for(let i=x;i<x+2&&i<cols;i++)occupied[j*cols+i]=1;
 }
 markRasterSnapshot(target,width,height,occupied);
 return target;
}
// The first copy only transfers occupied 256px blocks. Subsequent copies
// transfer changed blocks, including areas that became transparent.
export function splitSource(image:Boundary,width:number,height:number,dirty?:readonly number[]){
 const cols=Math.ceil(width/SIDE),pieces:Piece[]=[];
 const span=image instanceof BoundaryWindow?image:null;
 const source=boundaryData(image);
 if(source.byteOffset%4||(span?span.width!==width||span.height!==height:source.length!==width*height*4))return;
 const words=new Uint32Array(source.buffer,source.byteOffset,source.length/4);
 const occupied:number[]=[],extents=boundaryExtents(source,width,height);
 dirty??=boundaryBlocks.get(source);
 if(span&&(!dirty||!extents))return;
 if(dirty&&dirty.length>(extents?512:48))return;
 let area=0;
 const ids=dirty??Array.from({length:cols*Math.ceil(height/SIDE)},(_,i)=>i);
 for(const id of ids){
  const x=id%cols*SIDE,y=Math.floor(id/cols)*SIDE,w=Math.min(SIDE,width-x),h=Math.min(SIDE,height-y);
  if(!dirty){
   let hit=false;
   for(let j=0;j<h&&!hit;j++){
    const start=(y+j)*width+x;
    for(let i=start;i<start+w;i++)if(words[i]){hit=true;break;}
   }
   if(!hit)continue;
  }
  const k=id*4;
  area+=extents?(extents[k+2]!-extents[k]!)*(extents[k+3]!-extents[k+1]!):w*h;
  if(area>48*SIDE*SIDE||!extents&&occupied.length>=48)return;
  occupied.push(id);
 }
 // Decide whether a sparse message fits before allocating transfer buffers.
 // Otherwise a dense 4K layer would copy 48 tiles and discard all of them.
 for(const id of occupied){
  let x=id%cols*SIDE,y=Math.floor(id/cols)*SIDE,w=Math.min(SIDE,width-x),h=Math.min(SIDE,height-y);
  if(extents){
   const k=id*4;
   x=extents[k]!;y=extents[k+1]!;w=extents[k+2]!-x;h=extents[k+3]!-y;
  }
  if(span&&w&&h&&(x<span.x||y<span.y||x+w>span.x+span.w||y+h>span.y+span.h))return;
  const rgba=new Uint8Array(w*h*4);
  for(let j=0;j<h;j++){
   const start=(span?(y+j-span.y)*span.w+x-span.x:(y+j)*width+x)*4;
   rgba.set(source.subarray(start,start+w*4),j*w*4);
  }
  pieces.push(extents?{id,rgba,crop:{x,y,w,h}}:{id,rgba});
 }
 return pieces;
}
export function joinSource(pieces:Piece[],width:number,height:number,previous?:Uint8Array){
 const source=previous??new Uint8Array(width*height*4),cols=Math.ceil(width/SIDE);
 for(const {id,rgba,crop} of pieces){
  let x=id%cols*SIDE,y=Math.floor(id/cols)*SIDE,w=Math.min(SIDE,width-x),h=Math.min(SIDE,height-y);
  if(crop){
   // A replacement region can shrink or disappear. Clear the old block
   // before placing the new crop, including on clipped canvas edges.
   if(previous)for(let j=0;j<h;j++){
    const p=((y+j)*width+x)*4;
    source.fill(0,p,p+w*4);
   }
   ({x,y,w,h}=crop);
  }
  for(let j=0;j<h;j++)source.set(rgba.subarray(j*w*4,(j+1)*w*4),((y+j)*width+x)*4);
 }
 return source;
}
