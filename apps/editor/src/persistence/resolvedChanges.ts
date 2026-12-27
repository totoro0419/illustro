import {CANONICAL_TILE_SIZE,type CoreDocument,type RevisionId} from '@illustro/core';
import {TILE} from '@illustro/brush-rt';

// A new layer snapshot normally invalidates the replay plan. If the
// published checkpoint and the new root still name the same surfaces,
// immutable block identities prove which materialized pixels changed.
// The checkpoint writer verifies baseRevisionId again before any write.
export function resolvedChanges(doc:CoreDocument,base:RevisionId){
 const root=doc.root;
 if(base===doc.head||CANONICAL_TILE_SIZE!==2*TILE)return;
 let before:CoreDocument['root'];
 try{before=doc.revision(base).root;}catch{return;}
 if(before.width!==root.width||before.height!==root.height||before.documentId!==root.documentId)return;
 const changes=new Map<string,Set<string>>();
 for(const id of root.rootLayerIds){
  if(!before.hasLayer(id))return;
  const layer=root.getLayer(id),prior=before.getLayer(id);
  const surfaceId=layer.surface.descriptor.surfaceId;
  if(prior.surface.descriptor.surfaceId!==surfaceId||layer.baseColor!==prior.baseColor)return;
  if(prior.surface===layer.surface)continue;
  if(!doc.resolvedRasterReader(id)||prior.surface.hasMutations())return;
  const old=prior.surface.tiles,next=layer.surface.tiles,keys=new Set<string>();
  // The union includes deletions. Missing new tiles explicitly erase
  // their former checkpoint entries, including partial edge blocks.
  for(const key of new Set([...old.keys(),...next.keys()])){
   if(old.get(key)?.baseBlockId===next.get(key)?.baseBlockId)continue;
   const [x=-1,y=-1]=key.split(',').map(Number);
   if(!Number.isSafeInteger(x)||!Number.isSafeInteger(y)||x<0||y<0)return;
   for(let v=y*2;v<y*2+2&&v*TILE<root.height;v++)
    for(let u=x*2;u<x*2+2&&u*TILE<root.width;u++)keys.add(u+','+v);
  }
  if(keys.size)changes.set(surfaceId,keys);
 }
 return changes;
}
