import {readInk,type FillInk} from './fillInk';
import {validateLayerImageLink,type LayerImageLink} from './layerImageLink';
import {validateArtworkGuides,type ArtworkGuide} from './artworkGuides';
import {validateLineRegions,type LineRegions} from './lineRegions';
import {validateLayerDeformation,type LayerDeformation} from './layerDeformation';
import {validateEditableArtwork,type EditableArtwork} from './editableArtwork';
import {validateLayerBlend,type LayerBlend} from './layerBlend';
import {validateLayerMask,type LayerMask} from './layerMask';
import type {LayerComp} from './layerComps';
import {EMPTY_LAYER_GROUPS,type LayerGroup} from './layerGroups';
import {operationKeyText,type BlockId,type DocumentId,type IdFactory,type LayerId,type OperationKey,type RasterSurfaceId,type ResourceId,type RevisionId,type TransactionId,type WriterEpochId} from './ids';
import {affinePredecessors} from './history';
import type {Command,CommitStamp,Revision,RevisionHistoryState,SemanticOperation} from './history';
import type {PersistenceHandoff} from './recovery';
import {DocumentRoot,parseLayerColorTag,validateDocumentInfo,type DocumentInfo,type LayerNode} from './model';
import {PagedMap} from './pagedMap';
import {MutationTile,canAppendPage,findTileMutation,MAX_MUTATION_REFS_PER_TILE,MAX_MUTATION_WORK_UNITS_PER_TILE,RasterSurfaceManifest,parseTileKey,type RasterSampleEncoding,type RasterSurfaceDescriptor,type RasterTileValue,type RasterMutationRef,type TileKey} from './raster/surface';
import {validateInput,type CanonicalTileStore,type RasterBlockDescriptor} from './raster/store';

export const CORE_PERSISTENCE_SCHEMA_VERSION=1 as const;
const UUID_V4=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const KNOWN_OPERATION_KINDS=new Set(['brush.stroke','raster.strict-delta','layer.metadata','layer.add-raster','layer.reorder','layer.groups','layer.comps','layer.delete','layer.snapshot','document.guides','document.crop','document.canvas-resize','document.image-resize','document.info','document.pin-revision','document.history-restore']);
const SAMPLE_ENCODINGS=new Set<RasterSampleEncoding>(['rgba.unorm8.v1','rgba.unorm16.v1','rgba.float32.v1']);
const MAX_DIMENSION=1_000_000,MAX_LAYERS=100_000,MAX_REVISIONS=100_000,MAX_TILES_PER_ROOT=2_000_000,MAX_OPERATIONS_PER_REVISION=100_000;

export type PersistedRoot=Readonly<{
  documentId:string;width:number;height:number;name:string;colorProfileId:string;createdAt:number;modifiedAt:number;
  rootLayerIds:readonly string[];layers:readonly PersistedLayer[];creationBackground?:'white'|'transparent';layerGroups?:readonly LayerGroup[];layerComps?:readonly LayerComp[];artworkGuides?:readonly ArtworkGuide[];author?:string;description?:string;dpi?:number;
}>;
// Small tiles retain the existing v1 representation. Longer ones put sealed
// prefixes in a flat, snapshot-local table. The discriminator replaces the
// array rather than truncating it, so a legacy reader fails closed.
type PageRef=Readonly<{format:'tile-pages.v1';prefix:number;count:number;tail:readonly RasterMutationRef[]}>;
type StoredTile=Readonly<{baseBlockId:BlockId|null;mutations:readonly RasterMutationRef[]|PageRef}>;
type StoredPage=Readonly<{layerId:string;key:string;value:StoredTile}>;
type LoadedPage=Readonly<{layerId:string;key:string;value:MutationTile}>;
type RecoveryPages={pages:StoredPage[];work:WeakMap<StoredTile,number>;sealedTiles:WeakSet<object>};
type PageWriter={legacyBytes:number;pages:StoredPage[];indexes:Map<MutationTile,number>;surfaces:Map<RasterSurfaceManifest,SerializedSurface>;
  layers:Map<LayerNode,PersistedLayer>;
  tiles:Map<RasterTileValue,{layerId:string;entry:PersistedLayer['surface']['tiles'][number]}>};

export type PersistedLayer=Readonly<{
  id:string;kind:'raster';name:string;visible:boolean;opacity:number;locked:boolean;baseColor?:'white';implicitRaster?:boolean;colorTag?:LayerNode['colorTag'];positionLocked?:boolean;contentLocked?:boolean;alphaLocked?:boolean;clipSourceId?:LayerId|null;vectorMask?:LayerMask|null;blend?:LayerBlend|null;editable?:EditableArtwork|null;deformation?:LayerDeformation|null;fillInk?:FillInk|null;lineRegions?:LineRegions|null;imageLink?:LayerImageLink|null;
  surface:Readonly<{descriptor:RasterSurfaceDescriptor;tiles:readonly Readonly<{key:string;value:StoredTile}>[]}>;
}>;
export type PersistedRevision=Readonly<{
  id:string;parentIds:readonly string[];transactionId:string|null;root:PersistedRoot;command:Command|null;
  commitStamp:Readonly<{writerEpochId:string;commitSequence:string}>|null;committedAt:number;
}>;
export type PersistedBlockDescriptor=Readonly<{id:string;descriptor:RasterBlockDescriptor}>;
export type CorePersistenceSnapshotV1=Readonly<{
  schema:'illustro.core.snapshot';schemaVersion:1;snapshotRevisionId:string;mutationPages?:readonly StoredPage[];redoIds?:readonly string[];revisions:readonly PersistedRevision[];blocks:readonly PersistedBlockDescriptor[];
}>;

export function captureCoreSnapshot(history:RevisionHistoryState<DocumentRoot>,store:CanonicalTileStore,targetRevisionId:RevisionId):CorePersistenceSnapshotV1{
  const byId=new Map(history.revisions.map(revision=>[revision.id,revision] as const));if(!byId.has(targetRevisionId))throw new Error('snapshot revision missing');
  const ordered:Revision<DocumentRoot>[]=[],visited=new Set<RevisionId>(),visiting=new Set<RevisionId>();
  // Use an explicit stack. Several thousand strokes can exhaust a JS call
  // stack before the snapshot reaches its revision limit.
  const visit=(start:RevisionId)=>{
    const stack=[start];
    while(stack.length){
      const id=stack.at(-1)!;
      if(visited.has(id)){stack.pop();continue;}
      const revision=byId.get(id);if(!revision)throw new Error('snapshot parent missing');
      visiting.add(id);
      const parent=revision.parentIds.find(p=>!visited.has(p));
      if(parent){
        if(visiting.has(parent))throw new Error('revision cycle');
        stack.push(parent);
      }else{stack.pop();visiting.delete(id);visited.add(id);ordered.push(revision);}
    }
  };
  visit(targetRevisionId);for(const revision of history.revisions)if(!visited.has(revision.id))visit(revision.id);
  if(ordered.length>MAX_REVISIONS)throw new Error('too many retained revisions');
  const writer:PageWriter={legacyBytes:4*1024*1024,pages:[],indexes:new Map(),surfaces:new Map(),layers:new Map(),tiles:new Map()};
  const blockIds=new Set<BlockId>();const revisions=ordered.map(revision=>serializeRevision(revision,blockIds,writer));
  const blocks=Object.freeze([...blockIds].sort().map(id=>Object.freeze({id,descriptor:store.descriptor(id)})));
  return Object.freeze({schema:'illustro.core.snapshot' as const,schemaVersion:1 as const,snapshotRevisionId:targetRevisionId,...(targetRevisionId===history.head&&history.redoIds.length?{redoIds:history.redoIds}:{}),revisions:Object.freeze(revisions),blocks,...(writer.pages.length?{mutationPages:Object.freeze(writer.pages)}:{})});
}

export function blockPayloadsForSnapshot(snapshot:CorePersistenceSnapshotV1,store:CanonicalTileStore){
  const out=new Map<BlockId,Uint8Array>();for(const item of snapshot.blocks){const id=item.id as BlockId;out.set(id,store.readCopy(id));}return out;
}

