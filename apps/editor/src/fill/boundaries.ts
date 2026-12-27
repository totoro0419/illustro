import {PATH_MARK,SIDE} from './lineIndex';
import {recordBoundary} from './sourceBlocks';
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

const cache=new WeakMap<CoreDocument,{activeOnly:boolean;layers:object[];clips:LayerNode[];source:Uint8Array;width:number;height:number}>();
export async function boundaries(doc:CoreDocument,ids:readonly LayerId[],active:LayerId,raw:Uint8Array|null,
 read:FillReader,activeOnly:boolean){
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
  return prior.source;
 let source:Uint8Array|undefined;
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
  source??=new Uint8Array(width*height*4);
  const path=centers(doc,l,ink??children!.alpha,revision);
  const clip=!activeOnly&&l.clipSourceId?l.clipSourceId===active&&raw?raw:await read(l.clipSourceId):null;
  const mask=!activeOnly&&l.vectorMask?.enabled?l.vectorMask:null;
  const paper=l.fillInk?.image==='paper';
  const cols=Math.ceil(width/TILE);
  for(let y=0;y<height;y+=TILE)for(let x=0;x<width;x+=TILE){
   if(blank?.(x,y)||sparse&&!l.surface.getValue(Math.floor(x/CANONICAL_TILE_SIZE),Math.floor(y/CANONICAL_TILE_SIZE)))continue;
   const data=ink??children!.tiles.get(y/TILE*cols+x/TILE);
   if(!data)continue;
   const tile=mask?layerMaskTile(mask,x/TILE+','+y/TILE):255;
   if(!tile)continue;
   const right=Math.min(x+TILE,width),bottom=Math.min(y+TILE,height);
   let left=right,top=bottom,end=0,last=0;
   for(let v=y;v<bottom;v++){
    const row=ink?v*width:(v-y)*TILE-x;
    let start=right,stop=0;
    for(let u=x;u<right;u++){
     const i=v*width+u,j=i*4;
     if(!data[(row+u)*4+3]||clip&&!clip[j+3]||typeof tile!=='number'&&!tile[(v-y)*TILE+u-x])continue;
     if(paper?Math.min(data[j]!,data[j+1]!,data[j+2]!)>=246:rule&&rule.alphaThreshold!==1&&!rule.ink(i))continue;
     source[j+3]=255;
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
  for(const p of path)if(source[p*4+3])source[p*4]=PATH_MARK;
 }
 source??=new Uint8Array(width*height*4);
 if(doc.head!==revision)throw Error('参照する絵が変わりました。');
 const previous=prior?.width===width&&prior.height===height?prior.source:undefined;
 const dirty=recordBoundary(source,width,height,occupied,previous,extents);
 if(previous&&dirty){
  if(dirty.length)registerFillUpdate(source,previous,dirty);
  else source=previous;
 }
 cache.set(doc,{activeOnly,layers,clips,source,width,height});
 return source;
}
export function retainBoundary(doc:CoreDocument,before:object,after:object){
 const c=cache.get(doc);if(c)c.layers=c.layers.map(l=>l===before?after:l);
}
