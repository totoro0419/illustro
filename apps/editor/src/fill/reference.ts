import type {CoreDocument,LayerId,LineRegions,RevisionId} from '@illustro/core';
import {runArtwork} from '../artwork/run';
import {captureExport,renderFrozenArtwork} from '../export/basicExport';

/** Choose the layers currently drawn on screen except the one excluded by the user. */
export function visibleFillReferenceIds<T extends {id:string;visible:boolean}>(layers:readonly T[],excludedId:string):string[]{
  if(!excludedId||!layers.some(layer=>layer.id===excludedId&&layer.visible))
    throw Error('参照から外す、表示中のレイヤーを選んでください。');
  const ids=layers.filter(layer=>layer.visible&&layer.id!==excludedId).map(layer=>layer.id);
  if(!ids.length)throw Error('参照できるレイヤーが残りません。除外するレイヤーを変更してください。');
  return ids;
}

function bytes(image:Uint8ClampedArray){
  return new Uint8Array(image.buffer as ArrayBuffer,image.byteOffset,image.byteLength);
}
export async function readFillReference(document:CoreDocument,revision:RevisionId,mode:LineRegions['reference'],ids:readonly LayerId[]){
  const root=document.revision(revision).root,{width,height}=root;
  if(mode!=='merged'&&(!ids.length||ids.some(id=>!root.hasLayer(id)||root.getLayer(id).lineRegions)))
    throw Error('参照するレイヤーが選ばれていないか、見つかりません。参照元を確認してください。');
  const path=ids[0]?root.getLayer(ids[0]).editable:undefined;
  if((mode==='vector'||mode==='vector-visible')&&path?.kind!=='path')
    throw Error('ベクターの線画レイヤーを指定してください。');
  if(mode==='vector'&&path?.kind==='path'){
    return new Uint8Array(await runArtwork({content:{...path,fill:null,stroke:'#000000',width:1,lineStyle:'solid'},
      width,height,outputWidth:width,outputHeight:height}));
  }
  const frozen=captureExport(document,undefined,revision);
  if(mode==='merged')return bytes(await renderFrozenArtwork(frozen));
  const sources=new Set<string>(ids.map(id=>root.getLayer(id).surface.descriptor.surfaceId));
  const dependencies=new Set(sources);
  for(const item of frozen.layers)if(sources.has(item.surfaceId)&&item.clipSurfaceId)dependencies.add(item.clipSurfaceId);
  return bytes(await renderFrozenArtwork({...frozen,
    layers:frozen.layers.filter(item=>dependencies.has(item.surfaceId)).map(item=>({
      ...item,visible:true,referenceOnly:!sources.has(item.surfaceId)
    })),
    strokes:frozen.strokes.filter(item=>dependencies.has(item.surfaceId)),
    basePixels:frozen.basePixels?.filter(item=>dependencies.has(item.surfaceId))??[]
  }));
}
