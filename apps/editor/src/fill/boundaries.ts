import {layerMaskTile,TILE} from '@illustro/brush-rt';
import type {CoreDocument,LayerId} from '@illustro/core';
import {captureExport,renderFrozenArtwork} from '../export/basicExport';
import {originalInk} from './ink';
import {lineClassifier} from './pixels';

const cache=new WeakMap<CoreDocument,{activeOnly:boolean;layers:object[];source:Uint8Array;width:number;height:number}>();
export async function boundaries(doc:CoreDocument,ids:readonly LayerId[],active:LayerId,raw:Uint8Array|null,
 read:(id:LayerId)=>Promise<Uint8Array|null>,activeOnly:boolean){
 const revision=doc.head,root=doc.root,{width,height}=root;
 const layers=ids.map(id=>root.getLayer(id)).filter(l=>!l.baseColor&&!l.lineRegions&&!l.fillInk?.excluded&&
  (activeOnly||root.isLayerVisible(l.id)&&l.opacity>0));
 const prior=cache.get(doc);
 if(prior&&prior.activeOnly===activeOnly&&prior.width===width&&prior.height===height&&layers.length===prior.layers.length&&layers.every((l,i)=>l===prior.layers[i]))
  return prior.source;
 const skip=new Set<string>();
 for(const op of doc.rasterReplayPlan(revision).operations)
  if(op.kind==='brush.stroke'&&op.parameters.fillBoundary===false)skip.add(op.targetEntityIds[0]!);
 const filtered=skip.size?captureExport(doc,undefined,revision,true):null;
 let source:Uint8Array|undefined;
 for(const l of layers){
  const sid=l.surface.descriptor.surfaceId;
  let pixels=l.id===active&&raw?raw:await read(l.id);
  if(!pixels)continue;
  if(filtered&&skip.has(l.id)){
   const view=await renderFrozenArtwork({...filtered,layers:filtered.layers.filter(x=>x.surfaceId===sid)
    .map(()=>({surfaceId:sid,visible:true,opacity:1})),
    strokes:filtered.strokes.filter(x=>x.surfaceId===sid),basePixels:filtered.basePixels?.filter(x=>x.surfaceId===sid)??[]});
   pixels=new Uint8Array(view.buffer,view.byteOffset,view.byteLength);
  }
  const ink=originalInk(pixels,width,height,l.fillInk);
  const rule=lineClassifier(ink,width,height,0);
  source??=new Uint8Array(width*height*4);
  const clip=!activeOnly&&l.clipSourceId?await read(l.clipSourceId):null;
  const mask=!activeOnly&&l.vectorMask?.enabled?l.vectorMask:null;
  const paper=l.fillInk?.image==='paper';
  for(let y=0;y<height;y+=TILE)for(let x=0;x<width;x+=TILE){
   const tile=mask?layerMaskTile(mask,x/TILE+','+y/TILE):255;
   if(!tile)continue;
   for(let v=y;v<Math.min(y+TILE,height);v++)for(let u=x;u<Math.min(x+TILE,width);u++){
    const i=v*width+u,j=i*4;
    if(clip&&!clip[j+3]||typeof tile!=='number'&&!tile[(v-y)*TILE+u-x])continue;
    if(paper?ink[j+3]&&Math.min(ink[j]!,ink[j+1]!,ink[j+2]!)<246:rule.ink(i))source[j+3]=255;
   }
  }
 }
 source??=new Uint8Array(width*height*4);
 if(doc.head!==revision)throw Error('参照する絵が変わりました。');
 cache.set(doc,{activeOnly,layers,source,width,height});
 return source;
}
export function retainBoundary(doc:CoreDocument,before:object,after:object){
 const c=cache.get(doc);if(c)c.layers=c.layers.map(l=>l===before?after:l);
}
