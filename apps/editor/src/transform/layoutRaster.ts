import {CANONICAL_TILE_SIZE,type CoreDocument,type LayerId,type RasterPixelTiles,type RevisionId,type TransformBounds} from '@illustro/core';
import type {BrushSurface} from '../brushSurface';
import {alphaBounds} from './quadrilateral';
import {inverseTransform,type Transform} from './geometry';
import {packedRGBA,renderPartition,renderLocalAffine} from './resample';

const size=128;
type Outline=TransformBounds|null;
const outlines=new WeakMap<object,{width:number;height:number;bounds:Outline}>();

// A covered pixel can expand at most four edges. Once the opposite
// corners are found, even a dense layer needs no reads of interior tiles.
function tileBounds(width:number,height:number){
  let left=width,top=height,right=0,bottom=0;
  function add(x:number,y:number,read:()=>Uint8Array|undefined){
    const w=Math.min(size,width-x),h=Math.min(size,height-y);
    if(w<=0||h<=0||x>=left&&y>=top&&x+w<=right&&y+h<=bottom)return;
    const pixels=read();
    if(!pixels)return;
    // The live GPU inventory can also contain padding outside the canvas.
    for(let j=0;j<h;j++){
      const start=j*size*4+3;
      let l=0,r=w;
      while(l<w&&!pixels[start+l*4])l++;
      if(l===w)continue;
      while(r>l+1&&!pixels[start+(r-1)*4])r--;
      left=Math.min(left,x+l);right=Math.max(right,x+r);
      top=Math.min(top,y+j);bottom=Math.max(bottom,y+j+1);
    }
  }
  return {add,done:()=>left===0&&top===0&&right===width&&bottom===height,
    value:():Outline=>right?{x:left,y:top,width:right-left,height:bottom-top}:null};
}

export function resolvedLayoutBounds(doc:CoreDocument,id:LayerId,head:RevisionId):Outline{
  const root=doc.revision(head).root,{width,height}=root,layer=root.getLayer(id),surface=layer.surface;
  if(layer.baseColor)return {x:0,y:0,width,height};
  const hit=outlines.get(surface);
  if(hit?.width===width&&hit.height===height)return hit.bounds;
  if(surface.hasMutations())throw Error('確定していない描画の範囲は画面から読み取ってください。');
  if(!surface.tiles.size)return null;
  const bounds=tileBounds(width,height),read=doc.baseTileReader(id,head);
  const tile=new Uint8Array(size*size*4);
  const probe=(x:number,y:number)=>bounds.add(x,y,()=>read(x/size,y/size,tile)?tile:undefined);
  probe(0,0);
  probe(Math.floor((width-1)/size)*size,Math.floor((height-1)/size)*size);
  if(!bounds.done())for(const [key,value] of surface.tiles.entries()){
    if(!value.baseBlockId)continue;
    const [u=0,v=0]=key.split(',').map(Number);
    if(u<0||v<0)continue;
    for(let y=0;y<CANONICAL_TILE_SIZE;y+=size)for(let x=0;x<CANONICAL_TILE_SIZE;x+=size)
      probe(u*CANONICAL_TILE_SIZE+x,v*CANONICAL_TILE_SIZE+y);
    if(bounds.done())break;
  }
  const result=bounds.value();
  if(result)Object.freeze(result);
  outlines.set(surface,{width,height,bounds:result});
  return result;
}

