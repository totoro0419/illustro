import type {PixelLayerMask} from '@illustro/core';
import {decodeMaskTile} from '@illustro/brush-rt';

// Sample the exact same document pixel centres as layerMaskCoverage.
// A 512px preview need not rasterize every 128px coverage tile of a
// 4000px mask. Visit each source tile once, including fractional transforms.
function spans(count:number,scale:number,origin:number,step:number){
  const offsets=new Uint8Array(count),runs:{tile:number;start:number;end:number}[]=[];
  let last:typeof runs[number]|undefined;
  for(let i=0;i<count;i++){
    const center=Math.floor((i+.5)*step)+.5;
    const index=Math.floor((center-origin)/scale),tile=Math.floor(index/64);
    offsets[i]=index-tile*64;
    if(!last||last.tile!==tile){last={tile,start:i,end:i+1};runs.push(last);}
    else last.end=i+1;
  }
  return {offsets,runs};
}
export function projectPixelMask(mask:PixelLayerMask,width:number,height:number,w:number,h:number){
  const alpha=new Uint8Array(w*h);
  if(!mask.enabled||!mask.density)return alpha.fill(255);
  const table=new Uint8Array(256);
  for(let a=0;a<256;a++)table[a]=Math.round(255-(mask.inverted?a:255-a)*mask.density);
  const xs=spans(w,mask.scaleX,mask.x,width/w),ys=spans(h,mask.scaleY,mask.y,height/h);
  for(const v of ys.runs)for(const u of xs.runs){
    const key=u.tile+','+v.tile,value=mask.tiles[key];
    if(value===undefined||value.length===2){
      const a=table[value===undefined?255:parseInt(value,16)]!;
      for(let y=v.start;y<v.end;y++)alpha.fill(a,y*w+u.start,y*w+u.end);
      continue;
    }
    const src=decodeMaskTile(mask.tiles,key)!;
    for(let y=v.start;y<v.end;y++){
      const from=ys.offsets[y]!*64,to=y*w;
      for(let x=u.start;x<u.end;x++)alpha[to+x]=table[src[from+xs.offsets[x]!]??255]!;
    }
  }
  return alpha;
}
