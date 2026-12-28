import {PATH_MARK,SIDE} from './lineIndex';
import {BoundaryWindow,boundaryData,boundaryPixels,recordBoundary,type Boundary} from './sourceBlocks';
import {registerFillUpdate} from './run';
import {centers,linePixels,retainedInk} from './trajectory';
import {emptyTiles} from './snapshotTiles';
import type {FillReader} from './rasterInput';
import {layerMaskTile,TILE} from '@illustro/brush-rt';
import {CANONICAL_TILE_SIZE,type CoreDocument,type LayerId,type LayerNode} from '@illustro/core';
import {lineClassifier} from './pixels';

// A plain raster's manifest contains both persisted blocks and non-baked
// brush footprints. Separated ink can exist even where erasing left no RGBA,
// and linked, editable and deformed layers can draw outside that manifest.
function sparseRaster(layer:LayerNode){
 return !layer.fillInk&&!layer.deformation&&!layer.imageLink&&!layer.editable&&!layer.blend&&
    !layer.baseColor&&CANONICAL_TILE_SIZE%TILE===0;
}

function localWindow(width:number,height:number,blank:(x:number,y:number)=>boolean){
 if(width*height<=512*512)return;
 let l=width,t=height,r=0,b=0;
 for(let y=0;y<height;y+=TILE)for(let x=0;x<width;x+=TILE){
  if(blank(x,y))continue;
  l=Math.min(l,x);t=Math.min(t,y);r=Math.max(r,Math.min(width,x+TILE));b=Math.max(b,Math.min(height,y+TILE));
  if((r-l)*(b-t)>256*1024)return;
 }
 if(!b)return new BoundaryWindow(0,0,0,0,width,height);
 return new BoundaryWindow(l,t,r-l,b-t,width,height);
}

// For a merged reference the union of all plain layer manifests is an
// upper bound, including uncommitted children of recorded brush strokes.
// Clipping and masks only remove pixels. Never crop separated or linked
// ink: its footprint can extend beyond the displayed raster.
function mergedWindow(layers:readonly LayerNode[],width:number,height:number){
 if(width*height<=512*512||!layers.every(sparseRaster))return;
 const side=CANONICAL_TILE_SIZE,limit=Math.min(1024*1024,width*height/2);
 let l=width,t=height,r=0,b=0;
 for(const layer of layers)for(const [key] of layer.surface.tiles.entries()){
  const [u=0,v=0]=key.split(',').map(Number);
  const x=u*side,y=v*side;
  l=Math.min(l,x);t=Math.min(t,y);
  r=Math.max(r,Math.min(width,x+side));b=Math.max(b,Math.min(height,y+side));
  if((r-l)*(b-t)>limit)return;
 }
 return b?new BoundaryWindow(l,t,r-l,b-t,width,height):undefined;
}

const cache=new WeakMap<CoreDocument,{activeOnly:boolean;layers:object[];clips:LayerNode[];source:Boundary;width:number;height:number}>();
export function boundaries(doc:CoreDocument,ids:readonly LayerId[],active:LayerId,raw:Uint8Array|null,
 read:FillReader,activeOnly:boolean):Promise<Uint8Array>;
export function boundaries(doc:CoreDocument,ids:readonly LayerId[],active:LayerId,raw:Uint8Array|null,
 read:FillReader,activeOnly:boolean,compact:true):Promise<Boundary>;
