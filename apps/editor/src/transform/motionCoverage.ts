import {layerMaskTile,TILE} from '@illustro/brush-rt';
import type {LayerMask} from '@illustro/core';

// Samplers 0-2, 4-6 belong to the source, mask, clip, brush field and
// cutout. Use four additional units for consecutive normal clipped sheets.
export const followerUnits=[3,7,8,9] as const;

export function motionStencil(mask:LayerMask,width:number,height:number){
  const pixels=new Uint8Array(width*height);
  for(let y=0;y<height;y+=TILE)for(let x=0;x<width;x+=TILE){
    const tile=layerMaskTile(mask,(x/TILE)+','+(y/TILE));
    const w=Math.min(TILE,width-x),h=Math.min(TILE,height-y);
    if(typeof tile==='number'&&tile===0)continue;
    for(let j=0;j<h;j++){
      const at=(y+j)*width+x;
      if(typeof tile==='number')pixels.fill(tile,at,at+w);
      else pixels.set(tile.subarray(j*TILE,j*TILE+w),at);
    }
  }
  return {pixels,width,height,x:0,y:0,w:width,h:height};
}