// Recovery and worker messages preserve tile identity. Never share a parsed
// page between keys, layers or separate opens (including after a failed open).
type ReadCache={
  layers:WeakMap<object,LayerNode>;
  surfaces:Map<LayerId,{surface:RasterSurfaceManifest;items:readonly unknown[]}>;
  tiles:WeakMap<object,{layerId:string;key:TileKey;value:RasterTileValue}>;
  checkTile:(value:RasterTileValue)=>void;
};
type ParsedSnapshot=Readonly<{
  history:RevisionHistoryState<DocumentRoot>;defaultRasterLayerId:LayerId;documentId:DocumentId;blockDescriptors:ReadonlyMap<BlockId,RasterBlockDescriptor>;
}>;
export function parseCoreSnapshot(value:unknown,blockPayloads:ReadonlyMap<string,Uint8Array>,_ids:IdFactory):ParsedSnapshot{
  const steps=parseCoreSnapshotSteps(value,blockPayloads);
  for(;;){const step=steps.next();if(step.done)return step.value;}
}
// Never expose a partial history. Synchronous opens and idle preloads
// share all dependency, branch and redo checks.
export function* parseCoreSnapshotSteps(value:unknown,blockPayloads:ReadonlyMap<string,Uint8Array>):Generator<void,ParsedSnapshot>{
  let n=0;
  const raw=record(value,'snapshot');if(raw.schema!=='illustro.core.snapshot'||raw.schemaVersion!==1)throw new Error('unsupported core snapshot');
  const snapshotRevisionId=uuid(raw.snapshotRevisionId,'snapshot revision') as RevisionId;
  if(!Array.isArray(raw.blocks)||raw.blocks.length>MAX_TILES_PER_ROOT*2)throw new Error('invalid block descriptor list');
  const blockDescriptors=new Map<BlockId,RasterBlockDescriptor>();
  for(const item of raw.blocks){const b=record(item,'block descriptor'),id=uuid(b.id,'block id') as BlockId;if(blockDescriptors.has(id))throw new Error('duplicate block descriptor');
    blockDescriptors.set(id,parseBlockDescriptor(b.descriptor));}
  if(blockPayloads.size!==blockDescriptors.size)throw new Error('block dependency set mismatch');
  for(const [id,descriptor] of blockDescriptors){const bytes=blockPayloads.get(id);if(!bytes)throw new Error('missing required block payload');validateInput({descriptor,bytes});}
  for(const key of blockPayloads.keys())if(!blockDescriptors.has(key as BlockId))throw new Error('unexpected block payload');
  if(!Array.isArray(raw.revisions)||raw.revisions.length===0||raw.revisions.length>MAX_REVISIONS)throw new Error('invalid revisions');
  const revisions:Revision<DocumentRoot>[]=[],revisionIds=new Set<RevisionId>(),operationKeys=new Set<string>(),documentIds=new Set<DocumentId>();
  const pages=readMutationPages(raw.mutationPages,blockDescriptors);
  // Check each newly parsed tile once, including tiles on detached branches.
  // An unordered snapshot may provide its operation later in the stream.
  const checked=new WeakSet<RasterTileValue>(),pending=new Set<string>();
  const layerCache:ReadCache={layers:new WeakMap(),tiles:new WeakMap(),surfaces:new Map(),checkTile(value){
    for(let page:MutationTile|null=value instanceof MutationTile?value:null;page&&!checked.has(page);page=page.prefix){
      for(const mutation of page.tail){
        const key=operationKeyText(mutation.operationKey);
        if(!operationKeys.has(key))pending.add(key);
      }
      checked.add(page);
    }
  }};
  for(const item of raw.revisions){
    if(++n%8===0)yield;
    const parsed=parseRevision(item,blockDescriptors,operationKeys,pages,layerCache);if(revisionIds.has(parsed.id))throw new Error('duplicate revision id');revisionIds.add(parsed.id);documentIds.add(parsed.root.documentId);revisions.push(parsed);
  }
  if(!revisionIds.has(snapshotRevisionId))throw new Error('snapshot revision unavailable');if(documentIds.size!==1)throw new Error('mixed document identities');
  const byRevision=new Map(revisions.map(revision=>[revision.id,revision]));
  for(const revision of revisions){
    if(++n%32===0)yield;
    for(const parent of revision.parentIds)if(!revisionIds.has(parent))throw new Error('revision parent outside snapshot');
    for(const operation of revision.command?.operations??[])for(const source of operation.sourceRevisionIds)if(!revisionIds.has(source))throw new Error('operation source revision missing');
    for(const id of revision.root.rootLayerIds){
      const layer=revision.root.getLayer(id),regions=layer.lineRegions,link=layer.imageLink;
      if(link?.kind==='instance'&&revision.root.hasLayer(link.sourceId)){
        const source=revision.root.getLayer(link.sourceId).imageLink;
        if(link.sourceId===id||source?.kind==='instance')throw Error('画像の循環参照を読み込めません。');
      }
      if(regions){
        const original=byRevision.get(regions.sourceRevision)?.root;
        if(!original||regions.sources.some(source=>!original.hasLayer(source)))throw Error('元の線画が見つかりません。');
      }
      const deformation=layer.deformation;
      if(!deformation)continue;
      const original=byRevision.get(deformation.sourceRevision)?.root,source=deformation.sourceLayerId??id;
      if(!original?.hasLayer(source)||original.width!==revision.root.width||original.height!==revision.root.height||
        deformation.sourceRevision===revision.id&&(source===id||original.getLayer(source).deformation))
        throw Error('変形前の原本が見つかりません。');
    }
  }
  for(const key of pending)if(!operationKeys.has(key))throw new Error('raster mutation operation missing');
  if(pages.some(page=>!checked.has(page.value)))throw new Error('unreferenced mutation page');
  const target=revisions.find(revision=>revision.id===snapshotRevisionId)!;const first=target.root.rootLayerIds[0];if(!first)throw new Error('document has no layer');
  const redoIds=raw.redoIds;
  if(redoIds!==undefined&&(!Array.isArray(redoIds)||redoIds.length>revisions.length))throw new Error('invalid redo history');
  const redo=(redoIds??[]).map(value=>uuid(value,'redo revision') as RevisionId);
  if(redo.length){
    const affineParents=affinePredecessors(byRevision);
    let parent=snapshotRevisionId;
    for(const id of [...redo].reverse()){
      if((affineParents.get(id)??byRevision.get(id)?.parentIds[0])!==parent)throw new Error('redo history is not a continuation');
      parent=id;
    }
  }
  const history=Object.freeze({revisions:Object.freeze(revisions),head:snapshotRevisionId,redoIds:Object.freeze(redo)}) as RevisionHistoryState<DocumentRoot>;
  return Object.freeze({history,defaultRasterLayerId:first,documentId:target.root.documentId,blockDescriptors});
}

function serializeRevision(revision:Revision<DocumentRoot>,blockIds:Set<BlockId>,writer:PageWriter):PersistedRevision{
  return Object.freeze({id:revision.id,parentIds:Object.freeze([...revision.parentIds]),transactionId:revision.transactionId,root:serializeRoot(revision.root,blockIds,writer),
    command:revision.command,commitStamp:revision.commitStamp?Object.freeze({writerEpochId:revision.commitStamp.writerEpochId,commitSequence:revision.commitStamp.commitSequence.toString()}):null,committedAt:revision.committedAt});
}
function storeTile(layerId:string,key:string,value:RasterTileValue,writer?:PageWriter):StoredTile{
  if(!(value instanceof MutationTile))return value;
  if(!value.prefix)return Object.freeze({baseBlockId:value.baseBlockId,mutations:value.tail});
  if(!writer)throw new Error('geometry root requires materialized tiles');
  // Keep conventional small saves readable in older builds. Never expand
  // an unbounded number of prefixes just to produce the legacy array.
  const estimate=value.count*200+value.totalWork*6;
  if(estimate<=writer.legacyBytes&&value.count<=MAX_MUTATION_REFS_PER_TILE&&value.totalWork<=MAX_MUTATION_WORK_UNITS_PER_TILE){
    writer.legacyBytes-=estimate;
    return Object.freeze({baseBlockId:value.baseBlockId,mutations:value.mutations});
  }
  const {indexes,pages}=writer;
  // Stop at a previously stored immutable page. No recursion, even for
  // thousands of heavy single-stroke pages or a forked history.
  const pending:MutationTile[]=[];
  for(let page:MutationTile|null=value.prefix;page&&!indexes.has(page);page=page.prefix)pending.push(page);
  const encode=(page:MutationTile):StoredTile=>Object.freeze({baseBlockId:page.baseBlockId,mutations:page.prefix?
    Object.freeze({format:'tile-pages.v1' as const,prefix:indexes.get(page.prefix)!,count:page.count,tail:page.tail}):page.tail});
  while(pending.length){
    const page=pending.pop()!;
    indexes.set(page,pages.length);pages.push(Object.freeze({layerId,key,value:encode(page)}));
  }
  return encode(value);
}
// Only self-contained surfaces may be shared across different snapshots.
// Page numbers belong to a single writer.
type SerializedSurface={tiles:PersistedLayer['surface']['tiles'];ids:BlockId[]};
const serializedSurfaces=new WeakMap<RasterSurfaceManifest,SerializedSurface>();
function serializeRoot(root:DocumentRoot,blockIds:Set<BlockId>,writer?:PageWriter):PersistedRoot{
  const layers:PersistedLayer[]=[],seenSurfaces=new Set<string>(),entries=root.layers.entries();if(entries.length>MAX_LAYERS)throw new Error('too many layers');
  for(const [id,layer] of entries){if(seenSurfaces.has(layer.surface.descriptor.surfaceId))throw new Error('duplicate surface id');seenSurfaces.add(layer.surface.descriptor.surfaceId);
    // The block set and mutation page numbers belong to this snapshot.
    // Structured clone preserves shared references to unchanged layers and tiles.
    const prior=writer?.layers.get(layer);
    if(prior){layers.push(prior);continue;}
    let cached=serializedSurfaces.get(layer.surface)??writer?.surfaces.get(layer.surface);
    if(!cached){
      const ids:BlockId[]=[];
      let paged=false;
      const tiles=Object.freeze(layer.surface.tiles.entries().map(([key,value])=>{
        if(value.baseBlockId)ids.push(value.baseBlockId);
        if(value instanceof MutationTile&&value.prefix)paged=true;
        const saved=writer?.tiles.get(value);
        if(saved?.layerId===id&&saved.entry.key===key)return saved.entry;
        const entry=Object.freeze({key,value:storeTile(id,key,value,writer)});
        // A flattened legacy prefix spends the writer's byte allowance
        // once per occurrence in the serialized file, even with shared JS objects.
        if(!(value instanceof MutationTile&&value.prefix&&Array.isArray(entry.value.mutations)))
          writer?.tiles.set(value,{layerId:id,entry});
        return entry;
      }));
      cached={tiles,ids};
      if(paged)writer!.surfaces.set(layer.surface,cached);else serializedSurfaces.set(layer.surface,cached);
    }
    for(const id of cached.ids)blockIds.add(id);
    const tiles=cached.tiles;
    if(tiles.length>MAX_TILES_PER_ROOT)throw new Error('too many raster tiles');layers.push(Object.freeze({id,kind:'raster' as const,name:layer.name,visible:layer.visible,opacity:layer.opacity,locked:layer.locked,...(layer.baseColor?{baseColor:layer.baseColor}:{}),...(layer.implicitRaster?{implicitRaster:true}:{}),...(layer.colorTag?{colorTag:layer.colorTag}:{}),...(layer.positionLocked?{positionLocked:true}:{}),...(layer.contentLocked?{contentLocked:true}:{}),...(layer.alphaLocked?{alphaLocked:true}:{}),...(layer.clipSourceId?{clipSourceId:layer.clipSourceId}:{}),...(layer.vectorMask?{vectorMask:layer.vectorMask}:{}),...(layer.blend?{blend:layer.blend}:{}),...(layer.editable?{editable:layer.editable}:{}),...(layer.deformation?{deformation:layer.deformation}:{}),...(layer.fillInk?{fillInk:layer.fillInk}:{}),...(layer.lineRegions?{lineRegions:layer.lineRegions}:{}),...(layer.imageLink?{imageLink:layer.imageLink}:{}),
      surface:Object.freeze({descriptor:layer.surface.descriptor,tiles:Object.freeze(tiles)})}));
    writer?.layers.set(layer,layers.at(-1)!);
  }
  return Object.freeze({documentId:root.documentId,width:root.width,height:root.height,name:root.name,colorProfileId:root.colorProfileId,...root.metadata,
    rootLayerIds:Object.freeze([...root.rootLayerIds]),layers:Object.freeze(layers)});
}