export async function boundaries(doc:CoreDocument,ids:readonly LayerId[],active:LayerId,raw:Uint8Array|null,
 read:FillReader,activeOnly:boolean,compact=false){
 const revision=doc.head,root=doc.root,{width,height}=root;
 const layers=ids.map(id=>root.getLayer(id)).filter(l=>!l.baseColor&&!l.lineRegions&&!l.fillInk?.excluded&&
  (activeOnly||root.isLayerVisible(l.id)&&l.opacity>0));
 // The base of a clipped layer can be outside the requested reference
 // list. Its displayed alpha still determines which lines are visible.
 const clips=activeOnly?[]:layers.flatMap(l=>l.clipSourceId?[root.getLayer(l.clipSourceId)]:[]);
 const prior=cache.get(doc);
 if(prior&&prior.activeOnly===activeOnly&&prior.width===width&&prior.height===height&&
    clips.length===prior.clips.length&&clips.every((l,i)=>l===prior.clips[i])&&
    layers.length===prior.layers.length&&layers.every((l,i)=>l===prior.layers[i]))
  return compact?prior.source:boundaryPixels(prior.source);
 let source:Uint8Array|undefined;
 let window=compact&&!activeOnly?mergedWindow(layers,width,height):undefined;
 const occupied=new Set<number>(),columns=Math.ceil(width/SIDE);
 // Keep exact nonzero bounds per block during composition. A long thin
 // line can cross many 256px blocks without filling any of them.
 const extents=new Uint32Array(columns*Math.ceil(height/SIDE)*4);
 for(const l of layers){
  const sparse=sparseRaster(l);
  if(sparse&&!l.surface.tiles.size)continue;
  let ink=retainedInk(l,width,height,l.id===active&&raw?undefined:doc);
  const children=!ink&&sparse&&!(l.id===active&&raw)?await read.boundaryTiles?.(l.id):undefined;
  if(!ink&&!children){
   const pixels=l.id===active&&raw?raw:await read(l.id);
   if(!pixels)continue;
   ink=await linePixels(doc,l,pixels,revision);
  }
  const blank=emptyTiles(ink,width,height);
  const rule=ink&&lineClassifier(ink,width,height,0);
  // The snapshot's child inventory includes the full raster base as
  // well as unbaked strokes. Never infer empty pixels from bounds alone.
  if(compact&&activeOnly&&layers.length===1&&sparse&&ink===raw&&blank)
   window=localWindow(width,height,blank);
  source??=window?.data??new Uint8Array(width*height*4);
  const stride=window?.w??width,ox=window?.x??0,oy=window?.y??0;
  const path=centers(doc,l,ink??children!.alpha,revision);
  const clip=!activeOnly&&l.clipSourceId?l.clipSourceId===active&&raw?raw:await read(l.clipSourceId):null;
  const mask=!activeOnly&&l.vectorMask?.enabled?l.vectorMask:null;
  const paper=l.fillInk?.image==='paper';
  const cols=Math.ceil(width/TILE);
  const limitX=ox+stride,limitY=oy+(window?.h??height);
  for(let y=oy;y<limitY;y+=TILE)for(let x=ox;x<limitX;x+=TILE){
   if(blank?.(x,y)||sparse&&!l.surface.getValue(Math.floor(x/CANONICAL_TILE_SIZE),Math.floor(y/CANONICAL_TILE_SIZE)))continue;
   const data=ink??children!.tiles.get(y/TILE*cols+x/TILE);
   if(!data)continue;
   const tile=mask?layerMaskTile(mask,x/TILE+','+y/TILE):255;
   if(!tile)continue;
   const right=Math.min(x+TILE,width),bottom=Math.min(y+TILE,height);
   let left=right,top=bottom,end=0,last=0;
   for(let v=y;v<bottom;v++){
    const row=ink?v*width:(v-y)*TILE-x,out=(v-oy)*stride-ox;
    let start=right,stop=0;
    for(let u=x;u<right;u++){
     const i=v*width+u,j=i*4;
     if(!data[(row+u)*4+3]||clip&&!clip[j+3]||typeof tile!=='number'&&!tile[(v-y)*TILE+u-x])continue;
     if(paper?Math.min(data[j]!,data[j+1]!,data[j+2]!)>=246:rule&&rule.alphaThreshold!==1&&!rule.ink(i))continue;
     source[(out+u)*4+3]=255;
     if(start===right)start=u;
     stop=u+1;
    }
    if(stop){
     left=Math.min(left,start);end=Math.max(end,stop);
     top=Math.min(top,v);last=v+1;
    }
   }
   if(end){
    const block=Math.floor(y/SIDE)*columns+Math.floor(x/SIDE),k=block*4;
    if(occupied.has(block)){
     left=Math.min(left,extents[k]!);top=Math.min(top,extents[k+1]!);
     end=Math.max(end,extents[k+2]!);last=Math.max(last,extents[k+3]!);
    }
    occupied.add(block);
    extents[k]=left;extents[k+1]=top;extents[k+2]=end;extents[k+3]=last;
   }
  }
  // Red marks corrected geometry in the internal binary boundary image.
  if(!window)for(const p of path){if(source[p*4+3])source[p*4]=PATH_MARK;}
  else for(const p of path){
   const x=p%width-ox,y=Math.floor(p/width)-oy;
   if(x<0||x>=stride||y<0||y>=window.h)continue;
   const j=(y*stride+x)*4;
   if(source[j+3])source[j]=PATH_MARK;
  }
 }
 if(!source&&compact&&width*height>512*512){
  window=new BoundaryWindow(0,0,0,0,width,height);source=window.data;
 }
 source??=new Uint8Array(width*height*4);
 if(doc.head!==revision)throw Error('参照する絵が変わりました。');
 let result:Boundary=window??source;
 const previous=prior?.width===width&&prior.height===height?prior.source:undefined;
 const dirty=recordBoundary(result,width,height,occupied,previous,extents);
 if(previous&&dirty){
  if(dirty.length)registerFillUpdate(boundaryData(result),boundaryData(previous),dirty);
  else result=previous;
 }
 cache.set(doc,{activeOnly,layers,clips,source:result,width,height});
 return compact?result:boundaryPixels(result);
}
export function retainBoundary(doc:CoreDocument,before:object,after:object){
 const c=cache.get(doc);if(c)c.layers=c.layers.map(l=>l===before?after:l);
}
