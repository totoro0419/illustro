import type {CoreDocument} from '@illustro/core';
import {TILE} from '@illustro/brush-rt';

type Plane=NonNullable<ReturnType<CoreDocument['resolvedPlane']>>;

// Match drawing.worker.layerThumbnail's 96 px sheet, six-pixel margin,
// and 128 px source grid. A frozen RGBA plane already knows its exact
// alpha bounds. No second pass over the layer or GPU fences are needed.
export async function resolvedThumbnail(plane:Plane,width:number,height:number,valid:()=>boolean){
 const box=plane.bounds;
 if(!box)return {data:null,bounds:null};
 const {x:left,y:top,width:w,height:h}=box;
 const side=96,scale=(side-12)/Math.max(w,h),x=(side-w*scale)/2,y=(side-h*scale)/2;
 const canvas=new OffscreenCanvas(side,side),tile=new OffscreenCanvas(TILE,TILE);
 const ctx=canvas.getContext('2d',{willReadFrequently:true}),scratch=tile.getContext('2d',{willReadFrequently:true});
 if(!ctx||!scratch)return;
 const image=new ImageData(plane.size,plane.size),bytes=new Uint8Array(image.data.buffer);
 const swatches=new Map<number,OffscreenCanvas>();
 // Use the original draw grid, filtering and RGBA conversion. The same
 // 128px source can stand in for every child of a solid interior block.
 // Padded edge tiles keep their actual samples at the filter boundary.
 function flatTile(solid:number){
  let cached=swatches.get(solid);
  if(!cached&&swatches.size<4){
   const sheet=new OffscreenCanvas(TILE,TILE);
   const target=sheet.getContext('2d',{willReadFrequently:true});
   if(target){
    const stamp=new ImageData(TILE,TILE);
    new Uint32Array(stamp.data.buffer).fill(solid);
    target.putImageData(stamp,0,0);
    swatches.set(solid,sheet);cached=sheet;
   }
  }
  return cached;
 }
 let start=performance.now();
 for(let i=0;i<plane.count;i++){
  if(!valid())return null;
  const shape=plane.uniform(i);
  const stamp=shape?.width===plane.size&&shape.height===plane.size?flatTile(shape.solid):undefined;
  const p=stamp?shape:plane.copy(i,bytes,true);
  if(!p)continue;
  for(let j=0;j<p.height;j+=TILE)for(let k=0;k<p.width;k+=TILE){
   const u=p.x+k,v=p.y+j,tw=Math.min(TILE,width-u),th=Math.min(TILE,height-v);
   if(u>=left+w||u+tw<=left||v>=top+h||v+th<=top)continue;
   if(!stamp)scratch.putImageData(image,-k,-j,k,j,TILE,TILE);
   ctx.drawImage(stamp??tile,0,0,tw,th,x+(u-left)*scale,y+(v-top)*scale,tw*scale,th*scale);
  }
  if(i+1<plane.count&&performance.now()-start>=2){
   // Background work must yield to both input and renderer messages.
   await new Promise<void>(done=>setTimeout(done,0));start=performance.now();
  }
 }
 if(!valid())return null;
 return {data:ctx.getImageData(0,0,side,side).data,bounds:[left/width,top/height,(left+w)/width,(top+h)/height] as const};
}
