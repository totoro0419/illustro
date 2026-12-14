// Preserve the two 8-bit rounding points and clamped edges of blurAxis.
// Keep only rows still needed by the vertical pass.
export function gaussianRows(src:Uint8Array|Uint8ClampedArray,w:number,h:number,r:number){
  const dst=new Uint8ClampedArray(src.length),n=2*r+1,stride=w*4;
  const weights=Float64Array.from({length:n},(_,i)=>Math.exp(-.5*((i-r)/(r/3))**2));
  const total=weights.reduce((a,b)=>a+b,0);
  const ring=new Uint8ClampedArray(Math.min(n,h)*stride),rows=new Int32Array(n);
  const occupied=new Uint8Array(Math.min(n,h));
  let next=0;
  for(let y=0;y<h;y++){
    for(;next<=Math.min(h-1,y+r);next++){
      const slot=next%n,base=next*stride,start=slot*stride;
      let first=0,last=w-1;
      while(first<w&&!src[base+first*4+3])first++;
      while(last>=first&&!src[base+last*4+3])last--;
      ring.fill(0,start,start+stride);
      occupied[slot]=+(last>=first);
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
    let any=false;
    for(let k=0;k<n;k++){
      const slot=Math.max(0,Math.min(h-1,y+k-r))%n;
      rows[k]=slot*stride;if(occupied[slot])any=true;
    }
    if(!any)continue;
    for(let x=0;x<stride;x+=4){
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
