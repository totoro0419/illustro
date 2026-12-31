import {CoreDocument} from '@illustro/core';
import type {WorkEntry} from './workLibrary';
import type {PortableOpenResult} from './portable';
type Tiles=readonly {key:string;pixels:Uint8Array}[];

// Rescue only: use separately verified display pixels, without decoding any
// old stroke or base. Import one layer at a time into a *new* document.
// Only stack order, visibility, paper and opacity are known to the gallery.
export async function pictureCopy(entry:WorkEntry,read:(surfaceId:string)=>Promise<Tiles>):Promise<PortableOpenResult>{
  const layers=entry.previewLayers;
  if(!layers?.length)throw Error('レイヤーの記録が見つかりません。');
  const white=layers[0]?.baseColor==='white';
  const art=new CoreDocument({width:entry.width,height:entry.height,name:entry.name.slice(0,108)+'（画像から復元）',
    creationBackground:white?'white':'transparent',...(white?{blankBackground:'white' as const}:{})});
  let id=art.defaultRasterLayerId,hasPixels=false;
  for(const [index,layer] of layers.entries()){
    if(index)id=art.addRasterLayerAbove(id).layerId;
    const tiles=await read(layer.surfaceId);
    if(layer.baseColor==='white'){
      if(index!==0)throw Error('白背景の重なり順が一致しません。');
    }else if(tiles.length){
      const edit=art.begin('画像から復元');
      edit.replaceLayerRasterTiles(id,tiles);
      edit.commit();hasPixels=true;
    }
    if(!layer.visible||layer.opacity!==1){
      const edit=art.begin('表示状態を復元');
      if(!layer.visible)edit.setLayerVisibility(id,false);
      if(layer.opacity!==1)edit.setLayerOpacity(id,layer.opacity);
      edit.commit();
    }
  }
  if(!hasPixels)throw Error('復元できる画素がありません。');
  // Start at journal sequence 0. The pixel imports are already in the base.
  const snapshot=art.capturePersistenceSnapshot();
  const document=CoreDocument.restore({snapshot,consumeBlocks:true,blockPayloads:art.persistenceBlockPayloads(snapshot)});
  return {document,selectedLayerId:id,preserved:{manifestExtras:{},optionalSections:[]},generationId:'copy',snapshotRevisionId:document.head};
}
