import {decodeMaskTile,layerMaskTile,TILE} from '@illustro/brush-rt';
import {MASK_TILE_SIZE,type LayerMask,type PixelLayerMask} from '@illustro/core';
import {cornerMode,inverseTransform,type Transform} from './geometry';
import {quadrilateralMapping} from './quadrilateral';
import type {Inverse} from './resample';

// Texture units 0–2 and 4–6 hold the source, masks, warp field and fixed paint.
// WebGL 2 guarantees at least 16 fragment samplers. Reserve only four for clips.
export const followerUnits=[3,7,8,9] as const;

function pixelTable(mask:PixelLayerMask){
  return Uint8Array.from({length:256},(_,v)=>Math.round(255-(mask.inverted?v:255-v)*mask.density));
}

function rawTile(mask:PixelLayerMask,key:string){
  const v=mask.tiles[key];
  return v===undefined?255:v.length===2?parseInt(v,16):decodeMaskTile(mask.tiles,key)!;
}

// The GPU takes a single-channel upload. The fallback samples the same tiles
// on demand and does not allocate a document-sized second coverage image.
export function maskPixels(mask:LayerMask,width:number,height:number){
  const alpha=new Uint8Array(width*height);
  if(!mask.enabled||!mask.density)return alpha.fill(255);
  // Read native 64px blocks directly. Uniform tiles require no decoder
  // allocation, and mixed tiles never expand into a second 128px image.
  if(mask.shape==='pixels'&&mask.scaleX===1&&mask.scaleY===1&&Number.isSafeInteger(mask.x)&&Number.isSafeInteger(mask.y)){
    const table=pixelTable(mask),size=MASK_TILE_SIZE;
    const startX=Math.floor(-mask.x/size),startY=Math.floor(-mask.y/size);
    for(let ty=startY,y=startY*size+mask.y;y<height;ty++,y+=size){
      for(let tx=startX,x=startX*size+mask.x;x<width;tx++,x+=size){
        const value=rawTile(mask,tx+','+ty),left=Math.max(0,-x),right=Math.min(size,width-x);
        for(let j=Math.max(0,-y);j<Math.min(size,height-y);j++){
          const out=(y+j)*width+x;
          if(typeof value==='number')alpha.fill(table[value]!,out+left,out+right);
          else if(mask.density===1&&!mask.inverted)alpha.set(value.subarray(j*size+left,j*size+right),out+left);
          else for(let i=left;i<right;i++)alpha[out+i]=table[value[j*size+i]!]!;
        }
      }
    }
    return alpha;
  }
  for(let y=0;y<height;y+=TILE)for(let x=0;x<width;x+=TILE){
    const tile=layerMaskTile(mask,x/TILE+','+y/TILE);
    const w=Math.min(width-x,TILE),h=Math.min(height-y,TILE);
    for(let j=0;j<h;j++){
      const i=(y+j)*width+x;
      if(typeof tile==='number')alpha.fill(tile,i,i+w);
      else alpha.set(tile.subarray(j*TILE,j*TILE+w),i);
    }
  }
  return alpha;
}

// When a linked pixel mask was previously scaled or shifted, quantizing
// its position to document pixels *before* the next warp moves the edges.
// Upload its native cells instead when they fit the existing texture budget.
export function motionStencil(mask:LayerMask,width:number,height:number,linked:boolean){
  if(linked&&mask.shape==='pixels'){
    const {x,y,scaleX,scaleY}=mask;
    const left=Math.floor(-x/scaleX),top=Math.floor(-y/scaleY);
    const w=Math.ceil((width-x)/scaleX)-left,h=Math.ceil((height-y)/scaleY)-top;
    if(w>0&&h>0&&w*h<=width*height&&Math.max(w,h)<=Math.max(width,height)){
      return {width:w,height:h,x:x+left*scaleX,y:y+top*scaleY,w:w*scaleX,h:h*scaleY,
        pixels:maskPixels({...mask,x:-left,y:-top,scaleX:1,scaleY:1},w,h)};
    }
  }
  return {width,height,x:0,y:0,w:width,h:height,pixels:maskPixels(mask,width,height)};
}

// Only apply to a disposable live picture. The layer pixels and its mask
// remain separate throughout editing, export and undo.
export function applyMotionMask(rgba:Uint8ClampedArray,mask:LayerMask,width:number,height:number,
  w:number,h:number,pose?:Transform){
  if(!mask.enabled||!mask.density)return;
  // A linked mask can extend outside the colour bounds, especially for
  // inverted masks. Keep the same unlimited inverse as transformLinkedMask.
  const quad=pose&&cornerMode(pose.mode)&&pose.quadrilateral?
    quadrilateralMapping(pose.quadrilateral.bounds,pose.quadrilateral.corners,pose.mode):null;
  const sample:Inverse|undefined=quad?(x,y)=>quad.inverse(x,y,false):pose?inverseTransform(pose,width,height):undefined;
  const sx=width/w,sy=height/h;
  const rows=quad&&'rows' in quad.inverse&&typeof quad.inverse.rows==='function'?
    quad.inverse.rows(0,w,sx,false):sample?.rows?.(0,w,sx);
  const native=mask.shape==='pixels'?mask:undefined;
  const table=native?pixelTable(native):null,size=native?MASK_TILE_SIZE:TILE;
  const missing=table?table[255]!:Math.round(255-(mask.inverted?0:255)*mask.density);
  const tiles=new Map<string,number|Uint8Array>();
  let tx=NaN,ty=NaN,value:number|Uint8Array=0;
  for(let y=0;y<h;y++){
    const cy=(y+.5)*sy;
    rows?.fill(cy);
    for(let x=0,i=y*w*4+3;x<w;x++,i+=4){
      if(!rgba[i])continue;
      let u=(x+.5)*sx,v=cy;
      if(rows){u=rows.xx[x]!;v=rows.yy[x]!;}
      else if(sample){const p=sample(u,v);u=p.x;v=p.y;}
      if(native){
        if(!pose){u=Math.floor(u)+.5;v=Math.floor(v)+.5;}
        u=(u-native.x)/native.scaleX;v=(v-native.y)/native.scaleY;
      }
      if(!Number.isFinite(u)||!Number.isFinite(v)){rgba[i]=rgba[i]!*missing/255;continue;}
      const px=Math.floor(u),py=Math.floor(v),column=Math.floor(px/size),row=Math.floor(py/size);
      if(tx!==column||ty!==row){
        tx=column;ty=row;
        const key=tx+','+ty;
        const known=tiles.get(key);
        if(known!==undefined)value=known;
        else{
          value=native?rawTile(native,key):layerMaskTile(mask,key);
          if(tiles.size>=128)tiles.clear();
          tiles.set(key,value);
        }
      }
      const raw=typeof value==='number'?value:value[(py-ty*size)*size+px-tx*size]!;
      const a=table?table[raw]!:raw;
      if(a!==255)rgba[i]=rgba[i]!*a/255;
    }
  }
}
