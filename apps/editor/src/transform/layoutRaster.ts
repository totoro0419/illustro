import {CANONICAL_TILE_SIZE,type CoreDocument,type LayerId,type RasterBlockTransfer,type RasterPixelTiles,type RevisionId,type TransformBounds} from '@illustro/core';
import {finishRaster,yieldRasterTask} from '../rasterSteps';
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
  function needs(x:number,y:number){
    return x<width&&y<height&&(x<left||y<top||Math.min(x+size,width)>right||Math.min(y+size,height)>bottom);
  }
  function add(x:number,y:number,read:()=>Uint8Array|undefined){
    if(!needs(x,y))return;
    const w=Math.min(size,width-x),h=Math.min(size,height-y);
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
  return {add,needs,done:()=>left===0&&top===0&&right===width&&bottom===height,
    value:():Outline=>right?{x:left,y:top,width:right-left,height:bottom-top}:null};
}

export function resolvedLayoutBounds(doc:CoreDocument,id:LayerId,head:RevisionId):Outline{
  const root=doc.revision(head).root,{width,height}=root,layer=root.getLayer(id),surface=layer.surface;
  if(layer.baseColor)return {x:0,y:0,width,height};
  const hit=outlines.get(surface);
  if(hit?.width===width&&hit.height===height)return hit.bounds;
  if(surface.hasMutations())throw Error('確定していない描画の範囲は画面から読み取ってください。');
  if(!surface.tiles.size)return null;
  // Core can inspect coverage in place. Keep the tile reader for older
  // blocks without a complete canonical descriptor.
  const plane=doc.resolvedPlane(id,head);
  const result=plane?plane.bounds:baseBounds(doc,id,head).value();
  if(result)Object.freeze(result);
  outlines.set(surface,{width,height,bounds:result});
  return result;
}

// An eraser can shrink an existing edge. Never count the old base
// underneath any tile whose final pixels still belong to the renderer.
function baseBounds(doc:CoreDocument,id:LayerId,head:RevisionId,missing?:ReadonlySet<string>){
  const root=doc.revision(head).root,{width,height}=root,surface=root.getLayer(id).surface;
  const bounds=tileBounds(width,height),read=doc.baseTileReader(id,head);
  const tile=new Uint8Array(size*size*4);
  const probe=(x:number,y:number)=>bounds.add(x,y,()=>
    !missing?.has(x/size+','+y/size)&&read(x/size,y/size,tile)?tile:undefined);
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
  return bounds;
}

type PendingLayer={
  plan:NonNullable<ReturnType<CoreDocument['rasterRegion']>>;
  outline:ReturnType<typeof tileBounds>;
  tiles:{key:string;pixels:Uint8Array}[];
};

