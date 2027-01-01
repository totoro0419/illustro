import {CANONICAL_TILE_SIZE as T} from '@illustro/core';
import {inverseTransform,type Transform} from './geometry';
import {axisBlocks,opaqueInput} from './resample';

// Unit translation and reflection are separable. Resolve one coordinate per
// row and column, and write final, transferable blocks in document order.
// An integer move has no neighbours to interpolate, even for the area filter.
export function shiftBlocks(pixels:Uint8Array,width:number,height:number,t:Transform){
  const exact=[t.dx,t.dy,t.cx*2,t.cy*2].every(v=>Number.isSafeInteger(v)&&Math.abs(v)<2**30);
  const flip=t.sx<0||t.sy<0;
  if(t.interpolation==='area'&&(!exact||flip))return;
  const inverse=inverseTransform(t,width,height);
  const words=new Uint32Array(pixels.buffer,pixels.byteOffset,pixels.length/4);
  if(!exact&&t.interpolation!=='nearest'){
    const tile={x:0,y:0,w:width,h:height};
    const blocks=axisBlocks(words,width,height,inverse,tile,tile,opaqueInput(pixels,width,height),()=>null);
    return {width,height,blocks};
  }
  const xs=new Int32Array(width);
  let left=width,right=0;
  for(let i=0;i<width;i++){
    const x=inverse(i+.5,.5).x;
    if(x>=0&&x<width){
      left=Math.min(left,i);right=i+1;
      xs[i]=Math.floor(x);
    }
  }
  const columns=Math.ceil(width/T);
  const blocks=new Array<Uint8Array<ArrayBuffer>|null>(columns*Math.ceil(height/T)).fill(null);
  for(let j=0;j<height&&left<right;j+=T){
    const bottom=Math.min(height,j+T);
    const outputs=new Array<Uint32Array|undefined>(columns);
    for(let row=j;row<bottom;row++){
      const y=inverse(.5,row+.5).y;
      if(!(y>=0&&y<height))continue;
      const offset=(row-j)*T;
      for(let x=Math.floor(left/T)*T;x<right;x+=T){
        const col=x/T,from=Math.max(left,x),to=Math.min(right,x+T);
        let out=outputs[col];
        if(!out){
          const bytes=blocks[j/T*columns+col]=new Uint8Array(4*T*T);
          outputs[col]=out=new Uint32Array(bytes.buffer);
        }
        const base=Math.floor(y)*width;
        for(let i=from;i<to;i++){
          const word=words[base+xs[i]!]!;
          if(word>>>24)out[offset+i-x]=word;
        }
      }
    }
  }
  return {width,height,blocks};
}