function parseRevision(value:unknown,blocks:ReadonlyMap<BlockId,RasterBlockDescriptor>,operationKeys:Set<string>,pages:readonly LoadedPage[],layerCache:ReadCache):Revision<DocumentRoot>{
  const r=record(value,'revision'),id=uuid(r.id,'revision id') as RevisionId,parentIds=uuidArray(r.parentIds,'revision parent') as RevisionId[];
  const transactionId=r.transactionId===null?null:uuid(r.transactionId,'transaction id') as TransactionId,committedAt=integer(r.committedAt,'committedAt',0);
  let command:Command|null=null;if(r.command!==null){const c=record(r.command,'command');if(c.version!==2||c.kind!=='core.transaction.v2'||typeof c.label!=='string'||!c.label.trim())throw new Error('invalid command');
    if(!transactionId)throw new Error('command without transaction');if(!Array.isArray(c.operations)||c.operations.length>MAX_OPERATIONS_PER_REVISION)throw new Error('invalid operation list');
    const operations=c.operations.map((item,index)=>parseOperation(item,transactionId,index,operationKeys));command=Object.freeze({version:2 as const,kind:'core.transaction.v2' as const,label:c.label,operations:Object.freeze(operations)});}
  else if(transactionId!==null)throw new Error('transaction without command');
  let commitStamp:CommitStamp|null=null;if(r.commitStamp!==null){const s=record(r.commitStamp,'commit stamp'),writerEpochId=uuid(s.writerEpochId,'writer epoch') as WriterEpochId;
    if(typeof s.commitSequence!=='string'||!/^[1-9][0-9]*$/.test(s.commitSequence))throw new Error('invalid commit sequence');const commitSequence=BigInt(s.commitSequence);if(commitSequence>0xffffffffffffffffn)throw new Error('commit sequence overflow');commitStamp=Object.freeze({writerEpochId,commitSequence});}
  if(command&&!commitStamp)throw new Error('committed revision missing commit stamp');
  const root=parseRoot(r.root,blocks,pages,layerCache);
  return Object.freeze({id,parentIds:Object.freeze(parentIds),transactionId,root,command,commitStamp,committedAt});
}
function parseRoot(value:unknown,blocks:ReadonlyMap<BlockId,RasterBlockDescriptor>,pages:readonly LoadedPage[]=[],layerCache?:ReadCache):DocumentRoot{
  const r=record(value,'document root'),documentId=uuid(r.documentId,'document id') as DocumentId,width=dimension(r.width),height=dimension(r.height),name=text(r.name,'document name',1,4096),colorProfileId=text(r.colorProfileId,'color profile',1,4096);
  const createdAt=integer(r.createdAt,'createdAt',0),modifiedAt=integer(r.modifiedAt,'modifiedAt',createdAt);if(modifiedAt<createdAt)throw new Error('modifiedAt precedes createdAt');
  if(!Array.isArray(r.layers)||r.layers.length===0||r.layers.length>MAX_LAYERS)throw new Error('invalid layers');
  const layers=new Map<LayerId,LayerNode>(),surfaceIds=new Set<RasterSurfaceId>();
  for(const item of r.layers){
    let layer=layerCache?.layers.get(item);
    if(!layer){layer=parseLayer(item,blocks,pages,layerCache);layerCache?.layers.set(item,layer);}
    if(layers.has(layer.id))throw new Error('duplicate layer id');if(surfaceIds.has(layer.surface.descriptor.surfaceId))throw new Error('duplicate surface id');layers.set(layer.id,layer);surfaceIds.add(layer.surface.descriptor.surfaceId);}
  const rootLayerIds=uuidArray(r.rootLayerIds,'root layer') as LayerId[];if(rootLayerIds.length!==layers.size||new Set(rootLayerIds).size!==rootLayerIds.length)throw new Error('root layer order mismatch');for(const id of rootLayerIds)if(!layers.has(id))throw new Error('root layer missing');
  const creationBackground=r.creationBackground;
  if(creationBackground!==undefined&&creationBackground!=='white'&&creationBackground!=='transparent')
    throw Error('invalid creation background');
  const base=new DocumentRoot(documentId,width,height,name,colorProfileId,PagedMap.fromMap(layers),rootLayerIds,
    {createdAt,modifiedAt,...(creationBackground?{creationBackground}:{})});
  const grouped=r.layerGroups===undefined?base:base.withLayerGroups(parseLayerGroups(r.layerGroups));
  const composed=r.layerComps===undefined?grouped:grouped.withLayerComps(parseLayerComps(r.layerComps));
  const root=r.artworkGuides===undefined?composed:composed.withArtworkGuides(validateArtworkGuides(r.artworkGuides));
  if(r.author===undefined&&r.description===undefined&&r.dpi===undefined)return root;
  const info=parseDocumentInfo({name,author:r.author??'',description:r.description??'',dpi:r.dpi??null});
  const {author,description,dpi}=info;
  return new DocumentRoot(documentId,width,height,name,colorProfileId,root.layers,rootLayerIds,
    {...root.metadata,...(author?{author}:{}),...(description?{description}:{}),...(dpi===null?{}:{dpi})});
}
function parseLayerComps(value:unknown):readonly LayerComp[]{
  if(!Array.isArray(value)||value.length>MAX_LAYERS)throw new Error('invalid layer comps');
  const seen=new Set<LayerId>();
  return Object.freeze(value.map(item=>{
    const comp=record(item,'layer comp'),id=uuid(comp.id,'layer comp id') as LayerId;
    const {saveVisibility,saveOpacity,saveBlend}=comp;
    if(seen.has(id)||typeof saveVisibility!=='boolean'||typeof saveOpacity!=='boolean'||(saveBlend!==undefined&&typeof saveBlend!=='boolean')||(!saveVisibility&&!saveOpacity&&!saveBlend)||!Array.isArray(comp.layers)||comp.layers.length>MAX_LAYERS||!Array.isArray(comp.groups)||comp.groups.length>MAX_LAYERS)throw new Error('invalid layer comp');
    seen.add(id);
    const layers=comp.layers.map(value=>{
      const state=record(value,'layer comp state'),layerId=uuid(state.id,'layer comp layer id') as LayerId;
      const {visible,opacity,blend}=state;
      if((saveVisibility?typeof visible!=='boolean':visible!==undefined)||(saveOpacity?(typeof opacity!=='number'||!Number.isFinite(opacity)||opacity<0||opacity>1):opacity!==undefined))throw new Error('invalid layer comp state');
      if(saveBlend?(blend===undefined):blend!==undefined)throw new Error('invalid layer comp blend');
      return Object.freeze({id:layerId,...(typeof visible==='boolean'?{visible}:{}),...(typeof opacity==='number'?{opacity}:{}),...(saveBlend?{blend:validateLayerBlend(blend)}:{})});
    });
    const groups=comp.groups.map(value=>{
      const group=record(value,'layer comp group');
      if(typeof group.visible!=='boolean'||!saveVisibility)throw new Error('invalid comp group visibility');
      return Object.freeze({id:uuid(group.id,'layer comp group id') as LayerId,visible:group.visible});
    });
    return Object.freeze({id,name:text(comp.name,'layer comp name',1,4096),saveVisibility,saveOpacity,...(saveBlend?{saveBlend:true}:{}),layers:Object.freeze(layers),groups:Object.freeze(groups)});
  }));
}
function parseClipSource(value:unknown):LayerId|null{
  return value===undefined||value===null?null:uuid(value,'clipping source') as LayerId;
}
function parseOptionalLayerLock(value:unknown):boolean{
  if(value===undefined)return false;
  if(typeof value!=='boolean')throw new Error('invalid layer lock');
  return value;
}
function parseLayerGroups(value:unknown):readonly LayerGroup[]{
  if(value===undefined)return EMPTY_LAYER_GROUPS;
  if(!Array.isArray(value)||value.length>MAX_LAYERS)throw new Error('invalid layer groups');
  return Object.freeze(value.map(item=>{
    const group=record(item,'layer group');
    if(group.compositing!==undefined&&group.compositing!=='pass-through'&&group.compositing!=='isolated')throw Error('invalid layer group compositing');
    if(typeof group.visible!=='boolean'||typeof group.locked!=='boolean')throw new Error('invalid layer group state');
    return Object.freeze({id:uuid(group.id,'layer group id') as LayerId,name:text(group.name,'group name',1,4096),
      members:Object.freeze(uuidArray(group.members,'group layer') as LayerId[]),visible:group.visible,locked:group.locked,...(group.compositing?{compositing:group.compositing}:{})});
  }));
}
function parseLayer(value:unknown,blocks:ReadonlyMap<BlockId,RasterBlockDescriptor>,pages:readonly LoadedPage[],cache?:ReadCache):LayerNode{
  const r=record(value,'layer'),id=uuid(r.id,'layer id') as LayerId;if(r.kind!=='raster')throw new Error('unsupported layer kind');const name=text(r.name,'layer name',1,4096);
  if(typeof r.visible!=='boolean'||typeof r.locked!=='boolean'||typeof r.opacity!=='number'||!Number.isFinite(r.opacity)||r.opacity<0||r.opacity>1)throw new Error('invalid layer state');
  if(r.baseColor!==undefined&&r.baseColor!=='white')throw new Error('invalid layer base color');
  const colorTag=parseLayerColorTag(r.colorTag),positionLocked=parseOptionalLayerLock(r.positionLocked),contentLocked=parseOptionalLayerLock(r.contentLocked),alphaLocked=parseOptionalLayerLock(r.alphaLocked),clipSourceId=parseClipSource(r.clipSourceId),vectorMask=validateLayerMask(r.vectorMask),blend=validateLayerBlend(r.blend),editable=validateEditableArtwork(r.editable),deformation=validateLayerDeformation(r.deformation),lineRegions=validateLineRegions(r.lineRegions),imageLink=validateLayerImageLink(r.imageLink);
  const s=record(r.surface,'surface'),descriptor=parseSurfaceDescriptor(s.descriptor);if(!Array.isArray(s.tiles)||s.tiles.length>MAX_TILES_PER_ROOT)throw new Error('invalid surface tiles');
  // A JSON round trip loses the original shared references. Reuse unchanged
  // immutable tile pages only after matching their complete validated data.
  // The previous layer is a hint, never an implicit source of missing tiles.
  const priorSurface=cache?.surfaces.get(id),previous=priorSurface?.surface;
  const base=previous&&previous.tiles.size<=s.tiles.length*2?previous.tiles:PagedMap.empty<TileKey,RasterTileValue>();
  // Merged strokes normally replace a few entries in an otherwise identical
  // table. Verify the positions before skipping entries by object identity.
  // Reorders, appends and deletes still take the full duplicate/removal path.
  const items=s.tiles;
  let aligned=priorSurface?.items.length===items.length?priorSurface.items:undefined;
  if(aligned){
    for(let i=0;i<items.length;i++){
      if(items[i]===aligned[i])continue;
      const match=cache?.tiles.get(aligned[i] as object);
      if(match?.layerId!==id||match.key!==items[i]?.key){aligned=undefined;break;}
    }
  }
  const edit=base.edit(),keys=aligned?undefined:new Set<string>();
  let additions=0;
  for(let i=0;i<items.length;i++){
    const item=items[i];
    if(aligned&&item===aligned[i])continue;
    const cached=cache?.tiles.get(item);
    const hit=cached?.layerId===id?cached:undefined;
    const key=hit?.key??text(record(item,'tile').key,'tile key',1,64);
    if(keys?.has(key))throw new Error('duplicate tile key');
    keys?.add(key);
    const prior=base.get(key);
    if(!prior&&!hit)parseTileKey(key);
    const value=hit?.value??parseTileValue(item.value,blocks,pages,id,key,prior);
    if(value===prior)continue;
    if(!hit)cache?.tiles.set(item,{layerId:id,key,value});
    if(!prior)additions++;
    if(!hit)cache?.checkTile(value);
    edit.set(key,value);
  }
  if(keys&&base.size+additions!==keys.size)for(const key of base.keys())if(!keys.has(key))edit.delete(key);
  const tiles=edit.commit();
  const surface=previous?.tiles===tiles&&previous.descriptor.surfaceId===descriptor.surfaceId&&
    previous.descriptor.sampleEncoding===descriptor.sampleEncoding&&previous.descriptor.workingColorSpaceRef===descriptor.workingColorSpaceRef
    ?previous:new RasterSurfaceManifest(descriptor,tiles);
  cache?.surfaces.set(id,{surface,items});
  return Object.freeze({id,kind:'raster' as const,name,visible:r.visible,opacity:r.opacity,locked:r.locked,...(r.implicitRaster===true?{implicitRaster:true}:{}),...(positionLocked?{positionLocked}:{}),...(contentLocked?{contentLocked}:{}),...(alphaLocked?{alphaLocked}:{}),...(clipSourceId?{clipSourceId}:{}),...(vectorMask?{vectorMask}:{}),...(blend?{blend}:{}),...(editable?{editable}:{}),...(deformation?{deformation}:{}),...(r.fillInk?{fillInk:readInk(r.fillInk)}:{}),...(lineRegions?{lineRegions}:{}),...(imageLink?{imageLink}:{}),...(colorTag?{colorTag}:{}),...(r.baseColor==='white'?{baseColor:'white' as const}:{}),surface});
}
function parseSurfaceDescriptor(value:unknown):RasterSurfaceDescriptor{
  const d=record(value,'surface descriptor'),surfaceId=uuid(d.surfaceId,'surface id') as RasterSurfaceId,sampleEncoding=d.sampleEncoding;
  if(d.rasterSchemaVersion!==2||d.tileGridVersion!=='tile256.v2'||d.channelModel!=='RGBA'||d.alphaMode!=='straight'||d.sparseDefault!=='transparent-black'||!SAMPLE_ENCODINGS.has(sampleEncoding as RasterSampleEncoding))throw new Error('unsupported raster descriptor');
  const workingColorSpaceRef=text(d.workingColorSpaceRef,'working color space',1,4096);return Object.freeze({surfaceId,rasterSchemaVersion:2 as const,tileGridVersion:'tile256.v2' as const,channelModel:'RGBA' as const,sampleEncoding:sampleEncoding as RasterSampleEncoding,alphaMode:'straight' as const,workingColorSpaceRef,sparseDefault:'transparent-black' as const});
}
function readMutationPages(raw:unknown,blocks:ReadonlyMap<BlockId,RasterBlockDescriptor>){
  const pages:LoadedPage[]=[];
  if(raw===undefined)return pages;
  if(!Array.isArray(raw)||raw.length>MAX_TILES_PER_ROOT*2)throw new Error('invalid mutation pages');
  for(const entry of raw){
    const page=record(entry,'mutation page'),layerId=uuid(page.layerId,'layer id'),key=text(page.key,'tile key',1,64);
    parseTileKey(key);
    // Only earlier entries may be referenced. This also rejects cycles.
    const value=parseTileValue(page.value,blocks,pages,layerId,key);
    if(!(value instanceof MutationTile))throw new Error('empty mutation page');
    pages.push({layerId,key,value});
  }
  return pages;
}
function matchesMutation(value:unknown,prior:RasterMutationRef):boolean{
  const m=record(value,'mutation'),key=record(m.operationKey,'operation key'),bounds=record(m.bounds,'bounds');
  if(m.workUnits!==prior.workUnits||key.transactionId!==prior.operationKey.transactionId||
    key.operationOrdinal!==prior.operationKey.operationOrdinal||
    bounds.x0!==prior.bounds.x0||bounds.y0!==prior.bounds.y0||bounds.x1!==prior.bounds.x1||bounds.y1!==prior.bounds.y1||
    !Array.isArray(m.commandIndices)||m.commandIndices.length!==prior.commandIndices.length)return false;
  for(let i=0;i<m.commandIndices.length;i++)if(m.commandIndices[i]!==prior.commandIndices[i])return false;
  return true;
}
function parseTileValue(value:unknown,blocks:ReadonlyMap<BlockId,RasterBlockDescriptor>,pages:readonly LoadedPage[],layerId:string,key:string,prior?:RasterTileValue):RasterTileValue{
  const r=record(value,'tile value');let baseBlockId:BlockId|null=null;if(r.baseBlockId!==null){baseBlockId=uuid(r.baseBlockId,'base block') as BlockId;if(!blocks.has(baseBlockId))throw new Error('tile block dependency missing');}
  let prefix:MutationTile|null=null,items=r.mutations;
  if(!Array.isArray(items)){
    const ref=record(items,'mutation reference'),parent=pages[integer(ref.prefix,'mutation prefix',0)];
    if(ref.format!=='tile-pages.v1'||!parent||parent.layerId!==layerId||parent.key!==key||
        parent.value.baseBlockId!==baseBlockId||!Array.isArray(ref.tail)||!ref.tail.length||
        parent.value.count+ref.tail.length!==ref.count)throw new Error('invalid mutation prefix');
    prefix=parent.value;items=ref.tail;
  }
  if(!Array.isArray(items)||items.length>MAX_MUTATION_REFS_PER_TILE)throw new Error('invalid tile mutations');
  const previous=prior instanceof MutationTile?prior.tail:prior?.mutations;
  let same=prior!==undefined&&prior.baseBlockId===baseBlockId&&
    (prior instanceof MutationTile?prior.prefix:null)===prefix&&previous?.length===items.length;
  let work=0;
  const mutations:RasterMutationRef[]=[];
  for(let index=0;index<items.length;index++){
    const existing=previous?.[index],item=items[index];
    if(existing&&matchesMutation(item,existing)){
      work+=existing.workUnits;
      if(!same)mutations.push(existing);
      continue;
    }
    if(same)for(let j=0;j<index;j++)mutations.push(previous![j]!);
    same=false;
    const m=record(item,'mutation'),operationKey=parseOperationKey(m.operationKey),bounds=parseBounds(m.bounds),workUnits=integer(m.workUnits,'workUnits',1);
    work+=workUnits;
    if(!Array.isArray(m.commandIndices)||m.commandIndices.length>1_000_000)throw new Error('invalid command indices');
    const commandIndices=m.commandIndices.map(x=>integer(x,'command index',0));
    mutations.push(Object.freeze({operationKey,bounds,workUnits,commandIndices:Object.freeze(commandIndices)}));
  }
  if(same)return prior!;
  if(!mutations.length)return Object.freeze({baseBlockId,mutations:Object.freeze([])});
  return new MutationTile(baseBlockId,prefix,Object.freeze(mutations),work);
}
function parseOperation(value:unknown,transactionId:TransactionId,index:number,operationKeys:Set<string>):SemanticOperation{
  const o=record(value,'operation'),key=parseOperationKey(o.key);if(key.transactionId!==transactionId||key.operationOrdinal!==index)throw new Error('operation key ordering mismatch');const encodedKey=operationKeyText(key);if(operationKeys.has(encodedKey))throw new Error('duplicate operation key');operationKeys.add(encodedKey);
  const kind=text(o.kind,'operation kind',1,256);if(!KNOWN_OPERATION_KINDS.has(kind))throw new Error('unsupported required operation kind');const schemaVersion=integer(o.schemaVersion,'operation schema',1);
  const targetEntityIds=uuidArray(o.targetEntityIds,'target entity') as LayerId[],resourceRefs=uuidArray(o.resourceRefs,'resource') as ResourceId[],sourceRevisionIds=uuidArray(o.sourceRevisionIds,'source revision') as RevisionId[];
  const algorithmVersionRefs=textArray(o.algorithmVersionRefs,'algorithm version',512,4096),selectionSnapshotRefs=textArray(o.selectionSnapshotRefs,'selection snapshot',512,4096),resultValueRefs=textArray(o.resultValueRefs,'result value',1_000_000,4096);
  const parameters=record(o.parameters,'operation parameters');if(!Array.isArray(o.dirtyFootprint)||o.dirtyFootprint.length>1_000_000)throw new Error('invalid dirty footprint');
  const dirtyFootprint=o.dirtyFootprint.map(item=>{const f=record(item,'dirty footprint'),layerId=uuid(f.layerId,'dirty layer') as LayerId,tileX=tileCoord(f.tileX),tileY=tileCoord(f.tileY),bounds=parseBounds(f.bounds);return Object.freeze({layerId,tileX,tileY,bounds});});
  return Object.freeze({key,kind,schemaVersion,targetEntityIds:Object.freeze(targetEntityIds),parameters:Object.freeze(parameters),algorithmVersionRefs:Object.freeze(algorithmVersionRefs),resourceRefs:Object.freeze(resourceRefs),sourceRevisionIds:Object.freeze(sourceRevisionIds),selectionSnapshotRefs:Object.freeze(selectionSnapshotRefs),resultValueRefs:Object.freeze(resultValueRefs),dirtyFootprint:Object.freeze(dirtyFootprint)});
}
function parseOperationKey(value:unknown):OperationKey{const k=record(value,'operation key'),transactionId=uuid(k.transactionId,'operation transaction') as TransactionId,operationOrdinal=integer(k.operationOrdinal,'operation ordinal',0);if(operationOrdinal>0xffffffff)throw new Error('operation ordinal overflow');return Object.freeze({transactionId,operationOrdinal});}
function parseBlockDescriptor(value:unknown):RasterBlockDescriptor{const d=record(value,'block descriptor'),sampleEncoding=d.sampleEncoding;if(!SAMPLE_ENCODINGS.has(sampleEncoding as RasterSampleEncoding))throw new Error('unsupported block encoding');return Object.freeze({sampleEncoding:sampleEncoding as RasterSampleEncoding,bounds:parseBounds(d.bounds)});}
function parseBounds(value:unknown){const b=record(value,'bounds'),x0=integer(b.x0,'x0',0),y0=integer(b.y0,'y0',0),x1=integer(b.x1,'x1',0),y1=integer(b.y1,'y1',0);if(x1>x0&&y1>y0&&x1<=256&&y1<=256)return Object.freeze({x0,y0,x1,y1});throw new Error('invalid bounds');}
function record(value:unknown,name:string):Record<string,unknown>{if(!value||typeof value!=='object'||Array.isArray(value))throw new Error('invalid '+name);return value as Record<string,unknown>;}
function uuid(value:unknown,name:string){const s=text(value,name,1,64);if(!UUID_V4.test(s))throw new Error('invalid '+name);return s;}
function uuidArray(value:unknown,name:string){if(!Array.isArray(value)||value.length>1_000_000)throw new Error('invalid '+name+' list');return value.map(x=>uuid(x,name));}
function text(value:unknown,name:string,min:number,max:number){if(typeof value!=='string'||value.length<min||value.length>max||/[\u0000-\u001f]/.test(value))throw new Error('invalid '+name);return value;}
function textArray(value:unknown,name:string,maxItems:number,maxText:number){if(!Array.isArray(value)||value.length>maxItems)throw new Error('invalid '+name+' list');return value.map(x=>text(x,name,1,maxText));}
function integer(value:unknown,name:string,min:number){if(typeof value!=='number'||!Number.isSafeInteger(value)||value<min)throw new Error('invalid '+name);return value;}
function dimension(value:unknown){const n=integer(value,'dimension',1);if(n>MAX_DIMENSION)throw new Error('dimension too large');return n;}
function tileCoord(value:unknown){const n=integer(value,'tile coordinate',-2147483648);if(n>2147483647)throw new Error('invalid tile coordinate');return n;}