// Keep authoritative, not-yet-baked strokes. For materialized layers the
// immutable revision itself is the snapshot. Expand one layer on demand.
export async function captureLayoutRasters(doc:CoreDocument,head:RevisionId,view:BrushSurface,ids:ReadonlySet<LayerId>){
  const root=doc.revision(head).root,{width,height}=root;
  const live=new Set<LayerId>(),small=new Set<LayerId>();
  const bounds=new Map<LayerId,Outline>();
  for(const id of ids){
    const layer=root.getLayer(id);
    if(!layer.baseColor&&layer.surface.hasMutations()){
      if(layer.surface.tiles.size*CANONICAL_TILE_SIZE**2*8<width*height)small.add(id);
      else live.add(id);
    }else bounds.set(id,resolvedLayoutBounds(doc,id,head));
  }
  const sparse=small.size?await view.captureDocumentLayerTiles?.(small):null;
  if(sparse)for(const [id,rgba] of sparse){
    const outline=tileBounds(width,height);
    for(const {key,pixels} of rgba.tiles){
      const [u=0,v=0]=key.split(',').map(Number);
      outline.add(u*size,v*size,()=>pixels);
    }
    bounds.set(id,outline.value());
  }else for(const id of small)live.add(id);
  const frames=live.size?await view.captureDocumentLayers(live):null;
  if(frames)for(const [id,rgba] of frames)bounds.set(id,alphaBounds(rgba,width,height));
  function pixels(id:LayerId){
    const full=frames?.get(id);
    if(full)return full;
    const tiles=sparse?.get(id);
    if(tiles)return expandTiles(tiles);
    if(!live.has(id)&&!small.has(id))return doc.readBaseRasterPixels(id,head);
    throw Error('レイヤーの画素を読み込めません。');
  }
  return {bounds,pixels};
}

// The GPU captures only occupied 128px tiles. Derive the outline without
// touching transparent gaps, then use these exact bytes for native drags,
// full worker output and subsequent edits of the original.
export function capturedPlane({width,height,tiles,tileSize}:RasterPixelTiles){
  const outline=tileBounds(width,height);
  const entries=tiles.map(({key,pixels})=>{
    const [u=0,v=0]=key.split(',').map(Number),x=u*size,y=v*size;
    outline.add(x,y,()=>pixels);
    return {x,y,width:Math.min(size,width-x),height:Math.min(size,height-y)};
  });
  return {
    size:tileSize,bounds:outline.value(),count:entries.length,
    copy:(i:number,to:Uint8Array)=>{to.set(tiles[i]!.pixels);return entries[i]!;}
  };
}

export function expandTiles({width,height,tiles}:RasterPixelTiles){
  const result=new Uint8Array(width*height*4);
  for(const {key,pixels} of tiles){
    const [u=0,v=0]=key.split(',').map(Number),x=u*size,y=v*size;
    const w=Math.min(size,width-x),h=Math.min(size,height-y);
    for(let j=0;j<h;j++)result.set(pixels.subarray(j*size*4,(j*size+w)*4),((y+j)*width+x)*4);
  }
  return result;
}

export type LayoutRegion=TransformBounds&{pixels:Uint8ClampedArray};
export function localLayoutTransform(input:Uint8Array,width:number,height:number,bounds:TransformBounds,t:Transform):LayoutRegion|undefined{
  if(t.mode!=='affine'||t.interpolation!=='bilinear'||!packedRGBA||input.byteOffset%4||
    bounds.width*bounds.height>65536)return;
  const r=t.angle*Math.PI/180,c=Math.cos(r),s=Math.sin(r);
  let l=Infinity,j=Infinity,right=-Infinity,bottom=-Infinity;
  // Expand the source first so bilinear contributions are retained even
  // at high magnification. Keep the inverse in original document space.
  for(const x of [bounds.x-1,bounds.x+bounds.width+1])for(const y of [bounds.y-1,bounds.y+bounds.height+1]){
    const u=(x-t.cx)*t.sx+(y-t.cy)*t.shear,v=(y-t.cy)*t.sy;
    const dx=t.cx+t.dx+u*c-v*s,dy=t.cy+t.dy+u*s+v*c;
    l=Math.min(l,dx);j=Math.min(j,dy);right=Math.max(right,dx);bottom=Math.max(bottom,dy);
  }
  const x=Math.max(0,Math.floor(l)-1),y=Math.max(0,Math.floor(j)-1);
  const w=Math.min(width,Math.ceil(right)+1)-x,h=Math.min(height,Math.ceil(bottom)+1)-y;
  if(w<=0||h<=0)return {x:0,y:0,width:1,height:1,pixels:new Uint8ClampedArray(4)};
  if(w*h>65536)return;
  const inverse=inverseTransform(t,width,height);
  const pixels=input.length===bounds.width*bounds.height*4?
    renderLocalAffine(input,{x:bounds.x,y:bounds.y,w:bounds.width,h:bounds.height},{x,y,w,h},t,inverse):
    renderPartition(input,width,height,t,inverse,{x,y,w,h});
  return {x,y,width:w,height:h,pixels};
}
