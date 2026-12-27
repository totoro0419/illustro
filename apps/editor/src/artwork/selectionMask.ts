import {MASK_TILE_SIZE,type PixelLayerMask} from '@illustro/core';
import type {MaskData} from '../selection/mask';

export function selectionAsLayerMask(mask:MaskData):PixelLayerMask{
  const tiles:Record<string,string>={},size=MASK_TILE_SIZE;
  for(let y=0;y<mask.height;y+=size)for(let x=0;x<mask.width;x+=size){

    const width=Math.min(size,mask.width-x),height=Math.min(size,mask.height-y);
    // Most tiles are completely outside or inside the selection. Check
    // in place before allocating a tile. Partial edges have white padding.
    const first=mask.alpha[y*mask.width+x]!;
    let uniform=first===255||width===size&&height===size;
    for(let row=0;uniform&&row<height;row++){
      const at=(y+row)*mask.width+x;
      for(let j=at;j<at+width;j++)if(mask.alpha[j]!==first){uniform=false;break;}
    }
    if(uniform){
      if(first!==255)tiles[x/size+','+y/size]=first.toString(16).padStart(2,'0');
      continue;
    }
    const tile=new Uint8Array(size*size).fill(255);
    for(let row=0;row<height;row++){
      const at=(y+row)*mask.width+x;
      tile.set(mask.alpha.subarray(at,at+width),row*size);
    }
    tiles[x/size+','+y/size]=btoa(String.fromCharCode(...tile));
  }
  return Object.freeze({shape:'pixels',x:0,y:0,scaleX:1,scaleY:1,tiles:Object.freeze(tiles),enabled:true,density:1,inverted:false,linked:true});
}
