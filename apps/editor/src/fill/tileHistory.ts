import type {Delta,Tile} from './paintRuns';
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
  function count(value:number|undefined){
    if(value===undefined||!flat.has(value)){
      if(value!==undefined)flat.add(value);
      bytes+=128*128*4;
    }
  }
  for(let y=0;y<height;y+=256)for(let x=0;x<width;x+=256){
    const endX=Math.min(width,x+256),endY=Math.min(height,y+256);
    let same=true;
    rows:for(let j=y;j<endY;j++){
      for(let i=j*width+x,end=j*width+endX;i<end;i++)if(a[i]!==b[i]){same=false;break rows;}
    }
    if(same)continue;
    const start=plan.length;
    for(let v=y;v<endY;v+=128)for(let u=x;u<endX;u+=128){
      const w=Math.min(128,width-u),h=Math.min(128,height-v),offset=v*width+u;
      const full=w===128&&h===128;
      let old=full?a[offset]:0,fresh=full?b[offset]:0,diff=false;
      scan:for(let j=0;j<h;j++){
        for(let i=offset+j*width,stop=i+w;i<stop;i++){
          const left=a[i],right=b[i];
          if(left!==right)diff=true;
          if(left!==old)old=undefined;
          if(right!==fresh)fresh=undefined;
          if(diff&&old===undefined&&fresh===undefined)break scan;
        }
      }
      const key=u/128+','+v/128;
      plan.push({key,offset,w,h,old,fresh,diff});
      if(diff)changed.push(key);
    }
    blocks.push(x/256+','+y/256);
    for(let i=start;i<plan.length;i++){
      const p=plan[i]!;
      count(p.old);if(p.diff)count(p.fresh);
    }
    if(bytes>budget)return;
  }
  if(!blocks.length)return;
  const colors=new Map<number,Uint8Array>();
  function pack({key,offset,w,h}:Part,words:Uint32Array,solid:number|undefined):Tile{
    if(solid!==undefined){
      let pixels=colors.get(solid);
      if(!pixels){
        pixels=new Uint8Array(new Uint32Array(128*128).fill(solid).buffer);
        colors.set(solid,pixels);
      }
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
