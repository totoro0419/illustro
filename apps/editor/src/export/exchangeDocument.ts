import {CoreDocument,type LayerId} from '@illustro/core';
import {cropCanvas} from '../canvasGeometry';
import {assertImageSize,imageLayer,type ExchangeArtwork,type ExchangeLayer} from './exchangeTypes';

function layerName(name:string){
  return name.replace(/[\u0000-\u001f]/g,' ').trim().slice(0,4096)||'レイヤー';
}

// Core copies visible pixels into owned blocks synchronously. Unclipped
// layers and vertical crops can lend their original contiguous rows.
function visibleRegion(layer:ExchangeLayer,width:number,height:number){
  const {x,y,width:w,height:h,pixels}=layer;
  if(!Number.isInteger(x)||!Number.isInteger(y))throw Error('Invalid canvas offset');
  if(!Number.isSafeInteger(w)||!Number.isSafeInteger(h)||w<1||h<1||w>8192||h>8192)
    throw Error('Invalid artwork dimensions');
  if(pixels.length!==w*h*4)throw Error('Source pixel buffer mismatch');
  const left=Math.max(0,x),top=Math.max(0,y);
  const cols=Math.min(width,x+w)-left,rows=Math.min(height,y+h)-top;
  if(cols<1||rows<1)return;
  const start=(top-y)*w*4;
  return {x:left,y:top,width:cols,height:rows,pixels:cols===w
    ?pixels.subarray(start,start+rows*w*4)
    :cropCanvas(pixels,w,h,left-x,top-y,cols,rows)};
}

export function createExchangeDocument(source:ExchangeArtwork,flatten=false){
  const {width,height}=source;
  assertImageSize(width,height);
  const dpi=source.dpi!==undefined&&Number.isFinite(source.dpi)&&source.dpi>=1&&source.dpi<=2400?Math.round(source.dpi):undefined;
  const artwork=new CoreDocument({name:layerName(source.name),width,height,...(dpi!==undefined?{dpi}:{})});
  const layers=flatten||!source.layers.length?(source.merged?[imageLayer('統合画像',width,height,source.merged)]:[]):source.layers;
  if(!layers.length)throw Error('取り込めるレイヤーがありません。');
  const applyStyle=(layer:ExchangeLayer,id:LayerId,tx:ReturnType<CoreDocument['begin']>)=>{
    tx.renameLayer(id,layerName(layer.name));tx.setLayerVisibility(id,layer.visible);tx.setLayerOpacity(id,layer.opacity);
    if(layer.editable)tx.setEditableArtwork(id,layer.editable);
    if(layer.blend!=='normal')tx.setLayerBlend(id,{mode:layer.blend,space:'encoded',seed:0});
  };
  const first=layers[0]!,tx=artwork.begin('交換用ファイルを取り込む');
  let id=artwork.defaultRasterLayerId;
  const initial=visibleRegion(first,width,height);
  if(!initial){
    // Retain the same replacement operation for a fully off-page layer.
    const count=Math.ceil(width/artwork.tileSize)*Math.ceil(height/artwork.tileSize);
    tx.replaceLayerRaster(id,{width,height,blocks:new Array<null>(count).fill(null)});
  }else if(initial.width===width&&initial.height===height)tx.replaceLayerRaster(id,initial.pixels);
  else tx.placeRasterLayers([{id,pixels:initial,editable:null,mask:null}]);
  applyStyle(first,id,tx);
  for(const layer of layers.slice(1)){
    const region=visibleRegion(layer,width,height);
    id=region?tx.addRasterSnapshotAbove(id,region,layerName(layer.name)):tx.addRasterLayerAbove(id);
    applyStyle(layer,id,tx);
  }
  tx.commit();
  // Import is already in the persisted base, just like a new white sheet.
  // Start a fresh writer so the first user edit is packet 1, not packet 2.
  const snapshot=artwork.capturePersistenceSnapshot();
  return {artwork:CoreDocument.restore({snapshot,blockPayloads:artwork.persistenceBlockPayloads(snapshot)}),selected:id};
}