// Layers used only for snap lines or a fixed reference need no image.
// For live layers, batch just the changed children across surfaces. Keep
// frozen Core blocks in place until the corresponding layer is rendered.
export async function captureLayoutRasters(doc:CoreDocument,head:RevisionId,view:BrushSurface,
  ids:ReadonlySet<LayerId>,needed:ReadonlySet<LayerId>|null=ids){
  const root=doc.revision(head).root,{width,height}=root;
  const live=new Set<LayerId>(),small=new Set<LayerId>();
  const bounds=new Map<LayerId,Outline>(),pending=new Map<LayerId,PendingLayer>();
  const requests:{id:LayerId;surfaceId:string;key:string;x:number;y:number}[]=[];
  function fallback(id:LayerId){
    if(root.getLayer(id).surface.tiles.size*CANONICAL_TILE_SIZE**2*8<width*height)small.add(id);
    else live.add(id);
  }
  let started=performance.now();
  for(const id of ids){
    if(performance.now()-started>=4){
      await yieldRasterTask();
      if(doc.head!==head)throw Error('画像の取得中に作品が変更されました。');
      started=performance.now();
    }
    const layer=root.getLayer(id);
    if(layer.baseColor||!layer.surface.hasMutations()){
      bounds.set(id,resolvedLayoutBounds(doc,id,head));continue;
    }
    const plan=typeof view.readFillTiles==='function'&&doc.rasterRegion(id,{x:0,y:0,width,height},head);
    const full=needed?.has(id);
    if(!plan||full&&plan.missing.length>64){fallback(id);continue;}
    const outline=baseBounds(doc,id,head,new Set(plan.missing));
    const offset=requests.length;
    for(const key of plan.missing){
      const [u=0,v=0]=key.split(',').map(Number),x=u*size,y=v*size;
      if(full||outline.needs(x,y))requests.push({id,surfaceId:plan.surfaceId,key,x,y});
    }
    if(requests.length-offset>64){
      // Dense strokes use the renderer's existing larger native atlas.
      requests.length=offset;fallback(id);continue;
    }
    pending.set(id,{plan,outline,tiles:[]});
  }
  for(let i=0;i<requests.length;i+=16){
    const batch=requests.slice(i,i+16);
    const values=await view.readFillTiles(batch.map(({surfaceId,key})=>({surfaceId,key})),head);
    if(doc.head!==head)throw Error('画像の取得中に作品が変更されました。');
    if(!values){
      for(let k=i;k<requests.length;k++){
        const {id}=requests[k]!;
        if(pending.delete(id))fallback(id);
      }
      break;
    }
    for(let j=0;j<batch.length;j++){
      const {id,key,x,y}=batch[j]!,{pixels}=values[j]!,entry=pending.get(id)!;
      entry.outline.add(x,y,()=>pixels);
      if(needed?.has(id))entry.tiles.push({key,pixels});
    }
  }
  for(const [id,entry] of pending)bounds.set(id,entry.outline.value());
  const sparse=small.size?await view.captureDocumentLayerTiles?.(small):null;
  if(sparse)for(const [id,rgba] of sparse)bounds.set(id,capturedPlane(rgba).bounds);
  else for(const id of small)live.add(id);
  // Even on a backend without tile reads, release large reference images
  // individually instead of keeping every layer for the whole operation.
  const fullIds=new Set<LayerId>();
  for(const id of live){
    if(needed?.has(id)){fullIds.add(id);continue;}
    const rgba=(await view.captureDocumentLayers(new Set([id]))).get(id);
    if(!rgba)throw Error('レイヤーの画素を読み込めません。');
    bounds.set(id,alphaBounds(rgba,width,height));
  }
  const frames=fullIds.size?await view.captureDocumentLayers(fullIds):null;
  if(frames)for(const [id,rgba] of frames)bounds.set(id,alphaBounds(rgba,width,height));
  if(doc.head!==head)throw Error('画像の取得中に作品が変更されました。');
  async function pixels(id:LayerId,check?:()=>void){
    if(!needed?.has(id))throw Error('レイヤーの画素を読み込めません。');
    const entry=pending.get(id);
    if(entry){
      const bytes=await finishRaster(entry.plan.readUnchanged(),check);
      return placeTiles(width,height,entry.tiles,bytes);
    }
    const full=frames?.get(id);
    if(full)return full;
    const tiles=sparse?.get(id);
    if(tiles)return expandTiles(tiles);
    if(!live.has(id)&&!small.has(id))return finishRaster(doc.baseRasterSteps(id,head),check);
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
  return placeTiles(width,height,tiles,new Uint8Array(width*height*4));
}

function placeTiles(width:number,height:number,tiles:RasterPixelTiles['tiles'],result:Uint8Array){
  for(const {key,pixels} of tiles){
    const [u=0,v=0]=key.split(',').map(Number),x=u*size,y=v*size;
    const w=Math.min(size,width-x),h=Math.min(size,height-y);
    for(let j=0;j<h;j++)result.set(pixels.subarray(j*size*4,(j*size+w)*4),((y+j)*width+x)*4);
  }
  return result;
}

export type LayoutRegion=TransformBounds&{pixels:Uint8ClampedArray};
function layoutArea(width:number,height:number,bounds:TransformBounds,t:Transform){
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
  return {x,y,w,h};
}
const emptyRegion=():LayoutRegion=>({x:0,y:0,width:1,height:1,pixels:new Uint8ClampedArray(4)});

export function localLayoutTransform(input:Uint8Array,width:number,height:number,bounds:TransformBounds,t:Transform):LayoutRegion|undefined{
  if(t.mode!=='affine'||t.interpolation!=='bilinear'||!packedRGBA||input.byteOffset%4||
    bounds.width*bounds.height>65536)return;
  const {x,y,w,h}=layoutArea(width,height,bounds,t);
  if(w<=0||h<=0)return emptyRegion();
  if(w*h>65536)return;
  const inverse=inverseTransform(t,width,height);
  const pixels=input.length===bounds.width*bounds.height*4?
    renderLocalAffine(input,{x:bounds.x,y:bounds.y,w:bounds.width,h:bounds.height},{x,y,w,h},t,inverse):
    renderPartition(input,width,height,t,inverse,{x,y,w,h});
  return {x,y,width:w,height:h,pixels};
}

// Exact translations need neither a page-sized input nor an image worker.
// Assemble the final blocks from the frozen revision in destination order.
// All samplers discard hidden RGB on integer moves, even at clipped edges.
function* translated(doc:CoreDocument,id:LayerId,revision:RevisionId,bounds:TransformBounds,dx:number,dy:number){
  const {width,height}=doc.revision(revision).root,T=CANONICAL_TILE_SIZE;
  const left=Math.max(0,bounds.x+dx),right=Math.min(width,bounds.x+bounds.width+dx);
  const top=Math.max(0,bounds.y+dy),bottom=Math.min(height,bounds.y+bounds.height+dy);
  if(left>=right||top>=bottom)return emptyRegion();
  const compact=(right-left)*(bottom-top)<=T*T;
  const columns=Math.ceil(width/T);
  const blocks=new Array<Uint8Array<ArrayBuffer>|null>(compact?0:columns*Math.ceil(height/T)).fill(null);
  for(let by=Math.floor(top/T)*T;by<bottom;by+=T)for(let bx=Math.floor(left/T)*T;bx<right;bx+=T){
    const x=Math.max(left,bx),y=Math.max(top,by);
    const w=(compact?right:Math.min(right,bx+T))-x,h=(compact?bottom:Math.min(bottom,by+T))-y;
    const plan=doc.rasterRegion(id,{x:x-dx,y:y-dy,width:w,height:h},revision);
    if(!plan||plan.missing.length)return;
    const data=plan.readBase(),words=new Uint32Array(data.buffer);
    let visible=false;
    for(let i=0;i<words.length;i++){
      const value=words[i]!;
      if(value>>>24)visible=true;
      else if(value)words[i]=0;
    }
    if(compact)return {x,y,width:w,height:h,pixels:new Uint8ClampedArray(data.buffer)};
    if(visible){
      const index=by/T*columns+bx/T;
      if(w===T&&h===T)blocks[index]=data;
      else{
        const block=blocks[index]=new Uint8Array(T*T*4);
        for(let j=0;j<h;j++)block.set(data.subarray(j*w*4,(j+1)*w*4),((j+y-by)*T+x-bx)*4);
      }
    }
    yield;
  }
  return {width,height,blocks};
}

// Re-edits always sample the historical original. Its outline can differ
// from that of the currently displayed (clipped or rotated) layer.
export async function resolvedLayoutTransform(doc:CoreDocument,id:LayerId,revision:RevisionId,
  current:TransformBounds|undefined,t:Transform,check:()=>void):Promise<LayoutRegion|RasterBlockTransfer|undefined>{
  const {root}=doc.revision(revision),{width,height}=root,layer=root.getLayer(id);
  if(!packedRGBA||t.mode!=='affine'||width!==doc.root.width||height!==doc.root.height||
    layer.fillInk||layer.baseColor||layer.deformation||layer.editable||layer.blend||layer.imageLink||layer.lineRegions||
    layer.surface.hasMutations())return;
  const exact=!t.angle&&!t.shear&&t.sx===1&&t.sy===1&&
    [t.dx,t.dy,t.cx*2,t.cy*2].every(n=>Number.isSafeInteger(n)&&Math.abs(n)<2**30);
  if(!exact&&t.interpolation!=='bilinear')return;
  const bounds=current??resolvedLayoutBounds(doc,id,revision);
  if(!bounds)return;
  if(exact)return finishRaster(translated(doc,id,revision,bounds,t.dx,t.dy),check);

  // Medium-sized objects often cover only a small fraction of a large
  // canvas. Retain document coordinates for interpolation and yield between
  // output strips. A full-page warp remains on the parallel worker.
  const limit=Math.min(524288,Math.max(65536,width*height/4));
  if(bounds.width*bounds.height>limit)return;
  const {x,y,w,h}=layoutArea(width,height,bounds,t);
  if(w<=0||h<=0)return emptyRegion();
  if(w*h>limit)return;
  const plan=doc.rasterRegion(id,bounds,revision);
  if(!plan||plan.missing.length)return;
  const input=await finishRaster(plan.readUnchanged(),check);
  const crop={x:bounds.x,y:bounds.y,w:bounds.width,h:bounds.height};
  const inverse=inverseTransform(t,width,height);
  if(w*h<=65536)return {x,y,width:w,height:h,pixels:renderLocalAffine(input,crop,{x,y,w,h},t,inverse)};
  function* strips(){
    const pixels=new Uint8ClampedArray(w*h*4),step=Math.max(1,Math.floor(32768/w));
    for(let row=0;row<h;row+=step){
      const tile={x,y:y+row,w,h:Math.min(step,h-row)};
      pixels.set(renderLocalAffine(input,crop,tile,t,inverse),row*w*4);
      yield;
    }
    return {x,y,width:w,height:h,pixels};
  }
  return finishRaster(strips(),check);
}