export type PersistedPersistenceHandoff=Readonly<{
  schemaVersion:2;writerEpochId:string;commitSequence:string;transactionId:string;parentRevisionIds:readonly string[];resultRevisionId:string;
  documentId:string;semanticOperationRefs:readonly Readonly<{transactionId:string;operationOrdinal:number}>[];requiredBlockIds:readonly string[];
  requiredResourceIds:readonly string[];requiredAlgorithmVersionRefs:readonly string[];
}>;
export type RecoveryTileChange=Readonly<
  {mode:'append-mutation';layerId:string;key:string;mutation:RasterMutationRef}|
  {mode:'set-block';layerId:string;key:string;blockId:string}
>;
export type RecoveryLayerState=Readonly<{id:string;name:string;visible:boolean;opacity:number;locked:boolean;implicitRaster?:boolean;colorTag?:LayerNode['colorTag'];positionLocked?:boolean;contentLocked?:boolean;alphaLocked?:boolean;clipSourceId?:LayerId|null;vectorMask?:LayerMask|null;blend?:LayerBlend|null;editable?:EditableArtwork|null;deformation?:LayerDeformation|null;fillInk?:FillInk|null;lineRegions?:LineRegions|null;imageLink?:LayerImageLink|null;surfaceDescriptor:RasterSurfaceDescriptor}>;
export type CoreRecoveryPacketV1=Readonly<{
  schema:'illustro.core.recovery-packet';schemaVersion:1;handoff:PersistedPersistenceHandoff;
  revision:Readonly<{id:string;parentIds:readonly string[];transactionId:string;command:Command;commitStamp:Readonly<{writerEpochId:string;commitSequence:string}>;committedAt:number}>;
  modifiedAt:number;layerStates:readonly RecoveryLayerState[];rootLayerIds:readonly string[]|null;tileChanges:readonly RecoveryTileChange[];blocks:readonly PersistedBlockDescriptor[];
  /** M08: complete rebased document root for a dimension-changing transaction. */
  replacementRoot?:PersistedRoot|null;
  layerGroups?:readonly LayerGroup[];
  layerComps?:readonly LayerComp[];
}>;

