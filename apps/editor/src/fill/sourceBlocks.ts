import {SIDE} from './lineIndex';
// Only internal boundary captures are registered. Their immutable pixels
// are either empty, ink or a corrected path. Record occupied blocks during
// composition, avoiding another scan of every transparent pixel at send time.
const boundaryBlocks=new WeakMap<Uint8Array,number[]>();
export function occupiedBlocks(source:Uint8Array){return boundaryBlocks.get(source);}
export function recordBoundary(source:Uint8Array,width:number,height:number,occupied:Set<number>,previous?:Uint8Array){
 const ids=Array.from(occupied);
 boundaryBlocks.set(source,ids);
 const prior=previous&&boundaryBlocks.get(previous);
 if(!previous||!prior)return;
 const cols=Math.ceil(width/SIDE),dirty:number[]=[];
 const a=new Uint32Array(source.buffer),b=new Uint32Array(previous.buffer);
 // Compare the actual reference after masks, clipping, centre lines and
 // background classification. A change can propagate beyond a brush dab.
 for(const id of new Set([...ids,...prior])){
  const x=id%cols*SIDE,y=Math.floor(id/cols)*SIDE,end=Math.min(height,y+SIDE),w=Math.min(width-x,SIDE);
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
type Piece={id:number;rgba:Uint8Array<ArrayBuffer>};
// The first copy only transfers occupied 256px blocks. Subsequent copies
// transfer changed blocks, including areas that became transparent.
export function splitSource(source:Uint8Array,width:number,height:number,dirty?:readonly number[]){
 const cols=Math.ceil(width/SIDE),pieces:Piece[]=[];
 if(source.byteOffset%4||source.length!==width*height*4)return;
 const words=new Uint32Array(source.buffer,source.byteOffset,width*height);
 const occupied:number[]=[];
 dirty??=boundaryBlocks.get(source);
 if(dirty&&dirty.length>48)return;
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
  if(occupied.length>=48)return;
  occupied.push(id);
 }
 // Decide whether a sparse message fits before allocating transfer buffers.
 // Otherwise a dense 4K layer would copy 48 tiles and discard all of them.
 for(const id of occupied){
  const x=id%cols*SIDE,y=Math.floor(id/cols)*SIDE,w=Math.min(SIDE,width-x),h=Math.min(SIDE,height-y);
  const rgba=new Uint8Array(w*h*4);
  for(let j=0;j<h;j++){
   const start=((y+j)*width+x)*4;
   rgba.set(source.subarray(start,start+w*4),j*w*4);
  }
  pieces.push({id,rgba});
 }
 return pieces;
}
export function joinSource(pieces:Piece[],width:number,height:number,previous?:Uint8Array){
 const source=previous??new Uint8Array(width*height*4),cols=Math.ceil(width/SIDE);
 for(const {id,rgba} of pieces){
  const x=id%cols*SIDE,y=Math.floor(id/cols)*SIDE,w=Math.min(SIDE,width-x),h=Math.min(SIDE,height-y);
  for(let j=0;j<h;j++)source.set(rgba.subarray(j*w*4,(j+1)*w*4),((y+j)*width+x)*4);
 }
 return source;
}
