import {SIDE} from './lineIndex';
// Only internal boundary captures are registered. Their immutable pixels
// are either empty, ink or a corrected path. Record occupied blocks during
// composition, avoiding another scan of every transparent pixel at send time.
const boundaryBlocks=new WeakMap<Uint8Array,number[]>();
export function occupiedBlocks(source:Uint8Array){return boundaryBlocks.get(source);}
const bounds=new WeakMap<Uint8Array,Uint32Array>();
export function boundaryExtents(source:Uint8Array){return bounds.get(source);}
export function recordBoundary(source:Uint8Array,width:number,height:number,occupied:Set<number>,previous?:Uint8Array,extents?:Uint32Array){
 const ids=Array.from(occupied);
 boundaryBlocks.set(source,ids);
 if(extents)bounds.set(source,extents);
 const prior=previous&&boundaryBlocks.get(previous);
 if(!previous||!prior)return;
 const cols=Math.ceil(width/SIDE),dirty:number[]=[];
 const a=new Uint32Array(source.buffer,source.byteOffset,width*height),b=new Uint32Array(previous.buffer,previous.byteOffset,width*height);
 const before=bounds.get(previous);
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
   const offset=j*width+x;
   for(let i=offset;i<offset+w;i++)if(a[i]!==b[i]){
    dirty.push(id);
    if(dirty.length>48)return;
    break rows;
   }
  }
 }
 return dirty;
}
type Piece={id:number;rgba:Uint8Array<ArrayBuffer>;crop?:{x:number;y:number;w:number;h:number}};
// The first copy only transfers occupied 256px blocks. Subsequent copies
// transfer changed blocks, including areas that became transparent.
export function splitSource(source:Uint8Array,width:number,height:number,dirty?:readonly number[]){
 const cols=Math.ceil(width/SIDE),pieces:Piece[]=[];
 if(source.byteOffset%4||source.length!==width*height*4)return;
 const words=new Uint32Array(source.buffer,source.byteOffset,width*height);
 const occupied:number[]=[],extents=bounds.get(source);
 dirty??=boundaryBlocks.get(source);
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
  const rgba=new Uint8Array(w*h*4);
  for(let j=0;j<h;j++){
   const start=((y+j)*width+x)*4;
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