export function captureCoreRecoveryPacket(revision:Revision<DocumentRoot>,store:CanonicalTileStore,handoff:PersistenceHandoff):CoreRecoveryPacketV1{
  if(revision.id!==handoff.resultRevisionId||!revision.command||!revision.commitStamp)throw new Error('recovery revision missing');
  if(revision.commitStamp.writerEpochId!==handoff.commitStamp.writerEpochId||revision.commitStamp.commitSequence!==handoff.commitStamp.commitSequence)throw new Error('recovery handoff stamp mismatch');
  if(revision.parentIds.length!==handoff.parentRevisionIds.length||revision.parentIds.some((id,i)=>id!==handoff.parentRevisionIds[i]))throw new Error('recovery parent mismatch');
  const layerStates:RecoveryLayerState[]=[],layerStateIds=new Set<string>(),tileChanges:RecoveryTileChange[]=[];let structural=false,geometry=false;
  for(const operation of revision.command.operations){
    if(operation.kind==='document.crop'||operation.kind==='document.canvas-resize'||operation.kind==='document.image-resize'){
      geometry=true;continue;
    }
    if(operation.kind==='document.info'||operation.kind==='document.guides'||operation.kind==='layer.comps'||operation.kind==='document.pin-revision'||operation.kind==='document.history-restore')continue;
    if(operation.kind==='layer.groups'||operation.kind==='layer.delete'){structural=true;continue;}
    if(operation.kind==='layer.reorder'){structural=true;continue;}
    const layerId=operation.targetEntityIds[0];if(!layerId)throw new Error('recovery operation target missing');const layer=revision.root.getLayer(layerId);
    if(operation.kind==='layer.metadata'||operation.kind==='layer.add-raster'){
      if(!layerStateIds.has(layerId)){layerStateIds.add(layerId);layerStates.push(Object.freeze({id:layer.id,name:layer.name,visible:layer.visible,opacity:layer.opacity,locked:layer.locked,implicitRaster:layer.implicitRaster??false,colorTag:layer.colorTag??null,positionLocked:layer.positionLocked??false,contentLocked:layer.contentLocked??false,alphaLocked:layer.alphaLocked??false,clipSourceId:layer.clipSourceId??null,vectorMask:layer.vectorMask??null,blend:layer.blend??null,editable:layer.editable??null,deformation:layer.deformation??null,fillInk:layer.fillInk??null,lineRegions:layer.lineRegions??null,imageLink:layer.imageLink??null,surfaceDescriptor:layer.surface.descriptor}));}
      if(operation.kind==='layer.add-raster')structural=true;
    }else if(operation.kind==='brush.stroke'){
      for(const footprint of operation.dirtyFootprint){const key=`${footprint.tileX},${footprint.tileY}`,value=layer.surface.tiles.get(key);if(!value)throw new Error('recovery brush tile missing');
        const mutation=findTileMutation(value,operation.key);if(!mutation)throw new Error('recovery brush mutation missing');
        tileChanges.push(Object.freeze({mode:'append-mutation' as const,layerId,key,mutation}));}
    }else if(operation.kind==='raster.strict-delta'||operation.kind==='layer.snapshot'){
      for(const footprint of operation.dirtyFootprint){const key=`${footprint.tileX},${footprint.tileY}`,value=layer.surface.tiles.get(key);if(!value?.baseBlockId||value.mutations.some(mutation=>mutation.operationKey.transactionId!==operation.key.transactionId||
          mutation.operationKey.operationOrdinal<=operation.key.operationOrdinal))throw new Error('recovery strict block missing');
        tileChanges.push(Object.freeze({mode:'set-block' as const,layerId,key,blockId:value.baseBlockId}));}
    }else throw new Error('unsupported recovery operation');
  }
  // Dimension changes replace entire layer tile maps. Ordinary deltas cannot
  // describe erased old tiles or new document dimensions: persist the new root.
  const geometryBlocks=new Set<BlockId>(),replacementRoot=geometry?serializeRoot(revision.root,geometryBlocks):null;
  if(geometry){
    const protectedIds=new Set(handoff.requiredBlockIds);
    for(const id of geometryBlocks)if(!protectedIds.has(id))throw new Error('geometry recovery dependency missing');
  }
  const blocks=Object.freeze(handoff.requiredBlockIds.map(id=>Object.freeze({id,descriptor:store.descriptor(id)})));
  const persistedHandoff:PersistedPersistenceHandoff=Object.freeze({schemaVersion:2 as const,writerEpochId:handoff.commitStamp.writerEpochId,commitSequence:handoff.commitStamp.commitSequence.toString(),
    transactionId:handoff.transactionId,parentRevisionIds:Object.freeze([...handoff.parentRevisionIds]),resultRevisionId:handoff.resultRevisionId,documentId:handoff.documentRootRef.documentId,
    semanticOperationRefs:Object.freeze(handoff.semanticOperationRefs.map(key=>Object.freeze({transactionId:key.transactionId,operationOrdinal:key.operationOrdinal}))),requiredBlockIds:Object.freeze([...handoff.requiredBlockIds]),
    requiredResourceIds:Object.freeze([...handoff.requiredResourceIds]),requiredAlgorithmVersionRefs:Object.freeze([...handoff.requiredAlgorithmVersionRefs])});
  return Object.freeze({schema:'illustro.core.recovery-packet' as const,schemaVersion:1 as const,handoff:persistedHandoff,
    revision:Object.freeze({id:revision.id,parentIds:Object.freeze([...revision.parentIds]),transactionId:revision.transactionId!,command:revision.command,
      commitStamp:Object.freeze({writerEpochId:revision.commitStamp.writerEpochId,commitSequence:revision.commitStamp.commitSequence.toString()}),committedAt:revision.committedAt}),
    modifiedAt:revision.root.metadata.modifiedAt,layerStates:Object.freeze(layerStates),rootLayerIds:structural?Object.freeze([...revision.root.rootLayerIds]):null,tileChanges:Object.freeze(tileChanges),blocks,replacementRoot,...(revision.command.operations.some(op=>(op.kind==='layer.groups'||op.kind==='layer.delete'))?{layerGroups:revision.root.layerGroups}:{}),...(revision.command.operations.some(op=>op.kind==='layer.comps')?{layerComps:revision.root.layerComps}:{})});
}

