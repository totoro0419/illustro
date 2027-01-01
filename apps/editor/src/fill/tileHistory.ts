import type {Delta,Tile} from './paintRuns';
import {constantInk,flatKey,flatPixels,markFlatEdge} from './ink';
// One reversible pair, independent of the durable operation log. Canonical
// blocks are 256px; their GPU children are 128px, including padded edges.
export function fillTiles(before:Uint8Array,after:Uint8ClampedArray,width:number,height:number,budget=32*1024*1024):Delta|undefined{
  if(before.length!==width*height*4||after.length!==before.length||before.byteOffset%4||after.byteOffset%4)return;
  const a=new Uint32Array(before.buffer,before.byteOffset,width*height);
  const b=new Uint32Array(after.buffer,after.byteOffset,width*height);
  const blocks:string[]=[],changed:string[]=[],previous:Tile[]=[],next:Tile[]=[];
  const flat=new Set<number>();
  type Part={key:string;offset:number;w:number;h:number;old:number|undefined;fresh:number|undefined;diff:boolean};
  const plan:Part[]=[];
  let bytes=0;
  // Count distinct buffers BEFORE allocating them. A large rotation can
  // exceed the budget after just half the image. Individual tiles often
  // prove to be different and non-uniform in their first two pixels.
  function count(value:number|undefined,w:number,h:number){
    if(value!==undefined){
      const id=flatKey(value,w,h);
      if(flat.has(id))return;
      flat.add(id);
    }
    bytes+=128*128*4;
  }
  function differs(offset:number,w:number,h:number){
    for(let j=0;j<h;j++,offset+=width){
      for(let i=offset,end=i+w;i<end;i++)if(a[i]!==b[i])return true;
    }
    return false;
  }
  for(let y=0;y<height;y+=256)for(let x=0;x<width;x+=256){
    const endX=Math.min(width,x+256),endY=Math.min(height,y+256);
    if(!differs(y*width+x,endX-x,endY-y))continue;
    for(let v=y;v<endY;v+=128)for(let u=x;u<endX;u+=128){
      const w=Math.min(128,width-u),h=Math.min(128,height-v),offset=v*width+u;
      // A flat child and a mixed child must differ. Only compare the
      // planes again if both rejected their flat test (usually at once).
      const old=constantInk(a,width,u,v,w,h),fresh=constantInk(b,width,u,v,w,h);
      const diff=old!==fresh||old===undefined&&differs(offset,w,h);
      count(old,w,h);if(diff)count(fresh,w,h);
      if(bytes>budget)return;
      const key=u/128+','+v/128;
      plan.push({key,offset,w,h,old,fresh,diff});
      if(diff)changed.push(key);
    }
    blocks.push(x/256+','+y/256);
  }
  if(!blocks.length)return;
  const colors=new Map<number,Uint8Array>();
  function pack({key,offset,w,h}:Part,words:Uint32Array,solid:number|undefined):Tile{
    if(solid!==undefined){
      const id=flatKey(solid,w,h);
      let pixels=colors.get(id);
      if(!pixels){
        pixels=flatPixels(solid,w,h);
        colors.set(id,pixels);
      }
      if(solid&&(w<128||h<128))return markFlatEdge({key,pixels},solid);
      return {key,pixels,solid};
    }
    const dst=new Uint32Array(128*128);
    for(let j=0;j<h;j++){
      const i=offset+j*width;
      dst.set(words.subarray(i,i+w),128*j);
    }
    return {key,pixels:new Uint8Array(dst.buffer)};
  }
  for(const p of plan){
    const prior=pack(p,a,p.old);
    previous.push(prior);
    next.push(p.diff?pack(p,b,p.fresh):prior);
  }
  return {blocks,previous,next,changed};
}
