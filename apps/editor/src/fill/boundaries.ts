import {PATH_MARK,SIDE} from './lineIndex';
import {recordBoundary} from './sourceBlocks';
import {registerFillUpdate} from './run';
import {centers,linePixels} from './trajectory';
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
 read:(id:LayerId)=>Promise<Uint8Array|null>,activeOnly:boolean){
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
 for(const l of layers){
  const sparse=sparseRaster(l);
  if(sparse&&!l.surface.tiles.size)continue;
  const pixels=l.id===active&&raw?raw:await read(l.id);
  if(!pixels)continue;
  const ink=await linePixels(doc,l,pixels,revision);
  const rule=lineClassifier(ink,width,height,0);
  source??=new Uint8Array(width*height*4);
  const path=centers(doc,l,ink,revision);
  const clip=!activeOnly&&l.clipSourceId?l.clipSourceId===active&&raw?raw:await read(l.clipSourceId):null;
  const mask=!activeOnly&&l.vectorMask?.enabled?l.vectorMask:null;
  const paper=l.fillInk?.image==='paper';
  for(let y=0;y<height;y+=TILE)for(let x=0;x<width;x+=TILE){
   if(sparse&&!l.surface.getValue(Math.floor(x/CANONICAL_TILE_SIZE),Math.floor(y/CANONICAL_TILE_SIZE)))continue;
   const tile=mask?layerMaskTile(mask,x/TILE+','+y/TILE):255;
   if(!tile)continue;
   let touched=false;
   for(let v=y;v<Math.min(y+TILE,height);v++)for(let u=x;u<Math.min(x+TILE,width);u++){
    const i=v*width+u,j=i*4;
    if(clip&&!clip[j+3]||typeof tile!=='number'&&!tile[(v-y)*TILE+u-x])continue;
    if(paper?ink[j+3]&&Math.min(ink[j]!,ink[j+1]!,ink[j+2]!)<246:rule.ink(i)){source[j+3]=255;touched=true;}
   }
   if(touched)occupied.add(Math.floor(y/SIDE)*columns+Math.floor(x/SIDE));
  }
  // Red marks corrected geometry in the internal binary boundary image.
  for(const p of path)if(source[p*4+3])source[p*4]=PATH_MARK;
 }
 source??=new Uint8Array(width*height*4);
 if(doc.head!==revision)throw Error('参照する絵が変わりました。');
 const previous=prior?.width===width&&prior.height===height?prior.source:undefined;
 const dirty=recordBoundary(source,width,height,occupied,previous);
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
