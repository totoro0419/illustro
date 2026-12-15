import type {Delta,Tile} from './paintRuns';
// One reversible pair, independent of the durable operation log. Canonical
// blocks are 256px; their GPU children are 128px, including padded edges.
export function fillTiles(before:Uint8Array,after:Uint8ClampedArray,width:number,height:number,budget=32*1024*1024):Delta|undefined{
  if(before.length!==width*height*4||after.length!==before.length||before.byteOffset%4||after.byteOffset%4)return;
  const a=new Uint32Array(before.buffer,before.byteOffset,width*height);
  const b=new Uint32Array(after.buffer,after.byteOffset,width*height);
  const blocks:string[]=[],changed:string[]=[],previous:Tile[]=[],next:Tile[]=[];
  const solids=new Map<number,Uint8Array>();
  let retained=0;
  const pack=(key:string,words:Uint32Array):Tile=>{
    const value=words[0]!;
    for(let i=1;i<words.length;i++)if(words[i]!==value){
      retained+=words.byteLength;
      return {key,pixels:new Uint8Array(words.buffer)};
    }
    let pixels=solids.get(value);
    if(!pixels){
      pixels=new Uint8Array(words.buffer);solids.set(value,pixels);retained+=pixels.byteLength;
    }
    return {key,pixels,solid:value};
  };
  for(let y=0;y<height;y+=256)for(let x=0;x<width;x+=256){
    const endX=Math.min(width,x+256),endY=Math.min(height,y+256);
    let hasChanges=false;
    for(let j=y;j<endY&&!hasChanges;j++){
      for(let i=j*width+x,end=j*width+endX;i<end;i++)if(a[i]!==b[i]){hasChanges=true;break;}
    }
    if(!hasChanges)continue;
    blocks.push(x/256+','+y/256);
    for(let v=y;v<endY;v+=128)for(let u=x;u<endX;u+=128){
      const old=new Uint32Array(128*128),fresh=new Uint32Array(128*128);
      const w=Math.min(128,width-u),h=Math.min(128,height-v);
      for(let j=0;j<h;j++){
        const offset=(v+j)*width+u;
        old.set(a.subarray(offset,offset+w),128*j);
        fresh.set(b.subarray(offset,offset+w),128*j);
      }
      const key=u/128+','+v/128;
      // Effects and transforms need the complete sibling set for the
      // document, but the renderer only needs actually changed children.
      const prior=pack(key,old);
      previous.push(prior);
      let i=0;while(i<old.length&&old[i]===fresh[i])i++;
      if(i===old.length)next.push(prior);
      else{changed.push(key);next.push(pack(key,fresh));}
      if(retained>budget)return;
    }
  }
  if(blocks.length)return {blocks,previous,next,changed};
}