export function mergeCoreRecovery(baseValue:unknown,packetValues:readonly unknown[],headRevisionId?:string):CorePersistenceSnapshotV1{
  const merger=createCoreRecoveryMerger(baseValue);
  for(const packet of packetValues)merger.append(packet);
  return merger.finish(headRevisionId);
}

// Recovery logs can span thousands of strokes. Only the current decoded
// batch needs to stay alive alongside the merged history.
export function createCoreRecoveryMerger(baseValue:unknown){
  const base=record(baseValue,'recovery base') as unknown as CorePersistenceSnapshotV1;if(base.schema!=='illustro.core.snapshot'||base.schemaVersion!==1||!Array.isArray(base.revisions)||!Array.isArray(base.blocks))throw new Error('invalid recovery base');
  const revisions:PersistedRevision[]=[...base.revisions],revisionMap=new Map<string,PersistedRevision>(revisions.map(item=>[item.id,item])),blocks:PersistedBlockDescriptor[]=[...base.blocks],blockIds=new Set(blocks.map(item=>item.id));
  if(base.mutationPages!==undefined&&!Array.isArray(base.mutationPages))throw new Error('invalid mutation pages');
  const pages:StoredPage[]=[...(base.mutationPages??[])],writer:RecoveryPages={pages,work:new WeakMap(),sealedTiles:new WeakSet()};
  let latest=base.snapshotRevisionId,lastSequence=0n,epoch:string|null=null;
  const completedEpochs=new Set<string>();
  let finished=false;
  function hasRevision(id:string){
    if(finished)throw new Error('recovery merge already finished');
    return revisionMap.has(id);
  }
  // A reopened document starts a new writer at sequence 1. Only an explicit
  // session boundary may reset the sequence; keep all prior roots and pages.
  function nextEpoch(){
    if(finished)throw new Error('recovery merge already finished');
    if(epoch!==null)completedEpochs.add(epoch);
    epoch=null;lastSequence=0n;
  }
  function append(packetValue:unknown){
    if(finished)throw new Error('recovery merge already finished');
    const packet=parseRecoveryPacket(packetValue),seq=BigInt(packet.handoff.commitSequence);
    if(epoch!==null&&epoch!==packet.handoff.writerEpochId)throw new Error('mixed recovery writer epochs');
    if(epoch===null&&completedEpochs.has(packet.handoff.writerEpochId))throw new Error('repeated recovery writer epoch');
    if(seq!==lastSequence+1n)throw new Error('recovery packet sequence gap');
    if(revisionMap.has(packet.revision.id))throw new Error('duplicate recovery revision');
    const parentId=packet.revision.parentIds[0];if(!parentId)throw new Error('recovery revision parent missing');const parent=revisionMap.get(parentId);if(!parent)throw new Error('recovery parent unavailable');
    const restore=packet.revision.command.operations.find(operation=>operation.kind==='document.history-restore');
    const restored=restore&&revisionMap.get(restore.sourceRevisionIds[0]??'');
    if(restore&&(!restored||packet.revision.command.operations.length!==1||restored.root.documentId!==parent.root.documentId))throw new Error('history restore source unavailable');
    if(packet.handoff.documentId!==parent.root.documentId)throw new Error('recovery document identity mismatch');
    const pageCount=pages.length;
    let root:PersistedRoot;
    try{root=restored?Object.freeze({...restored.root,modifiedAt:packet.modifiedAt}):applyRootDelta(parent.root,packet,writer);}
    catch(error){pages.length=pageCount;throw error;}
    const revision=Object.freeze({...packet.revision,root});
    revisions.push(revision);revisionMap.set(packet.revision.id,revision);
    for(const block of packet.blocks){if(blockIds.has(block.id))continue;blockIds.add(block.id);blocks.push(block);}
    latest=packet.revision.id;lastSequence=seq;epoch=packet.handoff.writerEpochId;
  }
  function finish(headRevisionId?:string,redoIds?:readonly string[]):CorePersistenceSnapshotV1{
    if(finished)throw new Error('recovery merge already finished');
    const selectedHead=headRevisionId&&revisionMap.has(headRevisionId)?headRevisionId:latest;
    if(redoIds!==undefined&&(!Array.isArray(redoIds)||redoIds.length>revisions.length||
        (headRevisionId!==undefined&&selectedHead!==headRevisionId)||redoIds.some(id=>!revisionMap.has(id))))
      throw new Error('invalid recovery redo history');
    // Passing [] clears the base redo stack, even if navigation was the only
    // change. parseCoreSnapshot verifies the complete continuation on restore.
    const redo=redoIds!==undefined?(redoIds.length?Object.freeze([...redoIds]):undefined):
      revisions.length===base.revisions.length&&selectedHead===base.snapshotRevisionId?base.redoIds:undefined;
    finished=true;
    revisionMap.clear();blockIds.clear();
    return Object.freeze({schema:'illustro.core.snapshot' as const,schemaVersion:1 as const,snapshotRevisionId:selectedHead,
      ...(redo!==undefined?{redoIds:redo}:{}),
      revisions:Object.freeze(revisions),blocks:Object.freeze(blocks),...(pages.length?{mutationPages:Object.freeze(pages)}:{})});
  }
  return {append,nextEpoch,hasRevision,finish};
}

