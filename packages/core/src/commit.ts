import type {ArtworkGuide} from './artworkGuides';
import type {BlockId,LayerId,ResourceId} from './ids';
import {finalizeOperation,type Revision,type SemanticOperation,type SemanticOperationDraft} from './history';
import type {DocumentRoot,LayerNode} from './model';
import type {PersistenceHandoff} from './recovery';
import {CANONICAL_TILE_SIZE,parseTileKey,type TileKey} from './raster/surface';
import type {DocumentTransaction} from './transaction';
import {CORE_INTERNAL} from './internal';

export type CommitReceipt=Readonly<{revision:Revision<DocumentRoot>;changedBlockIds:readonly BlockId[];persistence:PersistenceHandoff}>;
export function commitTransaction(tx:DocumentTransaction):CommitReceipt{
  const v=tx._internal(CORE_INTERNAL),s=v.doc._internal(CORE_INTERNAL);s.history.assertHead(v.expectedHead);if(!v.hasChanges())throw new Error('empty transaction');
  if(v.slots.length>1&&v.slots.some(slot=>slot.type==='document-info'))throw new Error('Document info requires its own transaction');
  // Keep footprint and record order, transferring only fresh payloads.
  // A large fill often has hundreds of equal blocks. Retain a reference per
  // coordinate (including duplicates, in footprint order), but publish and
  // protect a single immutable payload for each proved RGBA value and shape.
  const all:Array<{layerId:LayerId;key:TileKey;ref:BlockId|number}>=[];
  const inputs:Parameters<typeof s.store.prepareBatch>[0][number][]=[];
  for(const [layerId,w] of v.working){
    const layer=v.updates.get(layerId)??v.root.getLayer(layerId);
    const descriptor=Object.freeze({sampleEncoding:layer.surface.descriptor.sampleEncoding,
      bounds:Object.freeze({x0:0,y0:0,x1:CANONICAL_TILE_SIZE,y1:CANONICAL_TILE_SIZE})});
    const palette=w.shareSolids?new Map<number|string,number>():undefined;
    for(const [key,bytes] of w.changed){
      if(typeof bytes==='string'){all.push({layerId,key,ref:bytes});continue;}
      if(palette&&!(bytes instanceof Uint8Array)){
        const shape=typeof bytes==='number'?bytes:bytes.rgba+':'+bytes.width+':'+bytes.height;
        const saved=palette.get(shape);
        if(saved!==undefined){all.push({layerId,key,ref:saved});continue;}
        palette.set(shape,inputs.length);
      }
      all.push({layerId,key,ref:inputs.length});
      inputs.push({bytes,descriptor});
    }
  }
  const prepared=s.store.prepareBatch(inputs);
  const byLayer=new Map<LayerId,Map<TileKey,BlockId>>();
  for(const {ref,layerId,key} of all){
    const id=typeof ref==='string'?ref:prepared.entries[ref]?.id;
    if(!id)throw new Error('block mismatch');
    let changes=byLayer.get(layerId);
    if(!changes){changes=new Map();byLayer.set(layerId,changes);}
    changes.set(key,id);
  }
  const updates=new Map<LayerId,LayerNode>(v.updates);for(const [layerId,blocks] of byLayer){const layer=updates.get(layerId)??v.root.getLayer(layerId);updates.set(layerId,Object.freeze({...layer,surface:layer.surface.withBlocks(blocks)}));}
  const operations:SemanticOperation[]=[];
  let documentInfo:DocumentRoot['info']|undefined,restoredRoot:DocumentRoot|undefined,guides:readonly ArtworkGuide[]|undefined;
  for(let ordinal=0;ordinal<v.slots.length;ordinal++){const slot=v.slots[ordinal];if(!slot)throw new Error('operation slot mismatch');
    if(slot.type==='working'){const working=v.working.get(slot.layerId);if(!working||(!working.changedTileCount&&!slot.replace))throw new Error('empty raster delta');const footprint=working.mutations().map(m=>{const [tileX,tileY]=parseTileKey(m.key);return Object.freeze({layerId:slot.layerId,tileX,tileY,bounds:Object.freeze({x0:0,y0:0,x1:CANONICAL_TILE_SIZE,y1:CANONICAL_TILE_SIZE})});});
      const resultValueRefs=[...(byLayer.get(slot.layerId)?.values()??[])];const draft:SemanticOperationDraft=Object.freeze({kind:slot.initial?'layer.snapshot':'raster.strict-delta',schemaVersion:slot.partial?2:1,targetEntityIds:Object.freeze([slot.layerId]),parameters:Object.freeze({tileCount:working.changedTileCount,...(slot.replace?{replacesRaster:true}:{}),...(slot.partial?{partialRaster:true}:{}),...(slot.recipe?{rasterFilter:slot.recipe}:{}),...(slot.affineRun?{affineRun:slot.affineRun}:{})}),algorithmVersionRefs:Object.freeze([]),resourceRefs:Object.freeze([]),sourceRevisionIds:Object.freeze(slot.source?[v.base,slot.source]:[v.base]),selectionSnapshotRefs:Object.freeze([]),resultValueRefs:Object.freeze(resultValueRefs),dirtyFootprint:Object.freeze(footprint)});operations.push(finalizeOperation(v.id,ordinal,draft));
    }else if(slot.type==='artwork-guides'){
      if(v.slots.length!==1)throw Error('Artwork guides require a standalone transaction');
      guides=slot.guides;
      const draft:SemanticOperationDraft=Object.freeze({
        kind:'document.guides',schemaVersion:1,targetEntityIds:Object.freeze([]),parameters:Object.freeze({guides}),
        algorithmVersionRefs:Object.freeze([]),resourceRefs:Object.freeze([]),sourceRevisionIds:Object.freeze([v.base]),
        selectionSnapshotRefs:Object.freeze([]),resultValueRefs:Object.freeze([]),dirtyFootprint:Object.freeze([])
      });
      operations.push(finalizeOperation(v.id,ordinal,draft));
    }else if(slot.type==='dimensions'||slot.type==='document-info'){
      const draft:SemanticOperationDraft=Object.freeze({kind:slot.type==='dimensions'?slot.kind:'document.info',schemaVersion:1,targetEntityIds:Object.freeze([]),parameters:slot.type==='dimensions'?slot.parameters:slot.info,algorithmVersionRefs:Object.freeze([]),resourceRefs:Object.freeze([]),sourceRevisionIds:Object.freeze([v.base]),selectionSnapshotRefs:Object.freeze([]),resultValueRefs:Object.freeze([]),dirtyFootprint:Object.freeze([])});
      operations.push(finalizeOperation(v.id,ordinal,draft));
      if(slot.type==='document-info')documentInfo=slot.info;
    }else if(slot.type==='metadata'){const draft:SemanticOperationDraft=Object.freeze({kind:'layer.metadata',schemaVersion:2,targetEntityIds:Object.freeze([slot.layerId]),parameters:Object.freeze((()=>{const layer=updates.get(slot.layerId)??v.root.getLayer(slot.layerId);return {name:layer.name,visible:layer.visible,opacity:layer.opacity,locked:layer.locked,...(layer.implicitRaster!==undefined?{implicitRaster:layer.implicitRaster}:{}),...(layer.blend!==undefined?{blend:layer.blend}:{}),...(layer.vectorMask!==undefined?{vectorMask:layer.vectorMask}:{}),...(layer.clipSourceId!==undefined?{clipSourceId:layer.clipSourceId}:{}),...(layer.alphaLocked!==undefined?{alphaLocked:layer.alphaLocked}:{}),...(layer.contentLocked!==undefined?{contentLocked:layer.contentLocked}:{}),...(layer.positionLocked!==undefined?{positionLocked:layer.positionLocked}:{}),...(layer.colorTag!==undefined?{colorTag:layer.colorTag}:{})};})()),algorithmVersionRefs:Object.freeze([]),resourceRefs:Object.freeze([]),sourceRevisionIds:Object.freeze([v.base]),selectionSnapshotRefs:Object.freeze([]),resultValueRefs:Object.freeze([]),dirtyFootprint:Object.freeze([])});operations.push(finalizeOperation(v.id,ordinal,draft));
    }else if(slot.type==='pin-revision'){
      if(v.slots.length!==1)throw new Error('Save snapshot as a standalone operation');
      const draft:SemanticOperationDraft=Object.freeze({
        kind:'document.pin-revision',schemaVersion:1,targetEntityIds:Object.freeze([]),
        parameters:Object.freeze({name:slot.name,note:slot.note}),
        algorithmVersionRefs:Object.freeze([]),resourceRefs:Object.freeze([]),
        sourceRevisionIds:Object.freeze([v.base]),selectionSnapshotRefs:Object.freeze([]),
        resultValueRefs:Object.freeze([]),dirtyFootprint:Object.freeze([]),
      });
      operations.push(finalizeOperation(v.id,ordinal,draft));
    }else if(slot.type==='restore-revision'){
      if(v.slots.length!==1)throw new Error('History restore must be its own transaction');
      const original=v.doc.revision(slot.revisionId).root;
      restoredRoot=slot.flags.length?original.withLayers(new Map(slot.flags.map(({id,...flags})=>
        [id,Object.freeze({...original.getLayer(id),...flags})]))):original;
      const draft:SemanticOperationDraft=Object.freeze({
        kind:'document.history-restore',schemaVersion:1,targetEntityIds:Object.freeze([]),
        parameters:Object.freeze({revisionId:slot.revisionId,...(slot.flags.length?{layerFlags:slot.flags}:{})}),
        algorithmVersionRefs:Object.freeze([]),resourceRefs:Object.freeze([]),
        sourceRevisionIds:Object.freeze([slot.revisionId]),selectionSnapshotRefs:Object.freeze([]),
        resultValueRefs:Object.freeze([]),dirtyFootprint:Object.freeze([]),
      });
      operations.push(finalizeOperation(v.id,ordinal,draft));
    }else if(slot.type==='delete'){
      const draft:SemanticOperationDraft=Object.freeze({
        kind:'layer.delete',schemaVersion:1,targetEntityIds:slot.ids,
        parameters:Object.freeze({}),algorithmVersionRefs:Object.freeze([]),resourceRefs:Object.freeze([]),
        sourceRevisionIds:Object.freeze([v.base]),selectionSnapshotRefs:Object.freeze([]),
        resultValueRefs:Object.freeze([]),dirtyFootprint:Object.freeze([]),
      });
      operations.push(finalizeOperation(v.id,ordinal,draft));
    }else if(slot.type==='groups'||slot.type==='comps'){
      const draft:SemanticOperationDraft=Object.freeze({
        kind:slot.type==='groups'?'layer.groups':'layer.comps',schemaVersion:1,targetEntityIds:Object.freeze([slot.id]),
        parameters:Object.freeze({action:slot.action}),algorithmVersionRefs:Object.freeze([]),
        resourceRefs:Object.freeze([]),sourceRevisionIds:Object.freeze([v.base]),
        selectionSnapshotRefs:Object.freeze([]),resultValueRefs:Object.freeze([]),dirtyFootprint:Object.freeze([]),
      });
      operations.push(finalizeOperation(v.id,ordinal,draft));
    }else if(slot.type==='reorder'){
      const draft:SemanticOperationDraft=Object.freeze({
        kind:'layer.reorder',schemaVersion:1,
        targetEntityIds:Object.freeze([slot.layerId]),
        parameters:Object.freeze({fromIndex:slot.fromIndex,toIndex:slot.toIndex}),
        algorithmVersionRefs:Object.freeze([]),resourceRefs:Object.freeze([]),
        sourceRevisionIds:Object.freeze([v.base]),selectionSnapshotRefs:Object.freeze([]),
        resultValueRefs:Object.freeze([]),dirtyFootprint:Object.freeze([]),
      });
      operations.push(finalizeOperation(v.id,ordinal,draft));
    }else if(slot.type==='structure'){const draft:SemanticOperationDraft=Object.freeze({kind:'layer.add-raster',schemaVersion:1,targetEntityIds:Object.freeze([slot.layerId]),parameters:Object.freeze({surfaceId:slot.surfaceId,insertIndex:slot.insertIndex,name:slot.name}),algorithmVersionRefs:Object.freeze([]),resourceRefs:Object.freeze([]),sourceRevisionIds:Object.freeze([v.base]),selectionSnapshotRefs:Object.freeze([]),resultValueRefs:Object.freeze([slot.surfaceId]),dirtyFootprint:Object.freeze([])});operations.push(finalizeOperation(v.id,ordinal,draft));
    }else{let layer=updates.get(slot.layerId)??v.root.getLayer(slot.layerId);layer=Object.freeze({...layer,surface:layer.surface.withMutations(slot.key,slot.dirtyTiles)});updates.set(slot.layerId,layer);operations.push(finalizeOperation(v.id,ordinal,slot.draft));}}
  let nextRoot=v.rootLayerIds?v.root.withLayerState(updates,v.rootLayerIds,v.deleted):v.root.withLayers(updates);
  if(restoredRoot)nextRoot=restoredRoot;
  if(v.groups)nextRoot=nextRoot.withLayerGroups(v.groups);
  if(v.comps)nextRoot=nextRoot.withLayerComps(v.comps);
  if(v.dimensions)nextRoot=nextRoot.withDimensions(v.dimensions.width,v.dimensions.height);
  if(documentInfo)nextRoot=nextRoot.withInfo(documentInfo);
  if(guides)nextRoot=nextRoot.withArtworkGuides(guides);
  const at=s.clock(),root=nextRoot.withModifiedAt(at),stamp=s.nextCommitStamp(),command=Object.freeze({version:2 as const,kind:'core.transaction.v2' as const,label:tx.label,operations:Object.freeze(operations)});
  let published=false;try{s.store.publishPrepared(prepared);published=true;const revision=s.history.publish(v.base,v.id,root,command,at,stamp,v.resultId,v.expectedHead);s.acceptCommitSequence(stamp.commitSequence);v.close();
    const requiredResourceIds=uniqueResources(operations.flatMap(x=>x.resourceRefs)),requiredAlgorithms=Object.freeze([...new Set(operations.flatMap(x=>x.algorithmVersionRefs))]);
    // Geometry recovery replaces the entire root. Include every shared
    // dependency in the protection closure, without reporting it as new.
    const changedBlockIds=Object.freeze(prepared.entries.map(x=>x.id));
    const requiredBlockIds=v.dimensions?Object.freeze([...new Set([...byLayer.values()].flatMap(m=>[...m.values()]))]):changedBlockIds;
    const persistence:PersistenceHandoff=Object.freeze({schemaVersion:2 as const,commitStamp:stamp,transactionId:v.id,parentRevisionIds:Object.freeze([v.base]),resultRevisionId:revision.id,
      documentRootRef:Object.freeze({documentId:root.documentId,revisionId:revision.id}),semanticOperationRefs:Object.freeze(operations.map(x=>x.key)),requiredBlockIds,
      requiredResourceIds,requiredAlgorithmVersionRefs:requiredAlgorithms,closureState:'pending' as const});return Object.freeze({revision,changedBlockIds,persistence});
  }catch(e){if(published)s.store.rollbackPrepared(prepared);throw e;}
}
function uniqueResources(values:readonly ResourceId[]){return Object.freeze([...new Set(values)]);}
