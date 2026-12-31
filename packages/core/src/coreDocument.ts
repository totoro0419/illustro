import {cryptoIdFactory,operationKeyText,type BlockId,type IdFactory,type LayerId,type RevisionId,type WriterEpochId} from './ids';
import {validateArtworkGuides,type ArtworkGuide} from './artworkGuides';
import {affineRun,RevisionHistory,type Command,type SemanticOperation} from './history';
import {DocumentRoot,rasterLayer,validateDocumentInfo} from './model';
import {PagedMap} from './pagedMap';
import {blockPayloadsForSnapshot,captureCoreRecoveryPacket,captureCoreSnapshot,parseCoreSnapshot,parseCoreSnapshotSteps,type CorePersistenceSnapshotV1,type CoreRecoveryPacketV1} from './persistence';
import {CanonicalTileStore,type OwnershipTransfer} from './raster/store';
import {mutationIntersects,hasMutations,bytesPerPixel,CANONICAL_TILE_SIZE,pixelToTile,parseTileKey,type RasterSampleEncoding} from './raster/surface';
import {DocumentTransaction} from './transaction';
import type {PersistenceHandoff} from './recovery';
import {CORE_INTERNAL,type CoreInternalToken} from './internal';

export type CoreOptions=Readonly<{width:number;height:number;name?:string;colorProfileId?:string;sampleEncoding?:RasterSampleEncoding;blankBackground?:'white';creationBackground?:'white'|'transparent';artworkGuides?:readonly ArtworkGuide[];emptyDrawingLayer?:boolean;dpi?:number;author?:string;description?:string;ids?:IdFactory;clock?:()=>number;transfer?:OwnershipTransfer}>;
export type CoreRestoreOptions=Readonly<{snapshot:unknown;blockPayloads:ReadonlyMap<string,Uint8Array>;
  /** Opt in only for disposable input. Whole ArrayBuffers may be detached after validation. */
  consumeBlocks?:boolean;ids?:IdFactory;clock?:()=>number;transfer?:OwnershipTransfer}>;