function parseRecoveryPacket(value:unknown):CoreRecoveryPacketV1{
  const p=record(value,'recovery packet');if(p.schema!=='illustro.core.recovery-packet'||p.schemaVersion!==1)throw new Error('unsupported recovery packet');const h=record(p.handoff,'recovery handoff');
  if(h.schemaVersion!==2)throw new Error('unsupported recovery handoff');const writerEpochId=uuid(h.writerEpochId,'writer epoch'),commitSequence=text(h.commitSequence,'commit sequence',1,32);if(!/^[1-9][0-9]*$/.test(commitSequence))throw new Error('invalid recovery commit sequence');
  const transactionId=uuid(h.transactionId,'transaction id'),resultRevisionId=uuid(h.resultRevisionId,'result revision'),documentId=uuid(h.documentId,'document id'),parentRevisionIds=uuidArray(h.parentRevisionIds,'parent revision');
  if(!Array.isArray(h.requiredBlockIds)||!Array.isArray(h.requiredResourceIds)||!Array.isArray(h.requiredAlgorithmVersionRefs)||!Array.isArray(h.semanticOperationRefs))throw new Error('invalid recovery dependency list');
  const requiredBlockIds=h.requiredBlockIds.map(x=>uuid(x,'required block')),requiredResourceIds=h.requiredResourceIds.map(x=>uuid(x,'required resource')),requiredAlgorithmVersionRefs=h.requiredAlgorithmVersionRefs.map(x=>text(x,'required algorithm',1,4096));
  const semanticOperationRefs=h.semanticOperationRefs.map(x=>{const k=parseOperationKey(x);return Object.freeze({transactionId:k.transactionId,operationOrdinal:k.operationOrdinal});});
  const revision=record(p.revision,'recovery revision');if(uuid(revision.id,'revision id')!==resultRevisionId||revision.transactionId!==transactionId)throw new Error('recovery revision identity mismatch');
  const revisionParentIds=uuidArray(revision.parentIds,'revision parent');if(revisionParentIds.length!==parentRevisionIds.length||revisionParentIds.some((id,i)=>id!==parentRevisionIds[i]))throw new Error('recovery parent mismatch');
  const stamp=record(revision.commitStamp,'recovery commit stamp');if(stamp.writerEpochId!==writerEpochId||stamp.commitSequence!==commitSequence)throw new Error('recovery stamp mismatch');
  const committedAt=integer(revision.committedAt,'committedAt',0),command=revision.command as Command;if(!command||command.version!==2||command.kind!=='core.transaction.v2')throw new Error('invalid recovery command');
  const modifiedAt=integer(p.modifiedAt,'modifiedAt',0);if(!Array.isArray(p.layerStates)||!Array.isArray(p.tileChanges)||!Array.isArray(p.blocks))throw new Error('invalid recovery delta');
  const layerStates=p.layerStates.map(x=>{const s=record(x,'recovery layer state'),id=uuid(s.id,'layer id'),name=text(s.name,'layer name',1,4096);if(typeof s.visible!=='boolean'||typeof s.locked!=='boolean'||typeof s.opacity!=='number'||s.opacity<0||s.opacity>1)throw new Error('invalid recovery layer state');return Object.freeze({id,name,visible:s.visible,opacity:s.opacity,locked:s.locked,...(s.implicitRaster!==undefined?{implicitRaster:parseOptionalLayerLock(s.implicitRaster)}:{}),...(s.contentLocked!==undefined?{contentLocked:parseOptionalLayerLock(s.contentLocked)}:{}),...(s.positionLocked!==undefined?{positionLocked:parseOptionalLayerLock(s.positionLocked)}:{}),...(s.alphaLocked!==undefined?{alphaLocked:parseOptionalLayerLock(s.alphaLocked)}:{}),...(s.clipSourceId!==undefined?{clipSourceId:parseClipSource(s.clipSourceId)}:{}),...(s.blend!==undefined?{blend:validateLayerBlend(s.blend)}:{}),...(s.editable!==undefined?{editable:validateEditableArtwork(s.editable)}:{}),...(s.deformation!==undefined?{deformation:validateLayerDeformation(s.deformation)}:{}),...(s.fillInk!==undefined?{fillInk:readInk(s.fillInk)}:{}),...(s.lineRegions!==undefined?{lineRegions:validateLineRegions(s.lineRegions)}:{}),...(s.imageLink!==undefined?{imageLink:validateLayerImageLink(s.imageLink)}:{}),...(s.vectorMask!==undefined?{vectorMask:validateLayerMask(s.vectorMask)}:{}),...(s.colorTag!==undefined?{colorTag:parseLayerColorTag(s.colorTag)}:{}),surfaceDescriptor:parseSurfaceDescriptor(s.surfaceDescriptor)});});
  const rootLayerIds=p.rootLayerIds===null?null:Object.freeze(uuidArray(p.rootLayerIds,'root layer'));
  const tileChanges=p.tileChanges.map(x=>{const t=record(x,'recovery tile change'),layerId=uuid(t.layerId,'layer id'),key=text(t.key,'tile key',1,64);parseTileKey(key as TileKey);
    if(t.mode==='set-block')return Object.freeze({mode:'set-block' as const,layerId,key,blockId:uuid(t.blockId,'block id')});if(t.mode==='append-mutation'){const m=record(t.mutation,'mutation'),mutation:Object=Object.freeze({operationKey:parseOperationKey(m.operationKey),bounds:parseBounds(m.bounds),workUnits:integer(m.workUnits,'workUnits',1),commandIndices:Object.freeze(Array.isArray(m.commandIndices)?m.commandIndices.map(i=>integer(i,'command index',0)):(()=>{throw new Error('invalid command indices')})())});return Object.freeze({mode:'append-mutation' as const,layerId,key,mutation:mutation as RasterMutationRef});}throw new Error('invalid recovery tile change');});
  const packetBlocks=p.blocks.map(x=>{const b=record(x,'recovery block'),id=uuid(b.id,'block id'),descriptor=parseBlockDescriptor(b.descriptor);return Object.freeze({id,descriptor});});
  const handoff=Object.freeze({schemaVersion:2 as const,writerEpochId,commitSequence,transactionId,parentRevisionIds:Object.freeze(parentRevisionIds),resultRevisionId,documentId,semanticOperationRefs:Object.freeze(semanticOperationRefs),requiredBlockIds:Object.freeze(requiredBlockIds),requiredResourceIds:Object.freeze(requiredResourceIds),requiredAlgorithmVersionRefs:Object.freeze(requiredAlgorithmVersionRefs)});
  const geometry=command.operations.some(op=>op.kind==='document.crop'||op.kind==='document.canvas-resize'||op.kind==='document.image-resize');
  const replacementRoot=p.replacementRoot===undefined||p.replacementRoot===null?null:(()=>{
    // Verify every rebased tile refers to a block in this protected packet.
    const descriptors=new Map<BlockId,RasterBlockDescriptor>(packetBlocks.map(item=>[item.id as BlockId,item.descriptor]));
    const parsed=parseRoot(p.replacementRoot,descriptors),blockIds=new Set<BlockId>();
    const root=serializeRoot(parsed,blockIds);
    const protectedIds=new Set(requiredBlockIds);
    for(const id of blockIds)if(!protectedIds.has(id))throw new Error('geometry recovery block not protected');
    return root;
  })();
  if(geometry!==!!replacementRoot)throw new Error('geometry recovery root missing or unexpected');
  return Object.freeze({schema:'illustro.core.recovery-packet' as const,schemaVersion:1 as const,handoff,revision:Object.freeze({id:resultRevisionId,parentIds:Object.freeze(revisionParentIds),transactionId,command,commitStamp:Object.freeze({writerEpochId,commitSequence}),committedAt}),modifiedAt,layerStates:Object.freeze(layerStates),rootLayerIds,tileChanges:Object.freeze(tileChanges),blocks:Object.freeze(packetBlocks),replacementRoot,...(p.layerGroups!==undefined?{layerGroups:parseLayerGroups(p.layerGroups)}:{}),...(p.layerComps!==undefined?{layerComps:parseLayerComps(p.layerComps)}:{})});
}

