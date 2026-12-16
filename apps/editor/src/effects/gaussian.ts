// Preserve the two 8-bit rounding points and clamped edges of blurAxis.
// Keep only rows still needed by the vertical pass.
export function gaussianRows(src:Uint8Array|Uint8ClampedArray,w:number,h:number,r:number){
  const dst=new Uint8ClampedArray(src.length),n=2*r+1,stride=w*4;
  const weights=Float64Array.from({length:n},(_,i)=>Math.exp(-.5*((i-r)/(r/3))**2));
  const total=weights.reduce((a,b)=>a+b,0);
  const ring=new Uint8ClampedArray(Math.min(n,h)*stride),rows=new Int32Array(n);
  const left=new Int32Array(n),right=new Int32Array(n);
  // Reuse an exact horizontal row even across ring wrap. For vertical
  // reuse both complete clamped windows must belong to the same run.
  const pixels=src.byteOffset%4?src:new Uint32Array(src.buffer,src.byteOffset,w*h);
  const pitch=pixels===src?stride:w;
  let next=0,runStart=0,previousWindow=-1;
  for(let y=0;y<h;y++){
    for(;next<=Math.min(h-1,y+r);next++){
      const slot=next%n,base=next*stride,start=slot*stride;
      if(next>0){
        let i=next*pitch,end=i+pitch;
        while(i<end&&pixels[i]===pixels[i-pitch])i++;
        if(i===end){
          const previous=(next-1)%n;
          ring.copyWithin(start,previous*stride,(previous+1)*stride);
          left[slot]=left[previous]!;right[slot]=right[previous]!;
          continue;
        }
        runStart=next;
      }
      let first=0,last=w-1;
      while(first<w&&!src[base+first*4+3])first++;
      while(last>=first&&!src[base+last*4+3])last--;
      ring.fill(0,start,start+stride);
      left[slot]=last<first?w:Math.max(0,first-r);
      right[slot]=last<first?0:Math.min(w,last+r+1);
      if(last<first)continue;
      for(let x=Math.max(0,first-r);x<=Math.min(w-1,last+r);x++){
        let a=0,b=0,g=0,red=0;
        for(let k=0;k<n;k++){
          const i=base+4*Math.max(0,Math.min(w-1,x+k-r)),v=src[i+3]!*weights[k]!;
          red+=src[i]!*v;g+=src[i+1]!*v;b+=src[i+2]!*v;a+=v;
        }
        const p=start+x*4;ring[p+3]=a/total;
        if(ring[p+3]){ring[p]=red/a;ring[p+1]=g/a;ring[p+2]=b/a;}
      }
    }
    const windowRun=runStart<=Math.max(0,y-r)?runStart:-1;
    if(windowRun>=0&&windowRun===previousWindow){
      dst.copyWithin(y*stride,(y-1)*stride,y*stride);
      continue;
    }
    previousWindow=windowRun;
    let lo=w,hi=0;
    for(let k=0;k<n;k++){
      const slot=Math.max(0,Math.min(h-1,y+k-r))%n;
      rows[k]=slot*stride;lo=Math.min(lo,left[slot]!);hi=Math.max(hi,right[slot]!);
    }
    for(let x=lo*4;x<hi*4;x+=4){
      let a=0,b=0,g=0,red=0;
      for(let k=0;k<n;k++){
        const i=rows[k]!+x,v=ring[i+3]!*weights[k]!;
        red+=ring[i]!*v;g+=ring[i+1]!*v;b+=ring[i+2]!*v;a+=v;
      }
      const p=y*stride+x;dst[p+3]=a/total;
      if(dst[p+3]){dst[p]=red/a;dst[p+1]=g/a;dst[p+2]=b/a;}
    }
  }
  return dst;
}
