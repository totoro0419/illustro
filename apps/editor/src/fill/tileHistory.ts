// One reversible pair, independent of the durable operation log. Canonical
// blocks are 256px; their GPU children are 128px, including padded edges.
export function fillTiles(before:Uint8Array,after:Uint8ClampedArray,width:number,height:number,budget=32*1024*1024){
  if(before.length!==width*height*4||after.length!==before.length||before.byteOffset%4||after.byteOffset%4)return;
  const a=new Uint32Array(before.buffer,before.byteOffset,width*height);
  const b=new Uint32Array(after.buffer,after.byteOffset,width*height);
  const blocks:string[]=[],previous:{key:string;pixels:Uint8Array}[]=[],next:typeof previous=[];
  for(let y=0;y<height;y+=256)for(let x=0;x<width;x+=256){
    const endX=Math.min(width,x+256),endY=Math.min(height,y+256);
    let changed=false;
    for(let j=y;j<endY&&!changed;j++){
      for(let i=j*width+x,end=j*width+endX;i<end;i++)if(a[i]!==b[i]){changed=true;break;}
    }
    if(!changed)continue;
    if((blocks.length+1)*256*256*8>budget)return;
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
      previous.push({key,pixels:new Uint8Array(old.buffer)});
      next.push({key,pixels:new Uint8Array(fresh.buffer)});
    }
  }
  if(blocks.length)return {blocks,previous,next};
}