function parseDocumentInfo(value:unknown):DocumentInfo{
  const info=record(value,'document information');
  if(typeof info.name!=='string'||typeof info.author!=='string'||typeof info.description!=='string'||
     (info.dpi!==null&&typeof info.dpi!=='number'))throw new Error('invalid document information');
  return validateDocumentInfo({name:info.name,author:info.author,description:info.description,dpi:info.dpi});
}

function appendStoredTile(writer:RecoveryPages,layerId:string,key:string,value:StoredTile,mutation:RasterMutationRef):StoredTile{
  const {baseBlockId,mutations}=value;
  const ref='format' in mutations?mutations:null;
  const tail='format' in mutations?mutations.tail:mutations;
  const count=(ref?.count??tail.length)+1;
  // A pre-existing base from disk has no cached work estimate. Only its
  // current page needs to be measured, once per branch.
  const work=writer.work.get(value)??tail.reduce((total,item)=>total+item.workUnits,0);
  if(canAppendPage(tail.length,work,mutation.workUnits)){
    const items=Object.freeze([...tail,mutation]);
    const result=Object.freeze({baseBlockId,mutations:ref?Object.freeze({...ref,count,tail:items}):items});
    writer.work.set(result,work+mutation.workUnits);
    return result;
  }
  const prefix=writer.pages.length;
  writer.pages.push(Object.freeze({layerId,key,value}));
  const result=Object.freeze({baseBlockId,mutations:Object.freeze({format:'tile-pages.v1' as const,prefix,count,tail:Object.freeze([mutation])})});
  writer.work.set(result,mutation.workUnits);
  return result;
}
function applyRootDelta(parent:PersistedRoot,packet:CoreRecoveryPacketV1,writer:RecoveryPages):PersistedRoot{
  if(packet.replacementRoot){
    if(packet.replacementRoot.documentId!==parent.documentId)throw new Error('geometry recovery document identity mismatch');
    return packet.replacementRoot;
  }
  const guideOperation=packet.revision.command.operations.find(operation=>operation.kind==='document.guides');
  if(guideOperation){
    if(packet.revision.command.operations.length!==1)throw Error('invalid guide recovery transaction');
    const artworkGuides=validateArtworkGuides(guideOperation.parameters.guides);
    return Object.freeze({...parent,modifiedAt:packet.modifiedAt,artworkGuides});
  }
  const infoOperation=packet.revision.command.operations.find(operation=>operation.kind==='document.info');
  if(infoOperation){
    if(packet.revision.command.operations.length!==1)throw new Error('invalid document information recovery transaction');
    const {name,author,description,dpi}=parseDocumentInfo(infoOperation.parameters);
    const {author:_author,description:_description,dpi:_dpi,...rest}=parent;
    return Object.freeze({...rest,name,modifiedAt:packet.modifiedAt,...(author?{author}:{}),
      ...(description?{description}:{}),...(dpi===null?{}:{dpi})});
  }
  const deleted=new Set(packet.revision.command.operations.filter(operation=>operation.kind==='layer.delete').flatMap(operation=>operation.targetEntityIds));
  // Share unchanged layer tables across recovery revisions. Copy before
  // any write, including a replacement that empties a layer without tiles.
  const changed=new Set(packet.layerStates.map(state=>state.id));
  for(const change of packet.tileChanges)changed.add(change.layerId);
  for(const operation of packet.revision.command.operations){
    if(operation.kind==='layer.snapshot'&&operation.parameters.replacesRaster===true&&operation.targetEntityIds[0])changed.add(operation.targetEntityIds[0]);
  }
  // Base snapshots can come from plain JSON. Freeze their entries once and
  // subsequently copy the array only, freezing each new entry on insertion.
  const copyTiles=(tiles:PersistedLayer['surface']['tiles'])=>writer.sealedTiles.has(tiles)
    ?[...tiles]:tiles.map(item=>Object.freeze(item));
  const layers=parent.layers.filter(layer=>!deleted.has(layer.id as LayerId)).map(layer=>changed.has(layer.id)
    ?{...layer,surface:{descriptor:layer.surface.descriptor,tiles:copyTiles(layer.surface.tiles)}}:layer) as Array<{id:string;kind:'raster';name:string;visible:boolean;opacity:number;locked:boolean;implicitRaster?:boolean;colorTag?:LayerNode['colorTag'];positionLocked?:boolean;contentLocked?:boolean;alphaLocked?:boolean;clipSourceId?:LayerId|null;vectorMask?:LayerMask|null;blend?:LayerBlend|null;editable?:EditableArtwork|null;deformation?:LayerDeformation|null;fillInk?:FillInk|null;lineRegions?:LineRegions|null;imageLink?:LayerImageLink|null;surface:{descriptor:RasterSurfaceDescriptor;tiles:Array<{key:string;value:StoredTile}>}}>;
  for(const state of packet.layerStates){let layer=layers.find(x=>x.id===state.id);if(!layer){layer={id:state.id,kind:'raster',name:state.name,visible:state.visible,opacity:state.opacity,locked:state.locked,...(state.implicitRaster?{implicitRaster:true}:{}),...(state.positionLocked?{positionLocked:true}:{}),...(state.contentLocked?{contentLocked:true}:{}),...(state.alphaLocked?{alphaLocked:true}:{}),...(state.clipSourceId?{clipSourceId:state.clipSourceId}:{}),...(state.vectorMask?{vectorMask:state.vectorMask}:{}),...(state.blend?{blend:state.blend}:{}),...(state.editable?{editable:state.editable}:{}),...(state.deformation?{deformation:state.deformation}:{}),...(state.fillInk?{fillInk:state.fillInk}:{}),...(state.lineRegions?{lineRegions:state.lineRegions}:{}),...(state.imageLink?{imageLink:state.imageLink}:{}),...(state.colorTag?{colorTag:state.colorTag}:{}),surface:{descriptor:state.surfaceDescriptor,tiles:[]}};layers.push(layer);}
    else{layer.name=state.name;layer.visible=state.visible;layer.opacity=state.opacity;layer.locked=state.locked;if(state.implicitRaster!==undefined)layer.implicitRaster=state.implicitRaster;if(state.positionLocked!==undefined)layer.positionLocked=state.positionLocked;if(state.contentLocked!==undefined)layer.contentLocked=state.contentLocked;if(state.alphaLocked!==undefined)layer.alphaLocked=state.alphaLocked;if(state.clipSourceId!==undefined)layer.clipSourceId=state.clipSourceId;if(state.vectorMask!==undefined)layer.vectorMask=state.vectorMask;if(state.blend!==undefined)layer.blend=state.blend;if(state.editable!==undefined)layer.editable=state.editable;if(state.deformation!==undefined)layer.deformation=state.deformation;if(state.fillInk!==undefined)layer.fillInk=state.fillInk;if(state.lineRegions!==undefined)layer.lineRegions=state.lineRegions;if(state.imageLink!==undefined)layer.imageLink=state.imageLink;if(state.colorTag!==undefined)layer.colorTag=state.colorTag;if(layer.surface.descriptor.surfaceId!==state.surfaceDescriptor.surfaceId)throw new Error('recovery surface identity changed');}}
  for(const operation of packet.revision.command.operations){
    if(operation.kind!=='layer.snapshot'||operation.parameters.replacesRaster!==true)continue;
    const layer=layers.find(item=>item.id===operation.targetEntityIds[0]);
    if(!layer)throw new Error('replacement raster layer missing');
    layer.surface.tiles=[];
  }
  // Index only large batches. A single brush touch is cheaper as a direct scan.
  const indexes=new Map<string,Map<string,number>>();
  for(const change of packet.tileChanges){
    const layer=layers.find(x=>x.id===change.layerId);
    if(!layer)throw new Error('recovery tile layer missing');
    let positions=indexes.get(layer.id);
    if(!positions&&packet.tileChanges.length>=16){
      positions=new Map(layer.surface.tiles.map(({key},i)=>[key,i]));
      indexes.set(layer.id,positions);
    }
    const index=positions?(positions.get(change.key)??-1):layer.surface.tiles.findIndex(x=>x.key===change.key);
    if(index<0)positions?.set(change.key,layer.surface.tiles.length);
    const previous=index>=0?layer.surface.tiles[index]!.value:Object.freeze({baseBlockId:null,mutations:Object.freeze([])});
    let value:StoredTile;if(change.mode==='set-block')value=Object.freeze({baseBlockId:change.blockId as BlockId,mutations:Object.freeze([])});else value=appendStoredTile(writer,change.layerId,change.key,previous,change.mutation);
    const entry=Object.freeze({key:change.key,value});if(index>=0)layer.surface.tiles[index]=entry;else layer.surface.tiles.push(entry);}
  const rootLayerIds=packet.rootLayerIds??parent.rootLayerIds;
  return Object.freeze({...parent,modifiedAt:packet.modifiedAt,
    ...(packet.layerGroups!==undefined?{layerGroups:packet.layerGroups}:{}),
    ...(packet.layerComps!==undefined?{layerComps:packet.layerComps}:{}),
    rootLayerIds:Object.freeze([...rootLayerIds]),layers:Object.freeze(layers.map(layer=>{
      if(!changed.has(layer.id))return layer;
      const tiles=Object.freeze(layer.surface.tiles);
      writer.sealedTiles.add(tiles);
      return Object.freeze({...layer,surface:Object.freeze({descriptor:layer.surface.descriptor,tiles})});
    }))});
}