const verified=new WeakMap<CoreRestoreOptions,ReturnType<typeof parseCoreSnapshot>>();
export class CoreDocument{
  readonly tileSize=CANONICAL_TILE_SIZE;readonly tileBytes:number;private readonly idsValue:IdFactory;private readonly clockValue:()=>number;
  private readonly storeValue:CanonicalTileStore;private readonly historyValue:RevisionHistory<DocumentRoot>;private commitSequenceValue=0n;
  readonly writerEpochId:WriterEpochId;readonly defaultRasterLayerId:LayerId;
  constructor(o:CoreOptions|CoreRestoreOptions){
    this.idsValue=o.ids??cryptoIdFactory;this.clockValue=o.clock??(()=>Date.now());this.writerEpochId=this.idsValue.writerEpoch();this.storeValue=new CanonicalTileStore(this.idsValue,o.transfer);
    if('snapshot' in o){
      const parsed=verified.get(o)??parseCoreSnapshot(o.snapshot,o.blockPayloads,this.idsValue);
      this.historyValue=RevisionHistory.hydrate(parsed.history,this.idsValue);this.defaultRasterLayerId=parsed.defaultRasterLayerId;
      this.storeValue.restoreBlocks(parsed.blockDescriptors,o.blockPayloads,o.consumeBlocks);
      const first=this.root.getLayer(this.defaultRasterLayerId),sampleEncoding=first.surface.descriptor.sampleEncoding;this.tileBytes=CANONICAL_TILE_SIZE*CANONICAL_TILE_SIZE*bytesPerPixel(sampleEncoding);return;
    }
    validSize(o.width);validSize(o.height);const sampleEncoding=o.sampleEncoding??'rgba.unorm8.v1';this.tileBytes=CANONICAL_TILE_SIZE*CANONICAL_TILE_SIZE*bytesPerPixel(sampleEncoding);
    const id=this.idsValue.layer(),plain=rasterLayer(id,this.idsValue.surface(),o.colorProfileId??'srgb',sampleEncoding,'Layer 1'),layer=o.blankBackground==='white'?Object.freeze({...plain,name:'背景',baseColor:'white' as const}):o.emptyDrawingLayer?Object.freeze({...plain,implicitRaster:true}):plain,e=PagedMap.empty<LayerId,typeof layer>().edit();e.set(id,layer);
    const now=this.clockValue(),name=o.name??'Untitled';
    const info=o.dpi!==undefined||o.author!==undefined||o.description!==undefined
      ?validateDocumentInfo({name,author:o.author??'',description:o.description??'',dpi:o.dpi??null}):null;
    const root=new DocumentRoot(this.idsValue.document(),o.width,o.height,info?.name??name,o.colorProfileId??'srgb',e.commit(),[id],
      {createdAt:now,modifiedAt:now,...(o.creationBackground?{creationBackground:o.creationBackground}:{}),
       ...(o.artworkGuides?.length?{artworkGuides:validateArtworkGuides(o.artworkGuides)}:{}),...(info?.author?{author:info.author}:{}),
       ...(info?.description?{description:info.description}:{}),...(info?.dpi?{dpi:info.dpi}:{})});
    this.defaultRasterLayerId=id;this.historyValue=new RevisionHistory(root,this.idsValue,now);
  }
  // Same descriptor, byte and revision validation as restore. Verification
  // never reads pixels, so no private copies in a temporary tile store.
  static validateSnapshot(options:CoreRestoreOptions){
    const ids=options.ids??cryptoIdFactory;
    const parsed=parseCoreSnapshot(options.snapshot,options.blockPayloads,ids);
    const root=RevisionHistory.hydrate(parsed.history,ids).current.root;
    bytesPerPixel(root.getLayer(parsed.defaultRasterLayerId).surface.descriptor.sampleEncoding);
    return root;
  }
  /** The caller owns this isolated snapshot and its buffers until completion. */
  static *restoreSteps(options:CoreRestoreOptions):Generator<void,CoreDocument>{
    const owned={...options};
    const parsed=yield* parseCoreSnapshotSteps(owned.snapshot,owned.blockPayloads);
    verified.set(owned,parsed);
    try{return new CoreDocument(owned);}finally{verified.delete(owned);}
  }
  static restore(options:CoreRestoreOptions){return new CoreDocument(options);}
  get root(){return this.historyValue.current.root;}get head(){return this.historyValue.head;}get revisionCount(){return this.historyValue.count;}get currentRevision(){return this.historyValue.current;}
  get canUndo(){return this.historyValue.canUndo;}
  get historyUndoLimit(){return this.historyValue.undoLimit;}
  setHistoryUndoLimit(limit:number|null){this.historyValue.setUndoLimit(limit);}get canRedo(){return this.historyValue.canRedo;}
  get redoRevisionIds():readonly RevisionId[]{return Object.freeze(this.historyValue.navigationState().redo);}
  get commitSequence(){return this.commitSequenceValue;}get canonicalBlockCount(){return this.storeValue.blockCount;}get canonicalRasterBytes(){return this.storeValue.allocatedBytes;}
  begin(label:string){return new DocumentTransaction(this,label);}
  beginAdjustment(replaced:RevisionId,label:string){
    if(this.head!==replaced||!this.currentRevision.parentIds[0])
      throw Error('直近の編集が変わったため調整できません。');
    return new DocumentTransaction(this,label,replaced);
  }
  addRasterLayerAbove(referenceId:LayerId){const tx=this.begin('Add raster layer'),layerId=tx.addRasterLayerAbove(referenceId),receipt=tx.commit();return Object.freeze({layerId,receipt});}
  historyCleanupCandidates(){
    const state=this.historyValue.snapshot(),keep=this.retainedHistoryIds(state);
    return this.historyEntries().filter(entry=>!keep.has(entry.id));
  }
  private retainedHistoryIds(state:ReturnType<RevisionHistory<DocumentRoot>['snapshot']>){
    const all=new Map(state.revisions.map(revision=>[revision.id,revision] as const)),keep=new Set<RevisionId>();
    const pending=[state.head,...state.redoIds];
    for(const revision of state.revisions){
      if(revision.command?.operations.some(operation=>operation.kind==='document.pin-revision'||operation.kind==='document.history-restore')){
        pending.push(revision.id);
      }
    }
    while(pending.length){
      const id=pending.pop()!;
      if(keep.has(id))continue;
      const revision=all.get(id);
      if(!revision)throw new Error('履歴の参照先が見つかりません。');
      keep.add(id);
      pending.push(...revision.parentIds);
      const previous=this.historyValue.previous(id);
      if(previous)pending.push(previous);
      const run=affineRun(revision);
      if(run&&'next' in run)pending.push(run.next);
      for(const operation of revision.command?.operations??[])pending.push(...operation.sourceRevisionIds);
      for(const layerId of revision.root.rootLayerIds){
        const regions=revision.root.getLayer(layerId).lineRegions;
        if(regions)pending.push(regions.sourceRevision);
      }
    }
    return keep;
  }
  forkCopy(name:string,removeDetachedHistory=false){
    const state=this.historyValue.snapshot(),keep=removeDetachedHistory?this.retainedHistoryIds(state):null;
    const history=keep?{...state,revisions:state.revisions.filter(revision=>keep.has(revision.id))}:state;
    const snapshot=captureCoreSnapshot(history,this.storeValue,state.head),documentId=this.idsValue.document();
    const title=validateDocumentInfo({...this.root.info,name}).name;
    const revisions=snapshot.revisions.map(revision=>Object.freeze({...revision,root:Object.freeze({...revision.root,documentId,...(revision.id===this.head?{name:title}:{})})}));
    return CoreDocument.restore({snapshot:{...snapshot,revisions},blockPayloads:this.persistenceBlockPayloads(snapshot)});
  }
  historyNavigationState(){return this.historyValue.navigationState();}
  /** Roll back a local restore before its persistence handoff is sent. */
  discardUnpublishedHistoryRestore(id:RevisionId,prior:Readonly<{head:RevisionId;redo:readonly RevisionId[]}>){
    const stamp=this.currentRevision.commitStamp;
    if(!stamp||stamp.writerEpochId!==this.writerEpochId||stamp.commitSequence!==this.commitSequenceValue||
      !this.historyValue.discardUnpublishedRestore(id,prior))return false;
    this.commitSequenceValue--;return true;
  }
  previewHistoryNavigation(steps:readonly ('undo'|'redo')[]){return this.historyValue.previewNavigation(steps);}
  get previousHistoryId(){return this.historyValue.previous(this.head);}
  get nextRedoLabel(){return this.historyValue.nextRedo?.command?.label??null;}
  undo(){return this.historyValue.undo();}redo(){return this.historyValue.redo();}hasRevision(id:RevisionId){return this.historyValue.has(id);}revision(id:RevisionId){return this.historyValue.get(id);}
  historyEntries(){
    return this.historyValue.snapshot().revisions.map(({id,parentIds,command,committedAt})=>{
      const pin=command?.operations.find(operation=>operation.kind==='document.pin-revision');
      const snapshot=pin&&typeof pin.parameters.name==='string'&&typeof pin.parameters.note==='string'
        ?{name:pin.parameters.name,note:pin.parameters.note}:undefined;
      return {id,parentIds,label:command?.label??'作品を作成',committedAt,snapshot};
    });
  }
  capturePersistenceSnapshot(revisionId:RevisionId=this.head):CorePersistenceSnapshotV1{return captureCoreSnapshot(this.historyValue.snapshot(),this.storeValue,revisionId);}
  captureSaveSnapshot(revisionId:RevisionId,requestedThrough:bigint):CorePersistenceSnapshotV1{
    const state=this.historyValue.snapshot(),stamp=this.revision(revisionId).commitStamp;
    const through=stamp?.writerEpochId===this.writerEpochId&&stamp.commitSequence>requestedThrough
      ?stamp.commitSequence:requestedThrough;
    const revisions=state.revisions.filter(revision=>{
      const committed=revision.commitStamp;
      return committed?.writerEpochId!==this.writerEpochId||committed.commitSequence<=through;
    });
    const allowed=new Set(revisions.map(revision=>revision.id));
    const redoIds=state.redoIds.filter(id=>allowed.has(id));
    return captureCoreSnapshot({...state,revisions,redoIds},this.storeValue,revisionId);
  }
  persistenceBlockPayloads(snapshot:CorePersistenceSnapshotV1){return blockPayloadsForSnapshot(snapshot,this.storeValue);}
  captureRecoveryPacket(handoff:PersistenceHandoff):CoreRecoveryPacketV1{return captureCoreRecoveryPacket(this.revision(handoff.resultRevisionId),this.storeValue,handoff);}
  *blockTransfers(state:CoreRecoveryPacketV1|CorePersistenceSnapshotV1,allowPadding=false){
    for(const block of state.blocks)yield this.storeValue.transferCopy(block.id as never,allowPadding);
  }
  recoveryBlockPayloads(packet:CoreRecoveryPacketV1){const out=new Map<string,Uint8Array>();for(const block of packet.blocks)out.set(block.id,this.storeValue.readCopy(block.id as never));return out;}
  // Revisions are immutable. A restore follows its source, not its undo edge.
  // Resolve the revision first so an unpublished, rolled-back id cannot hit.
  private readonly operationLists=new Map<RevisionId,readonly SemanticOperation[]>();
  operationsTo(revisionId:RevisionId=this.head){
    let current=this.historyValue.get(revisionId);
    const cached=this.operationLists.get(revisionId);
    if(cached)return cached;
    const commands:Command[]=[],visiting=new Set<RevisionId>();
    let prefix:readonly SemanticOperation[]|undefined;
    while(current.parentIds[0]){
      prefix=this.operationLists.get(current.id);
      if(prefix)break;
      if(visiting.has(current.id))throw new Error('revision cycle');
      visiting.add(current.id);
      const command=current.command;
      const restore=command?.operations.find(operation=>operation.kind==='document.history-restore');
      if(command)commands.push(command);
      current=this.historyValue.get(restore?.sourceRevisionIds[0]??current.parentIds[0]);
    }
    const result:SemanticOperation[]=prefix?[...prefix]:[];
    for(let i=commands.length-1;i>=0;i--)for(const operation of commands[i]!.operations)result.push(operation);
    Object.freeze(result);
    if(result.length<=32768){
      if(this.operationLists.size>=3)this.operationLists.delete(this.operationLists.keys().next().value!);
      this.operationLists.set(revisionId,result);
    }
    return result;
  }
  // Selection, fill and export often resolve the same immutable revision.
  // Keep a small, document-local working set. Never expose mutable indexes.
  private readonly replayPlans=new Map<RevisionId,ReturnType<CoreDocument['buildReplayPlan']>>();
  rasterReplayPlan(revisionId:RevisionId=this.head){
    this.revision(revisionId); // Also reject a now-pruned target on a cache hit.
    const plan=this.replayPlans.get(revisionId)??this.buildReplayPlan(revisionId);
    if(plan.operations.length<=8192){
      this.replayPlans.delete(revisionId);
      if(this.replayPlans.size>=3)this.replayPlans.delete(this.replayPlans.keys().next().value!);
      this.replayPlans.set(revisionId,plan);
    }
    return {followsGeometry:plan.followsGeometry,seededLayers:new Set(plan.seededLayers),
      tileFilteredLayers:new Set(plan.tileFilteredLayers),operations:plan.operations.slice()};
  }
  private buildReplayPlan(revisionId:RevisionId){
    const newlyAdded=new Map<LayerId,string>();
    // Earlier sparse imports recorded their initial pixels as a strict delta.
    // Treat that first write as a snapshot only when the same transaction added the layer.
    const operations=this.operationsTo(revisionId);
    const geometryIndex=operations.findLastIndex(op=>op.kind==='document.crop'||op.kind==='document.canvas-resize'||op.kind==='document.image-resize');
    const baselines=new Map<LayerId,number>();
    const seededLayers=new Set<LayerId>(),tileFilteredLayers=new Set<LayerId>();
    const imports=new Set<number>();
    for(let i=0;i<operations.length;i++){
      const op=operations[i]!,layer=op.targetEntityIds[0];
      if(!layer)continue;
      if(op.kind==='layer.add-raster')newlyAdded.set(layer,op.key.transactionId);
      if(i<=geometryIndex)continue;
      if(op.kind==='raster.strict-delta'&&newlyAdded.get(layer)===op.key.transactionId)imports.add(i);
      else if(op.kind!=='layer.snapshot')continue;
      seededLayers.add(layer);
      if(op.parameters.partialRaster===true)tileFilteredLayers.add(layer);
      else baselines.set(layer,i);
    }
    const root=this.revision(revisionId).root,live=new Map<string,Set<string>>();
    const visible:SemanticOperation[]=[];
    for(let i=geometryIndex+1;i<operations.length;i++){
      const op=operations[i]!,layer=op.targetEntityIds[0];
      if(op.kind!=='brush.stroke'||!layer){
        visible.push(imports.has(i)?Object.freeze({...op,kind:'layer.snapshot'}):op);
        continue;
      }
      if(i<=(baselines.get(layer)??-1))continue;
      if(!tileFilteredLayers.has(layer)||!root.hasLayer(layer)){visible.push(op);continue;}
      // Materialized blocks have cleared their older mutation references.
      const key=operationKeyText(op.key),footprint=op.dirtyFootprint.filter(f=>{
        const tag=layer+':'+f.tileX+','+f.tileY;
        if(!live.has(tag))live.set(tag,new Set(root.getLayer(layer).surface.getValue(f.tileX,f.tileY)?.mutations.map(m=>operationKeyText(m.operationKey))??[]));
        return live.get(tag)!.has(key);
      });
      if(footprint.length)visible.push(footprint.length===op.dirtyFootprint.length?op:
        Object.freeze({...op,dirtyFootprint:Object.freeze(footprint)}));
    }
    return {followsGeometry:geometryIndex>=0,seededLayers,tileFilteredLayers,operations:visible};
  }
  /** Geometry checkpoints contain exact base raster blocks, independent of brush history replay. */
  readBaseRasterPixels(layerId:LayerId,revisionId:RevisionId=this.head){
    const steps=this.baseRasterSteps(layerId,revisionId);
    let item=steps.next();
    while(!item.done)item=steps.next();
    return item.value;
  }
  /** Yield after each block for cooperative readers. Resolve the root once.
   * A paused read may never mix pixels from two versions of the layer. */
  *baseRasterSteps(layerId:LayerId,revisionId:RevisionId=this.head){
    const root=this.revision(revisionId).root,layer=root.getLayer(layerId);
    if(layer.surface.descriptor.sampleEncoding!=='rgba.unorm8.v1')throw new Error('unsupported encoding');
    const out=new Uint8Array(root.width*root.height*4),T=CANONICAL_TILE_SIZE;
    if(layer.baseColor==='white'){
      const chunk=4*T*T;
      for(let i=0;i<out.length;i+=chunk){out.fill(255,i,i+chunk);yield;}
    }
    for(const [key,value] of layer.surface.tiles.entries()){
      if(!value.baseBlockId)continue;
      const [tx,ty]=parseTileKey(key);
      if(tx<0||ty<0||tx*T>=root.width||ty*T>=root.height)continue;
      const copyW=Math.min(T,root.width-tx*T),copyH=Math.min(T,root.height-ty*T);
      this.storeValue.copyRGBA(value.baseBlockId,out,ty*T*root.width+tx*T,root.width,0,copyW,copyH);
      yield;
    }
    return out;
  }
  /** Immutable resolved layer. Entry coordinates and the alpha box are
   * intrinsic document pixels. The reader never exposes canonical buffers.
   * Hidden RGB still participates in the full worker image, whereas a
   * preview plane may omit blocks wholly outside the alpha rectangle. */
  resolvedPlane(id:LayerId,revisionId:RevisionId=this.head){
    const root=this.revision(revisionId).root,layer=root.getLayer(id),size=CANONICAL_TILE_SIZE;
    if(layer.baseColor||layer.surface.hasMutations()||layer.surface.descriptor.sampleEncoding!=='rgba.unorm8.v1')return;
    const blocks:Array<{id:BlockId;x:number;y:number;width:number;height:number}>=[];
    let left=root.width,top=root.height,right=0,bottom=0;
    for(const [key,value] of layer.surface.tiles.entries()){
      if(!value.baseBlockId)continue;
      const [tx,ty]=parseTileKey(key),x=tx*size,y=ty*size;
      if(x<0||y<0||x>=root.width||y>=root.height)continue;
      const width=Math.min(size,root.width-x),height=Math.min(size,root.height-y);
      const desc=this.storeValue.descriptor(value.baseBlockId);
      if(desc.sampleEncoding!=='rgba.unorm8.v1'||desc.bounds.x0||desc.bounds.y0||
        desc.bounds.x1!==size||desc.bounds.y1!==size)return;
      blocks.push({id:value.baseBlockId,x,y,width,height});
      if(left<=x&&x+width<=right&&top<=y&&y+height<=bottom)continue;
      const box=this.storeValue.coveredRGBA(value.baseBlockId,width,height);
      if(!box)continue;
      left=Math.min(left,x+box.x0);right=Math.max(right,x+box.x1);
      top=Math.min(top,y+box.y0);bottom=Math.max(bottom,y+box.y1);
    }
    return {
      size,count:blocks.length,bounds:right&&bottom?{x:left,y:top,width:right-left,height:bottom-top}:null,
      // An exact word for the in-bounds rectangle. Never infer a colour
      // from the first sample or a transparent alpha bound.
      uniform:(index:number)=>{
        const {id,x,y,width,height}=blocks[index]!;
        const solid=this.storeValue.solidRGBA(id,width,height);
        if(solid!==undefined)return {x,y,width,height,solid};
      },
      copy:(index:number,buffer:Uint8Array,visibleOnly=false)=>{
        if(buffer.length!==size*size*4||buffer.byteOffset%4||!blocks[index])throw Error('invalid plane block');
        const {id,x,y,width,height}=blocks[index]!;
        if(visibleOnly&&(x>=right||y>=bottom||x+width<=left||y+height<=top))return;
        this.storeValue.copyRGBA(id,buffer,0,size,0,size,size);
        return {x,y,width,height};
      }
    };
  }
  /** Freeze a rectangular read. Copy each intersecting base block directly
   * into the destination; only children affected by semantic mutations
   * need replacement by an exact tile from the drawing worker. */
  rasterRegion(id:LayerId,area:Readonly<{x:number;y:number;width:number;height:number}>,revisionId:RevisionId=this.head){
    const root=this.revision(revisionId).root,layer=root.getLayer(id);
    const {x,y,width,height}=area,T=CANONICAL_TILE_SIZE,side=128;
    if(![x,y,width,height].every(Number.isSafeInteger)||x<0||y<0||width<1||height<1||
       x+width>root.width||y+height>root.height)throw Error('読み取る画像の範囲が正しくありません。');
    if(T!==2*side||layer.baseColor||layer.editable||layer.lineRegions||layer.imageLink||
       layer.surface.descriptor.sampleEncoding!=='rgba.unorm8.v1')return;
    type Part={id:BlockId;dest:number;src:number;w:number;h:number};
    const missing=new Set<string>(),copies:Part[]=[],stable:Part[]=[];
    for(let by=Math.floor(y/T);by*T<y+height;by++)for(let bx=Math.floor(x/T);bx*T<x+width;bx++){
      const value=layer.surface.getValue(bx,by);
      if(!value)continue;
      const left=bx*T,top=by*T;
      const x0=Math.max(x,left),y0=Math.max(y,top),x1=Math.min(x+width,left+T),y1=Math.min(y+height,top+T);
      const whole=value.baseBlockId?{id:value.baseBlockId,dest:(y0-y)*width+x0-x,
        src:(y0-top)*T+x0-left,w:x1-x0,h:y1-y0}:undefined;
      if(whole)copies.push(whole);
      if(!hasMutations(value)){
        if(whole)stable.push(whole);
        continue;
      }
      // Never need more than four keys for a canonical block, however
      // many strokes have accumulated on it. Select each child once.
      const start=stable.length,count=missing.size;
      for(let v=Math.floor(y0/side);v*side<y1;v++)for(let u=Math.floor(x0/side);u*side<x1;u++){
        const l=Math.max(x0,u*side)-left,r=Math.min(x1,(u+1)*side)-left;
        const t=Math.max(y0,v*side)-top,b=Math.min(y1,(v+1)*side)-top;
        if(mutationIntersects(value,l,t,r,b))missing.add(u+','+v);
        else if(whole)stable.push({id:whole.id,dest:(top+t-y)*width+left+l-x,src:t*T+l,w:r-l,h:b-t});
      }
      // All mutations missed the crop. Keep the contiguous parent read.
      if(whole&&count===missing.size){stable.length=start;stable.push(whole);}
    }
    // Every affected child will be overwritten by a verified current tile.
    // Do not read the underlying block twice. Keep readBase() unmodified
    // for callers that explicitly require the full, unreplayed baseline.
    const copy=(bytes:Uint8Array,c:Part)=>
      this.storeValue.copyRGBA(c.id,bytes,c.dest,width,c.src,c.w,c.h);
    return {surfaceId:layer.surface.descriptor.surfaceId,missing:[...missing],
      readBase:()=>{
        const bytes=new Uint8Array(width*height*4);
        for(const c of copies)copy(bytes,c);
        return bytes;
      },
      // Only the final step returns the private buffer. Cancellation can
      // stop between any two stable rectangles without exposing a partial copy.
      *readUnchanged(){
        const bytes=new Uint8Array(width*height*4);
        for(let i=0;i<stable.length;i++){
          if(i)yield;
          copy(bytes,stable[i]!);
        }
        return bytes;
      }};
  }
  /** Base only. Callers replay the remaining semantic strokes on this revision.
   * Read one renderer tile into a caller-owned buffer, including edge padding. */
  baseTileReader(id:LayerId,revisionId:RevisionId=this.head){
    const root=this.revision(revisionId).root,layer=root.getLayer(id),size=128;
    if(layer.surface.descriptor.sampleEncoding!=='rgba.unorm8.v1'||CANONICAL_TILE_SIZE!==2*size)
      throw Error('unsupported base tile');
    return (u:number,v:number,buffer:Uint8Array)=>{
      const x=u*size,y=v*size;
      if(!Number.isSafeInteger(u)||!Number.isSafeInteger(v)||u<0||v<0||x>=root.width||y>=root.height||
        buffer.length!==size*size*4||buffer.byteOffset%4)throw Error('invalid base tile');
      const block=layer.surface.getBlockId(Math.floor(u/2),Math.floor(v/2));
      const w=Math.min(size,root.width-x),h=Math.min(size,root.height-y);
      if(!block||w!==size||h!==size)buffer.fill(0);
      if(block)this.storeValue.copyRGBA(block,buffer,0,size,(v%2*CANONICAL_TILE_SIZE+u%2)*size,w,h);
      else if(layer.baseColor==='white')for(let row=0;row<h;row++)buffer.fill(255,row*size*4,(row*size+w)*4);
      else return false;
      return true;
    };
  }
  /** Return an owned copy of one resolved block. Never read the base below
   * a pending semantic stroke. Such blocks must come from the renderer. */
  readResolvedBlock(id:LayerId,tx:number,ty:number):Uint8ClampedArray|null{
    const root=this.root,layer=root.getLayer(id),span=CANONICAL_TILE_SIZE;
    if(!Number.isSafeInteger(tx)||!Number.isSafeInteger(ty)||tx<0||ty<0||
       tx*span>=root.width||ty*span>=root.height)throw Error('invalid raster block');
    const value=layer.surface.getValue(tx,ty);
    if(hasMutations(value)||layer.surface.descriptor.sampleEncoding!=='rgba.unorm8.v1')return null;
    const width=Math.min(span,root.width-tx*span),height=Math.min(span,root.height-ty*span);
    const out=new Uint8Array(width*height*4);
    if(value?.baseBlockId)this.storeValue.copyRGBA(value.baseBlockId,out,0,width,0,width,height);
    else if(layer.baseColor==='white')out.fill(255);
    return new Uint8ClampedArray(out.buffer);
  }
  /** An immutable revision can supply just the 128px tiles touched by
   * a fill, including transparent siblings needed to rebuild a 256px block.
   * Uniform tiles use one RGBA word. Mixed tiles are owned, zero-padded copies. */
  resolvedRasterReader(id:LayerId,revisionId:RevisionId=this.head){
    const root=this.revision(revisionId).root,layer=root.getLayer(id),size=128;
    if(layer.baseColor||layer.surface.hasMutations()||CANONICAL_TILE_SIZE!==size*2||
       layer.surface.descriptor.sampleEncoding!=='rgba.unorm8.v1')return;
    return (u:number,v:number)=>{
      const x=u*size,y=v*size;
      if(!Number.isSafeInteger(u)||!Number.isSafeInteger(v)||u<0||v<0||x>=root.width||y>=root.height)
        throw Error('invalid raster tile');
      const block=layer.surface.getValue(Math.floor(u/2),Math.floor(v/2))?.baseBlockId;
      if(!block)return 0;
      const w=Math.min(size,root.width-x),h=Math.min(size,root.height-y);
      const fill=this.storeValue.solidRGBA(block);
      if(fill===0||fill!==undefined&&w===size&&h===size)return fill;
      const pixels=new Uint8Array(size*size*4);
      this.storeValue.copyRGBA(block,pixels,0,size,(v%2*CANONICAL_TILE_SIZE+u%2)*size,w,h);
      return new Uint32Array(pixels.buffer);
    };
  }
  /** Lossless sparse renderer tiles for a materialized baseline.
   * Splits 256px Core blocks into 128px display-worker tiles without ever
   * allocating the full canvas-sized RGBA image. */
  readBaseRasterTiles(layerId:LayerId,revisionId:RevisionId=this.head,mode:boolean|'replay'=false,
    onlyKeys?:ReadonlySet<string>,packedReplay=false){
    const root=this.revision(revisionId).root,layer=root.getLayer(layerId);
    if(layer.baseColor==='white')throw new Error('White background needs the ordinary geometry seed');
    if(layer.surface.descriptor.sampleEncoding!=='rgba.unorm8.v1')throw new Error('unsupported encoding');
    const size=128,canonical=CANONICAL_TILE_SIZE,out:Array<{key:string;pixels:Uint8Array}>=[];
    if(canonical%size!==0)throw new Error('unsupported sparse seed tile size');
    // A dense GL seed is a disposable decoded copy. Pack only the replay
    // use case. Partial readers and ordinary snapshots own each tile.
    const length=size*size*4,area=Math.ceil(root.width/size)*Math.ceil(root.height/size);
    const capacity=Math.min(area,layer.surface.tiles.size*4);
    const storage=packedReplay&&mode==='replay'&&!onlyKeys&&capacity>128&&capacity*2>=area&&area<=1024
      ?new ArrayBuffer(capacity*length):undefined;
    for(const [key,value] of layer.surface.tiles.entries()){
      if(!value.baseBlockId)continue;
      const [tileX,tileY]=parseTileKey(key),left=tileX*canonical,top=tileY*canonical;
      if(left<0||top<0||left>=root.width||top>=root.height)continue;
      if(onlyKeys&&![0,1].some(dy=>[0,1].some(dx=>onlyKeys.has(`${tileX*2+dx},${tileY*2+dy}`))))continue;
      if(hasMutations(value)){
        // Reuse callers may omit pending blocks and read their final pixels
        // from the renderer. Ordinary snapshot readers still reject them.
        if(mode===true)continue;
        if(mode!=='replay')throw new Error('strict raster materialization pending');
      }
      for(let dy=0;dy<canonical&&top+dy<root.height;dy+=size)
        for(let dx=0;dx<canonical&&left+dx<root.width;dx+=size){
          const outputKey=((left+dx)/size)+','+((top+dy)/size);
          if(onlyKeys&&!onlyKeys.has(outputKey))continue;
          const pixels=storage?new Uint8Array(storage,out.length*length,length):new Uint8Array(length);
          const width=Math.min(size,root.width-left-dx),height=Math.min(size,root.height-top-dy);
          this.storeValue.copyRGBA(value.baseBlockId,pixels,0,size,dy*canonical+dx,width,height);
          // Empty tiles can reuse the same zero-filled slot, including
          // its right/bottom padding. Hidden RGB still occupies a slot.
          const words=new Uint32Array(pixels.buffer,pixels.byteOffset,size*size);
          let k=0;
          while(k<words.length&&!words[k])k++;
          if(k<words.length)out.push({key:outputKey,pixels});
        }
    }
    return out;
  }
  /** Resolve only endpoints after checking every edge. A chain of snapshots
   * on one surface cannot affect another layer or change the canvas geometry.
   * Reject arbitrary non-adjacent endpoints, unbaked ink, and mixed commands. */
  rasterTransition(from:RevisionId,to:RevisionId=this.head,through:readonly RevisionId[]=[],transfer=false){
    const steps=this.rasterTransitionSteps(from,to,through,transfer);
    let item=steps.next();
    while(!item.done)item=steps.next();
    return item.value;
  }
  *rasterTransitionSteps(from:RevisionId,to:RevisionId,through:readonly RevisionId[],transfer:boolean,
    takeBuffer?:(length:number)=>ArrayBuffer|undefined){
    const a=this.revision(from),b=this.revision(to);
    let previous=a,id:LayerId|undefined;
    for(const nextId of [...through,to]){
      const next=this.revision(nextId);
      const change=this.historyValue.previous(next.id)===previous.id?next:
        this.historyValue.previous(previous.id)===next.id?previous:null;
      const ops=change?.command?.operations;
      const snapshot=ops?.find(op=>op.kind==='layer.snapshot');
      const target=snapshot?.targetEntityIds[0];
      if(!target||id!==undefined&&target!==id)return;
      const add=ops?.find(op=>op.kind==='layer.add-raster');
      if(add){
        // A freshly allocated surface starts empty. Only seed it for a
        // single forward GPU transition with all prior layers intact.
        // Removal/Undo, merges, mixed edits and reopened identity misses
        // keep the normal projection reset and replay path.
        if(!transfer||through.length||change!==next||add.targetEntityIds[0]!==target||
          a.root.hasLayer(target)||!b.root.hasLayer(target)||
          ops?.some(op=>op!==add&&op!==snapshot&&!(op.kind==='layer.metadata'&&op.targetEntityIds[0]===target)&&
            !(op.kind==='layer.groups'&&op.parameters.action==='insert')))return;
        const retained=b.root.rootLayerIds.filter(layer=>layer!==target);
        if(retained.length!==a.root.rootLayerIds.length||
          retained.some((layer,i)=>a.root.rootLayerIds[i]!==layer||a.root.getLayer(layer)!==b.root.getLayer(layer)))return;
      }else if(ops?.some(op=>op!==snapshot&&op.kind!=='layer.metadata')||!a.root.hasLayer(target))return;
      id=target;
      previous=next;
    }
    if(!id||a.root.width!==b.root.width||a.root.height!==b.root.height||!b.root.hasLayer(id))return;
    const before=a.root.hasLayer(id)?a.root.getLayer(id):null,after=b.root.getLayer(id),surfaceId=after.surface.descriptor.surfaceId;
    if(before&&(surfaceId!==before.surface.descriptor.surfaceId||before.baseColor)||after.baseColor||
      after.surface.descriptor.sampleEncoding!=='rgba.unorm8.v1')return;
    const old=before?.surface.tiles,next=after.surface.tiles;
    const solidTiles=new Map<number|string,Uint8Array>();
    const tiles:Array<{key:string;pixels:Uint8Array;solid?:number;clippedSolid?:number}>=[];
    // Limit transient payload by distinct pixel buffers, not canvas area.
    // A flat 4000px fill needs only one full-size swatch plus its edge tiles.
    // The GL worker can take ownership of a one-shot patch. Bound it by
    // one 4096² RGBA surface. Check the entire chain and budget before
    // copying bytes, including the case that needs semantic replay instead.
    const limit=transfer?1024:256;
    let buffers=0;
    const reads:Array<{block:BlockId;offset:number;width:number;height:number;index:number}>=[];
    const empty=new Uint8Array(0);
    for(const key of old?new Set([...old.keys(),...next.keys()]):next.keys()){
      const x=old?.get(key),y=next.get(key);
      if(x===y)continue;
      if(hasMutations(y))return;
      if(!hasMutations(x)&&x?.baseBlockId===y?.baseBlockId)continue;
      const [u,v]=parseTileKey(key);
      if(u<0||v<0)return;
      const block=y?.baseBlockId;
      const fill=block?this.storeValue.solidRGBA(block,Math.min(256,b.root.width-256*u),Math.min(256,b.root.height-256*v)):0;
      for(let j=2*v;j<2*v+2&&128*j<b.root.height;j++)
        for(let i=2*u;i<2*u+2&&128*i<b.root.width;i++){
          if(tiles.length>=4096)return;
          const width=Math.min(128,b.root.width-128*i),height=Math.min(128,b.root.height-128*j);
          const name=i+','+j;
          if(fill!==undefined){
            // A full flat sheet has at most four shapes. Consecutive
            // reversals can share the exact zero-padded right/bottom edges.
            const clipped=!!fill&&(width!==128||height!==128);
            const shape=clipped?fill+':'+width+':'+height:fill;
            let pixels=solidTiles.get(shape);
            if(!pixels){
              if(++buffers>limit)return;
              const words=new Uint32Array(128*128);
              if(clipped)for(let row=0;row<height*128;row+=128)words.fill(fill,row,row+width);
              else words.fill(fill);
              pixels=new Uint8Array(words.buffer);
              solidTiles.set(shape,pixels);
            }
            tiles.push(clipped?{key:name,pixels,clippedSolid:fill}:{key:name,pixels,solid:fill});
          }else{
            if(++buffers>limit||!block)return;
            reads.push({block,offset:(j%2*256+i%2)*128,width,height,index:tiles.length});
            tiles.push({key:name,pixels:empty});
          }
        }
    }
    if(!tiles.length)return;
    // Small flat patches may feed the presentation worker one detail
    // tile at a time. Keep their backing stores independent.
    const large=transfer&&reads.length>128,tileBytes=128*128*4;
    const length=reads.length*tileBytes;
    // Only draw into a disposable transfer owned by this request. Partial
    // tiles cannot retain any padding from an earlier (wider) image.
    const reuse=large?takeBuffer?.(length):undefined;
    const buffer=large?(reuse&&reuse.byteLength>=length&&reuse.byteLength<=64*1024*1024
      ?reuse:new ArrayBuffer(length)):null;
    for(let i=0;i<reads.length;i++){
      const {block,index,offset,width,height}=reads[i]!;
      const pixels=buffer?new Uint8Array(buffer,i*tileBytes,tileBytes):new Uint8Array(tileBytes);
      if(reuse&&(width!==128||height!==128))pixels.fill(0);
      this.storeValue.copyRGBA(block,pixels,0,128,offset,width,height);
      tiles[index]!.pixels=pixels;
      if(large&&i%4===3&&i+1<reads.length)yield;
    }
    return {from,to,surfaceId,tiles,...(transfer?{transient:true}:{}),
      ...(buffer&&takeBuffer?{storage:buffer}:{})};
  }
  getTileValue(layerId:LayerId,tileX:number,tileY:number){return this.root.getLayer(layerId).surface.getValue(tileX,tileY);}
  readPixel(layerId:LayerId,x:number,y:number){if(!Number.isSafeInteger(x)||!Number.isSafeInteger(y))throw new Error('invalid pixel coordinate');const l=this.root.getLayer(layerId);
    if(l.surface.descriptor.sampleEncoding!=='rgba.unorm8.v1')throw new Error('readPixel helper only supports rgba.unorm8.v1');const tx=pixelToTile(x),ty=pixelToTile(y),value=l.surface.getValue(tx.tile,ty.tile);
    if(!value)return l.baseColor==='white'?[255,255,255,255] as const:[0,0,0,0] as const;if(hasMutations(value))throw new Error('strict raster materialization pending');if(value.baseBlockId===null)return [0,0,0,0] as const;
    const b=new Uint8Array(4),p=0;this.storeValue.copyRGBA(value.baseBlockId,b,0,1,ty.local*CANONICAL_TILE_SIZE+tx.local,1,1);return [b[p]??0,b[p+1]??0,b[p+2]??0,b[p+3]??0] as const;}
  _internal(token:CoreInternalToken){if(token!==CORE_INTERNAL)throw new Error('invalid internal capability');return {ids:this.idsValue,clock:this.clockValue,store:this.storeValue,history:this.historyValue,
    nextCommitStamp:()=>Object.freeze({writerEpochId:this.writerEpochId,commitSequence:this.commitSequenceValue+1n}),acceptCommitSequence:(n:bigint)=>{if(n!==this.commitSequenceValue+1n)throw new Error('invalid commit sequence');this.commitSequenceValue=n;}};}
}
function validSize(n:number){if(!Number.isSafeInteger(n)||n<=0)throw new Error('invalid canvas size');}
