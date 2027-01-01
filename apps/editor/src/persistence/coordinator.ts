import type {loadLibraryWork} from './persistence.worker';
import {resumeReader} from './resumeReader';
import {linkFrom,type JournalLink} from './journalLink';
import type {RecoveryHint} from './recoveryStatus';
import {previewLayer} from './previewLayers';
import {pictureCopy} from './pictureRecovery';
import previewUrl from './preview.worker.ts?worker&url';
import {previewChannel} from './previewChannel';
import type {PreviewSize} from './previewImages';
import {getWork,getWorkThumbnail,namedSnapshot,type WorkEntry} from './workLibrary';
import {CoreDocument,type CoreRecoveryPacketV1,type LayerId,type PersistenceHandoff,type RevisionId} from '@illustro/core';
import workerUrl from './persistence.worker.ts?worker&url';
import {openDecodedPortableDocument,type PortableOpenResult,type PreservedPortableData} from './portable';
import type {DecodedPortableFile,PortableManifestSection,PortableSectionInput} from './format';
import type {ProjectionCache,ProjectionCacheV1,ProjectionCheckpointDeltaV2} from './projectionCache';
import {cloneProjectionTiles} from './projectionTransfer';
import {exactBlobBuffer,writeNativeChunks} from './blobBuffer';
import {needsUnloadWarning} from './unloadGuard';
import {fingerprintOwnedBytes,fingerprintFileChunks} from './chunkFingerprint';
import {protectionBatchSize} from './contiguousProtection';
import {NavigationBarrier} from './navigationBarrier';
import type {SelectionRect} from '../strokeSelection';

export class ExternalFileConflict extends Error{
  constructor(readonly changedFile:File){
    super('保存先のファイルが別の画面やアプリで更新されています。');
  }
}
type WorkerReply={id:number;ok:boolean;result?:unknown;error?:string};
export type Candidate=Readonly<RecoveryHint&{documentId:string;writerEpochId:string;title:string;protectedThrough:string;updatedAt:number;savedRevisionId:string|null;lastGood:boolean;previousGood:boolean}>;
export type PersistenceState=Readonly<{
  currentRevision:RevisionId|null;savedRevision:RevisionId|null;dirty:boolean;protectionPending:boolean;protectedThrough:string;saving:boolean;recovered:boolean;
  storageError:string|null;backend:string;storagePersisted:boolean|null;storageUsage:number|null;storageQuota:number|null;queueLength:number;
  lastProtectionTime:number|null;lastExplicitSaveTime:number|null;saveDurationMs:number|null;snapshotCaptureMs:number|null;reloadDurationMs:number|null;recoveryDurationMs:number|null;
  lastGood:boolean;previousGood:boolean;offline:boolean;
}>;
type PreviewLayer=NonNullable<WorkEntry["previewLayers"]>[number];
type Pending=Readonly<{selectedLayerId:LayerId;name:string;packet:CoreRecoveryPacketV1;document:CoreDocument;supportedAlgorithms:readonly string[];previewLayers:readonly PreviewLayer[]}>;
type SaveAttachments=()=>((root:CoreDocument['root'])=>Promise<readonly PortableSectionInput[]>);
type OrderedEditorState=()=>Readonly<{selectedLayerId:LayerId;selection:SelectionRect|null}>;
type AnyWindow=Window&typeof globalThis&{showSaveFilePicker?:(options?:unknown)=>Promise<unknown>};

// The snapshot pins immutable block IDs. Yield between bounded batches,
// preserving the original revision even when drawing continues during save.
async function prepareBlocks(doc:CoreDocument,state:Parameters<CoreDocument['blockTransfers']>[0]){
  const blocks=[],transfer:ArrayBuffer[]=[];
  let since=performance.now();
  for(const item of doc.blockTransfers(state,true)){
    blocks.push(item);
    if('bytes' in item)transfer.push(item.bytes.buffer as ArrayBuffer);
    if(blocks.length%8===0&&performance.now()-since>5){
      await new Promise<void>(resolve=>setTimeout(resolve,0));since=performance.now();
    }
  }
  return {blocks,transfer};
}
// The normal worker can be dead or stalled behind a storage write. Never give
// this short-lived encoder ownership of the journal or clear its error state.
async function encodeRescue(payload:Record<string,unknown>,transfer:Transferable[]){
  const encoder=new Worker(workerUrl,{type:'module'});
  let timer:ReturnType<typeof setTimeout>|undefined;
  try{
    return await new Promise<{bytes:Uint8Array}>((resolve,reject)=>{
      timer=setTimeout(()=>reject(Error('救出用ファイルの作成が応答しません。再試行してください。')),180_000);
      encoder.onerror=event=>reject(Error(event.message||'救出用ファイルを作成できません。'));
      encoder.onmessageerror=()=>reject(Error('救出用ファイルを受信できません。'));
      encoder.onmessage=({data}:MessageEvent<WorkerReply>)=>{
        const result=data.result as {bytes?:unknown}|undefined;
        if(data.id!==1||!data.ok||!(result?.bytes instanceof Uint8Array)||!result.bytes.length){
          reject(Error(data.error||'救出用ファイルを確認できません。'));return;
        }
        resolve({bytes:result.bytes});
      };
      encoder.postMessage({id:1,type:'encode-save',...payload},transfer);
    });
  }finally{clearTimeout(timer);encoder.terminate();}
}

type LibraryRead=Awaited<ReturnType<typeof loadLibraryWork>>;
function* prepareWork({snapshot,blocks,...rest}:LibraryRead,copy=false){
  const source=copy?namedSnapshot(snapshot,rest.entry.name.slice(0,108)+'（復元コピー）',crypto.randomUUID()):snapshot;
  const document=yield* CoreDocument.restoreSteps({snapshot:source,consumeBlocks:true,
    blockPayloads:new Map(blocks.map(b=>[b.id,b.bytes]))});
  return {...rest,document};
}
// Large foreground reads (including works outside the preload budget) also
// yield to input. No writer can be attached until the final dependency check.
async function openWork(raw:LibraryRead,copy:boolean){
  const steps=prepareWork(raw,copy);
  for(;;){
    const end=performance.now()+8;
    do{
      const step=steps.next();
      if(step.done)return step.value;
    }while(performance.now()<end);
    await new Promise<void>(resolve=>setTimeout(resolve,0));
  }
}

export class PersistenceCoordinator{
  private destroyed=false;private workerFailure:Error|null=null;private navigationSequence=0;private navigationPending=0;
  private readonly navigationBarrier=new NavigationBarrier();
  private readonly worker=new Worker(workerUrl,{type:'module'});private nextId=1;private readonly pendingRequests=new Map<number,{resolve:(value:any)=>void;reject:(reason?:unknown)=>void}>();
  private queue:Pending[]=[];private idleHandle:number|null=null;private activeDrain:Promise<void>|null=null;private controller:Readonly<{document:CoreDocument;selectedLayerId:LayerId}>|null=null;
  private saveAttachmentProvider:SaveAttachments|null=null;
  setSaveAttachmentProvider(provider:SaveAttachments|null){this.saveAttachmentProvider=provider;}
  private preserved:PreservedPortableData|undefined;private selection:SelectionRect|null=null;private fileHandle:unknown=null;private externalFingerprint:string|null=null;private stateValue:PersistenceState=Object.freeze({
    currentRevision:null,savedRevision:null,dirty:true,protectionPending:false,protectedThrough:'0',saving:false,recovered:false,storageError:null,backend:'未初期化',
    storagePersisted:null,storageUsage:null,storageQuota:null,queueLength:0,lastProtectionTime:null,lastExplicitSaveTime:null,saveDurationMs:null,snapshotCaptureMs:null,reloadDurationMs:null,recoveryDurationMs:null,lastGood:false,previousGood:false,offline:!navigator.onLine,
  });
  constructor(private readonly onChange:(state:PersistenceState)=>void=()=>{}){
    this.worker.onmessage=(event:MessageEvent<WorkerReply>)=>{const pending=this.pendingRequests.get(event.data.id);if(!pending)return;this.pendingRequests.delete(event.data.id);event.data.ok?pending.resolve(event.data.result):pending.reject(new Error(event.data.error??'Persistence Worker error'));};
    this.worker.onerror=event=>this.failWorker(new Error(event.message||'作品の保護処理が停止しました。'));
    this.worker.onmessageerror=()=>this.failWorker(new Error('作品の保護処理との通信に失敗しました。'));
    addEventListener('online',this.onlineState);addEventListener('offline',this.onlineState);addEventListener('beforeunload',this.beforeUnload);document.addEventListener('visibilitychange',this.visibility,{capture:true});addEventListener('pagehide',this.pagehide,{capture:true});
  }
  get state(){return this.stateValue;}get preservedData(){return this.preserved;}
  // A new blank has no transferred pixel buffers. Its immutable base can
  // be retried unchanged while later edits remain in the normal FIFO.
  private blankBase:Record<string,unknown>|null=null;
  private binding:Promise<void>|null=null;
  private bindBlank(){
    if(this.binding)return this.binding;
    if(!this.blankBase)return Promise.resolve();
    const failures=this.storageFailures;
    const job=this.request('init',this.blankBase).then(result=>{
      this.blankBase=null;
      this.patch({backend:String(result.backend??'unknown'),lastGood:Boolean(result.lastGood),
        previousGood:Boolean(result.previousGood),protectionPending:this.queue.length>0,
        ...(this.storageFailures===failures?{storageError:null}:{})});
    }).catch(error=>{
      this.patch({storageError:message(error),protectionPending:true});
      this.scheduleRetry();
    }).finally(()=>{this.binding=null;});
    this.binding=job;
    return job;
  }
  readonly resume=resumeReader(()=>new Worker(workerUrl,{type:'module'}),getWork,prepareWork);
  private readonly links=new WeakMap<CoreDocument,{link:JournalLink;projectionEpoch?:string}>();
  canLink(doc:CoreDocument){
    return this.links.get(doc)?.link.parent.revisionId===doc.head&&doc.commitSequence===0n;
  }
  async initialize(controller:Readonly<{document:CoreDocument;selectedLayerId:LayerId}>,savedRevision:RevisionId|null=null,preserved?:PreservedPortableData,recovered=false,selection:SelectionRect|null=null,newBlank=false,background=false){
    this.resume.cancel();
    // A previous document's Undo/Redo head write must not cross this switch.
    await this.flushPrepared();this.queue=[];this.controller=controller;this.preserved=preserved;this.selection=selection;const document=controller.document;
    const resume=!recovered&&!newBlank&&!savedRevision&&this.canLink(document)?this.links.get(document):null;
    if(resume){
      const result=await this.request('init-linked',{...resume,documentId:document.root.documentId,writerEpochId:document.writerEpochId});
      this.links.delete(document);
      this.initialized(document,savedRevision,recovered,result);
      void this.storageStatus(true);
      return;
    }
    const snapshot=document.capturePersistenceSnapshot();
    // Stage raster copies in the unpublished writer's own directory. Wait for
    // verification before copying the next group, including on slow tablets.
    const identity={documentId:document.root.documentId,writerEpochId:document.writerEpochId};
    const staged=snapshot.blocks.length>16;
    if(staged){
      for(let i=0;i<snapshot.blocks.length;i+=16){
        const group=await prepareBlocks(document,{...snapshot,blocks:snapshot.blocks.slice(i,i+16)});
        await this.request('init-blocks',{...identity,blocks:group.blocks,offset:i},group.transfer);
      }
    }
    const {blocks,transfer}=staged?{blocks:[],transfer:[]}:await prepareBlocks(document,snapshot);
    // Quota information is independent of durable storage and binding.
    // An actual failed write still rejects initialization.
    void this.storageStatus(true);
    const payload={documentId:document.root.documentId,writerEpochId:document.writerEpochId,snapshot,blocks,staged,savedRevisionId:savedRevision,...(newBlank?{newBlank,selectedLayerId:controller.selectedLayerId,preserved,selection}:{})};
    if(background&&newBlank&&!snapshot.blocks.length&&!savedRevision&&!recovered){
      this.blankBase=payload;
      this.patch({currentRevision:document.head,savedRevision:null,protectedThrough:'0',backend:'準備中',
        recovered:false,storageError:null,queueLength:0,protectionPending:true,saving:false,
        lastProtectionTime:null,lastExplicitSaveTime:null,saveDurationMs:null,snapshotCaptureMs:null,
        recoveryDurationMs:null,lastGood:false,previousGood:false});
      void this.bindBlank();
      return;
    }
    const result=await this.request('init',payload,transfer);
    this.initialized(document,savedRevision,recovered,result);
  }
  private initialized(document:CoreDocument,savedRevision:RevisionId|null,recovered:boolean,result:Record<string,unknown>){
    this.patch({currentRevision:document.head,savedRevision,protectedThrough:String(result.protectedThrough??'0'),backend:String(result.backend??'unknown'),recovered,
      storageError:null,queueLength:0,protectionPending:false,saving:false,
      lastProtectionTime:null,lastExplicitSaveTime:null,saveDurationMs:null,snapshotCaptureMs:null,recoveryDurationMs:null,lastGood:Boolean(result.lastGood),previousGood:Boolean(result.previousGood)});
  }
  // Once a packet cannot be constructed, keep its exact handoff and every
  // successor. No later packet or head pointer may bypass a missing revision.
  private captures:{document:CoreDocument;handoff:PersistenceHandoff;selectedLayerId:LayerId}[]=[];
  private capturePending(){
    while(this.captures.length){
      const {document,handoff,selectedLayerId}=this.captures[0]!;
      try{
        const packet=document.captureRecoveryPacket(handoff);
        this.queue.push(Object.freeze({document,packet,selectedLayerId,
          name:document.revision(handoff.resultRevisionId).root.name,
          supportedAlgorithms:runtimeSupportedAlgorithms(packet),
          previewLayers:previewLayersFor(document,handoff.resultRevisionId)}));
        this.captures.shift();
      }catch(error){
        this.patch({storageError:message(error),protectionPending:true,currentRevision:document.head});
        this.scheduleRetry();return false;
      }
    }
    return true;
  }
  noteCommit(document:CoreDocument,handoff:PersistenceHandoff){
    const selectedLayerId=this.controller?.selectedLayerId??document.root.rootLayerIds[0]!;
    this.captures.push({document,handoff,selectedLayerId});
    if(this.captures.length===1&&!this.capturePending())return;
    this.patch({currentRevision:document.head,protectionPending:true});
    this.schedule();
  }
  noteNavigation(document:CoreDocument){
    const sequence=++this.navigationSequence,revisionId=document.head,redoIds=document.redoRevisionIds;
    this.navigationPending++;
    this.patch({currentRevision:revisionId,protectionPending:true});
    // Use the commit-only barrier here: the public flushPrepared also waits for
    // navigation jobs and would deadlock if a job waited for itself.
    const write=this.flushCommitted().then(()=>{
      if(this.controller?.document!==document||sequence!==this.navigationSequence||document.head!==revisionId)return;
      return this.request('set-head',{
        revisionId,redoIds,name:document.root.name,width:document.root.width,height:document.root.height,
        selectedLayerId:this.controller?.selectedLayerId,previewLayers:previewLayersFor(document,revisionId),
      });
    }).catch(error=>{this.patch({storageError:message(error)});this.scheduleRetry();}).finally(()=>{
      this.navigationPending--;
      this.patch({protectionPending:this.queue.length>0||this.navigationPending>0||this.activeDrain!==null});
    });
    this.navigationBarrier.track(write);
  }
  private async flushCommitted(){
    this.cancelIdle();
    await this.drain();
    if(this.blankBase||this.captures.length||this.stateValue.storageError||this.queue.length)
      throw new Error(this.stateValue.storageError??'自動保存が完了していません。');
  }
  async flushPrepared(){
    // Navigation state itself is durable data: finish set-head after the raster
    // journal, including a new Undo/Redo issued while an older write completes.
    do{
      await this.flushCommitted();
      await this.navigationBarrier.waitUntilIdle();
    }while(this.navigationPending>0||this.captures.length>0||this.queue.length>0||this.activeDrain!==null);
    if(this.stateValue.storageError)throw new Error(this.stateValue.storageError);
  }
  async listWorks():Promise<{works:WorkEntry[];lastWorkId:string|null}>{return this.request('library-list',{});}
  async bindWork(expectedEpoch:string|null=null,expectedThrough?:string){if(!this.controller)throw new Error('作品が開かれていません。');return this.request('library-bind',{selectedLayerId:this.controller.selectedLayerId,expectedEpoch,expectedThrough,preserved:this.preserved,selection:this.selection});}
  // Called after a successful switch barrier. Keep the original document,
  // picker and writer together without duplicating the raster in a rollback.
  captureWriter(){
    const {controller,preserved,selection,stateValue,fileHandle,externalFingerprint}=this;
    return async()=>{
      if(!controller)throw Error('元の保存先を確認できません。');
      const doc=controller.document;
      await this.binding;
      await this.request('resume-writer',{documentId:doc.root.documentId,writerEpochId:doc.writerEpochId,
        revisionId:doc.head,protectedThrough:doc.commitSequence.toString()});
      this.cancelRetry();this.blankBase=null;this.controller=controller;this.preserved=preserved;this.selection=selection;
      this.fileHandle=fileHandle;this.externalFingerprint=externalFingerprint;
      this.patch(stateValue);
    };
  }
  async rescueOptions(documentId:string):Promise<{picture:string|null;backup:boolean}>{
    return this.request('rescue-options',{documentId});
  }
  async loadWork(documentId:string,mode:'normal'|'light'|'previous'|'prefix'|'export'|'picture'='normal',pictureRevision?:string){
    if(mode!=='normal')this.resume.cancel();
    if(mode==='picture'){
      const entry=await getWork(documentId);
      if(!entry||entry.trashedAt)throw Error('作品が見つかりません。');
      const opened=await pictureCopy(entry,async surfaceId=>(await this.request('rescue-layer',
        {documentId,surfaceId,pictureRevision,writerEpochId:entry.writerEpochId,revisionId:entry.revisionId})).tiles);
      return {entry,opened,fallback:true};
    }
    let raw=await this.resume.take(documentId);
    const fork=mode==='previous'||mode==='prefix'||mode==='light';
    if(!raw){
      const loaded:LibraryRead=await this.request('library-load',{documentId,strictHead:true,
        skipProjection:mode!=='normal',previousOnly:mode==='previous',prefixOnly:mode==='prefix'});
      // Fork before hydrating. Never attach a writer to a damaged original.
      raw=await openWork(loaded,fork||loaded.fallback);
    }
    const {document}=raw,copy=fork||raw.fallback;
    if(mode==='normal'&&!copy&&(raw.link?.segments.length??0)<4096&&
      document.head===raw.entry.revisionId&&document.root.documentId===documentId){
      const link=linkFrom(raw.entry,raw.link,document.writerEpochId,document.redoRevisionIds);
      this.links.set(document,raw.projectionEpoch?{link,projectionEpoch:raw.projectionEpoch}:{link});
    }
    const selected=raw.entry.selectedLayerId as LayerId;return {opened:{document,selectedLayerId:document.root.hasLayer(selected)?selected:document.root.rootLayerIds[0]!,preserved:raw.entry.preserved??{manifestExtras:{},optionalSections:[]},generationId:copy?'copy':'library',snapshotRevisionId:document.head,selection:raw.fallback?null:raw.entry.selection??null,projectionCache:raw.projectionCache??undefined} as PortableOpenResult,entry:raw.entry as WorkEntry,fallback:Boolean(raw.fallback)};}
  // Export the verified library snapshot without binding a writer or using
  // attachments and file handles from the previously active editor.
  async exportLoadedWork(opened:PortableOpenResult){
    const {document,selectedLayerId,preserved,selection}=opened;
    const snapshot=document.captureSaveSnapshot(document.head,document.commitSequence);
    const {blocks,transfer}=await prepareBlocks(document,snapshot);
    const {bytes}=await this.request('encode-save',{snapshot,blocks,selectedLayerId,preserved,selection,
      generationId:crypto.randomUUID(),createdAt:Date.now(),rescue:true},transfer);
    downloadBlob(bytes,'Illustro-recovery.illustro');
  }
  private readonly previews=previewChannel(()=>new Worker(previewUrl,{type:'module'}));
  readThumbnail(documentId:string,revisionId:string,size?:PreviewSize){return getWorkThumbnail(documentId,revisionId,size);}
  repairThumbnail(documentId:string,revisionId:string,force=false,manual=false){
    return this.previews.send<{state:'pending'|'complete'|'current'|'unavailable'}>(
      'library-preview-step',{documentId,revisionId,force,manual});
  }
  async renameWork(documentId:string,name:string){await this.request('library-rename',{documentId,name});}
  async deleteWork(documentId:string){await this.request('library-delete',{documentId});}
  async restoreWork(documentId:string){await this.request('library-restore',{documentId});}
  async purgeWork(documentId:string){await this.request('library-purge',{documentId});}
  async resetWorks(){
    await this.flushPrepared();
    await this.request('library-reset',{});
    this.controller=null;this.queue=[];this.preserved=undefined;this.selection=null;this.fileHandle=null;this.externalFingerprint=null;
    this.patch({currentRevision:null,savedRevision:null,protectedThrough:'0',queueLength:0,protectionPending:false,recovered:false,storageError:null});
  }
  async selectWorkLayer(selectedLayerId:LayerId){const controller=this.controller;await this.flushPrepared();if(controller!==this.controller||controller?.selectedLayerId!==selectedLayerId)return;await this.request('library-selection',{selectedLayerId});}
  async updateSelection(selection:SelectionRect|null){
    this.selection=selection;
    if(this.controller)await this.request('library-editor-selection',{selection});
  }
  async storeThumbnail(documentId:string,revisionId:string,thumbnail:Blob,imported=false){
    const result=await this.previews.send<{stored:boolean}>('library-thumbnail',{documentId,revisionId,thumbnail,imported});
    return result.stored;
  }
  async barrier(){await this.flushPrepared();await this.request('flush',{});if(this.stateValue.storageError)throw new Error(this.stateValue.storageError);}
  private storageFailures=0;
  private retryTimer:number|null=null;
  private retryDelay=500;
  private cancelRetry(){
    if(this.retryTimer!==null)clearTimeout(this.retryTimer);
    this.retryTimer=null;
  }
  private scheduleRetry(){
    if(this.retryTimer!==null||this.destroyed||this.workerFailure||!this.controller)return;
    const owner=this.controller.document;
    this.retryTimer=window.setTimeout(()=>{
      this.retryTimer=null;
      if(this.destroyed||owner!==this.controller?.document||!this.stateValue.storageError)return;
      void this.retry().catch(()=>this.scheduleRetry());
    },this.retryDelay);
    this.retryDelay=Math.min(60_000,this.retryDelay*2);
  }
  private retrying:Promise<void>|null=null;
  retry(){
    if(this.retrying)return this.retrying;
    const job=this.retryCurrent().finally(()=>{this.retrying=null;});
    this.navigationBarrier.track(job);
    this.retrying=job;
    return job;
  }
  private async retryCurrent(){
    this.cancelIdle();
    const failures=this.storageFailures,owner=this.controller;
    if(this.blankBase)await this.bindBlank();
    if(this.blankBase)throw Error(this.stateValue.storageError??'保存先を準備できません。');
    await this.drain();
    if(owner!==this.controller||this.destroyed)throw Error('作品が切り替わり、保存を確認できませんでした。');
    if(this.captures.length||this.queue.length||failures!==this.storageFailures)throw new Error(this.stateValue.storageError??'保存に失敗しました。');
    if(this.controller){
      const d=this.controller.document,revisionId=d.head;
      try{
        await this.request('set-head',{revisionId,redoIds:d.redoRevisionIds,selectedLayerId:this.controller.selectedLayerId,name:d.root.name,width:d.root.width,height:d.root.height,previewLayers:previewLayersFor(d,revisionId)});
      }catch(error){
        if(owner===this.controller&&!this.destroyed){this.patch({storageError:message(error)});this.scheduleRetry();}
        throw error;
      }
      if(owner!==this.controller||d!==this.controller.document||revisionId!==d.head||this.captures.length||this.queue.length||failures!==this.storageFailures)
        throw new Error('作品の状態が変わりました。保存状況を確認してください。');
    }
    this.patch({storageError:null});
  }
  clearFileDestination(){this.fileHandle=null;this.externalFingerprint=null;}
  async listRecoveryCandidates():Promise<readonly Candidate[]>{const result=await this.request('list-recovery',{}) as any;this.applyStorage(result.storage);if(result.backend)this.patch({backend:String(result.backend)});return Object.freeze((Array.isArray(result.candidates)?result.candidates:[]) as Candidate[]);}
  async recover(candidate:Candidate,preview=false){
    const started=performance.now(),result=await this.request('load-recovery',{documentId:candidate.documentId,writerEpochId:candidate.writerEpochId}) as any,blocks=new Map<string,Uint8Array>();
    for(const item of result.blocks as {id:string;bytes:Uint8Array}[])blocks.set(item.id,item.bytes);
    const document=CoreDocument.restore({snapshot:result.snapshot,consumeBlocks:true,blockPayloads:blocks}),selected=document.root.rootLayerIds[0];if(!selected)throw new Error('回復した作品にレイヤーがありません。');
    const projectionCache=isProjectionCache(result.projectionCache)?result.projectionCache:undefined;if(!preview)this.patch({recoveryDurationMs:performance.now()-started,recovered:true});return Object.freeze({document,selectedLayerId:selected,selection:result.selection??null,savedRevision:(candidate.savedRevisionId&&document.hasRevision(candidate.savedRevisionId as RevisionId)?candidate.savedRevisionId as RevisionId:null),projectionCache});
  }
  async downloadLastGood(entry:WorkEntry){
    const {bytes}=await this.request('load-last-good',{documentId:entry.documentId,writerEpochId:entry.writerEpochId});
    downloadBlob(bytes,'Illustro-backup.illustro');
  }
  async reloadLastGood(candidate?:Pick<Candidate,'documentId'|'writerEpochId'>){const payload=candidate?{documentId:candidate.documentId,writerEpochId:candidate.writerEpochId}:{};const raw=await this.request('load-last-good',payload) as any;return this.decodePortable(raw.bytes as Uint8Array);}
  async decodePortable(bytes:Uint8Array):Promise<PortableOpenResult>{
    const started=performance.now(),copy=bytes.slice(),raw=await this.request('decode-portable',{bytes:copy},[copy.buffer as ArrayBuffer]) as any;
    const sections=new Map<string,{descriptor:PortableManifestSection;bytes:Uint8Array}>();for(const item of raw.sections as {descriptor:PortableManifestSection;bytes:Uint8Array}[])sections.set(item.descriptor.id,item);
    const decoded:Object={manifest:raw.manifest,sections},opened=openDecodedPortableDocument(decoded as DecodedPortableFile),projectionCache=isProjectionCache(raw.projectionCache)?raw.projectionCache:undefined;this.patch({reloadDurationMs:performance.now()-started});return Object.freeze({...opened,...(projectionCache?{projectionCache}:{})});
  }
  private fileSaveActive=false;
  private rescueActive=false;
  get rescuing(){return this.rescueActive;}
  private finishSave(rescue:boolean){
    if(rescue)this.rescueActive=false;
    else this.fileSaveActive=false;
    return this.fileSaveActive||this.rescueActive;
  }
  async save(document:CoreDocument,selectedLayerId:LayerId,forceSaveCopy=false,pending?:Promise<RevisionId>,selection:SelectionRect|null|OrderedEditorState=null,report?:(step:string)=>void,rescue=false){
    if(rescue?this.rescueActive:this.stateValue.saving)throw new Error('保存中です。');
    const existingHandle=this.fileHandle,previousFingerprint=this.externalFingerprint;
    const requestedRevision=document.head,requestedThrough=document.commitSequence,old=this.preserved??{manifestExtras:{},optionalSections:[]};
    const suggestedName=safeFileName(document.root.name)+(forceSaveCopy?'（コピー）':'')+'.illustro',started=performance.now();
    if(rescue)this.rescueActive=true;else this.fileSaveActive=true;
    this.patch({saving:true});
    try{
      const w=window as AnyWindow;
      // Open the picker in the user's click, even when an accepted line is still finalizing.
      const picker=!rescue&&(!existingHandle||forceSaveCopy)&&w.showSaveFilePicker
        ? w.showSaveFilePicker({suggestedName,types:[{description:'Illustro作品',accept:{'application/octet-stream':['.illustro']}}]})
          .then(handle=>({handle,error:null}),error=>({handle:null,error}))
        : null;
      report?.(pending?'描画を反映中':picker?'保存先を選択':'作品を準備中');
      // Ordinary pen input can continue while an earlier stroke is finishing.
      // Freeze its editor state at the click. A queued transform or Undo also
      // moves the selection: freeze that state at its ordered boundary, before
      // later input resumes and independently of how long the picker stays open.
      const provider=this.saveAttachmentProvider;
      let attachments=typeof selection==='function'?undefined:provider?.();
      const saveRevision=pending?await pending:requestedRevision;
      let through=requestedThrough;
      if(typeof selection==='function'){
        if(document!==this.controller?.document||document.head!==saveRevision)
          throw Error('保存対象の作品が変わりました。もう一度保存してください。');
        const editor=selection();
        selectedLayerId=editor.selectedLayerId;
        selection=editor.selection;
        // Include edits already undone before this Save in the Redo stack.
        through=document.commitSequence;
        attachments=provider?.();
      }
      const captureStart=performance.now(),snapshot=document.captureSaveSnapshot(saveRevision,through),
        root=document.revision(saveRevision).root,
        snapshotCaptureMs=performance.now()-captureStart,
        generationId=crypto.randomUUID(),createdAt=Date.now();
      const destination=picker?await picker:null;
      if(destination?.error)throw destination.error;
      report?.('作品をまとめています');
      const extras=await attachments?.(root)??[];
      const ids=new Set(extras.map(section=>section.id));
      if(ids.size!==extras.length||extras.some(section=>section.required))
        throw Error('追加の保存データが正しくありません。');
      const preserved:PreservedPortableData={
        manifestExtras:old.manifestExtras,
        optionalSections:[...old.optionalSections.filter(section=>{
          if(ids.has(section.id))return false;
          // The C06 selection state is a complete snapshot. In particular an
          // empty selection must remove the previous file's stale mask bytes.
          if(section.type==='font.asset.v1'&&section.id.startsWith('c10.font.'))return false;
          if(section.type==='selection.index.v1'||section.type==='selection.alpha.v1'||section.type==='selection.alpha.rle.v2')
            return !section.id.startsWith('c06.selection.');
          return true;
        }),...extras]
      };
      const {blocks:blockEntries,transfer}=await prepareBlocks(document,snapshot);
      report?.('作品を変換・検査中');
      const payload={snapshot,blocks:blockEntries,selectedLayerId,generationId,createdAt,preserved,selection,rescue};
      const {bytes}=rescue?await encodeRescue(payload,transfer):await this.request('encode-save',payload,transfer) as {bytes:Uint8Array};
      let output:'picker'|'download';
      report?.('書き込み中');
      if(destination?.handle){
        const same=existingHandle as {isSameEntry?:(other:unknown)=>Promise<boolean>}|null;
        const reuse=existingHandle===destination.handle||await same?.isSameEntry?.(destination.handle)===true;
        const fingerprint=await this.writeExternal(destination.handle,bytes,reuse?previousFingerprint:null,report);
        this.fileHandle=destination.handle;this.externalFingerprint=fingerprint;output='picker';
      }else if(existingHandle&&!forceSaveCopy&&!rescue){
        this.externalFingerprint=await this.writeExternal(existingHandle,bytes,previousFingerprint,report);output='picker';
      }else{downloadBlob(bytes,suggestedName);output='download';}
      // A browser download click cannot confirm that the file was retained by the OS.
      // Only the file-picker path performs read-back verification.
      this.patch({lastExplicitSaveTime:output==='picker'?Date.now():this.stateValue.lastExplicitSaveTime,
        saveDurationMs:performance.now()-started,snapshotCaptureMs,saving:this.finishSave(rescue)});
      return Object.freeze({revisionId:saveRevision,bytes,byteLength:bytes.byteLength,output,generationId,verified:output==='picker'});
    }catch(error){this.patch({saving:this.finishSave(rescue),saveDurationMs:performance.now()-started});throw error;}
  }
  async storeProjectionCheckpoint(cache:ProjectionCacheV1){
    if(!this.controller||this.controller.document.head!==cache.revisionId)return false;
    await this.flushPrepared();if(!this.controller||this.controller.document.head!==cache.revisionId)return false;
    const layers=cache.layers.map(layer=>({surfaceId:layer.surfaceId,pixels:layer.pixels.slice()})),transfer=layers.map(layer=>layer.pixels.buffer as ArrayBuffer);
    await this.request('store-projection-checkpoint',{revisionId:cache.revisionId,width:cache.width,height:cache.height,layers},transfer);return true;
  }
  async storeProjectionDelta(delta:ProjectionCheckpointDeltaV2,consume=false){
    if(!this.controller||this.controller.document.head!==delta.revisionId)return false;
    await this.flushPrepared();if(!this.controller||this.controller.document.head!==delta.revisionId)return false;
    const controller=this.controller,valid=()=>!this.destroyed&&this.controller===controller&&controller.document.head===delta.revisionId,tiles=consume&&delta.ownsPixels?delta.tiles:await cloneProjectionTiles(delta.tiles,valid);
    if(!tiles||!valid())return false;const transfer=[...new Set(tiles.map(tile=>tile.pixels.buffer as ArrayBuffer))];
    // Only monitor input while a large optional checkpoint is actually
    // being encoded. One small hint per burst, no stroke data duplicated.
    let last=-Infinity;
    const hint=(event:Event)=>{
      if(event.type==='pointermove'&&!(event as PointerEvent).buttons)return;
      const now=performance.now();
      if(!this.destroyed&&now-last>=64){last=now;this.worker.postMessage({type:'projection-input'});}
    };
    const events=tiles.length>16&&typeof document!=='undefined'?['pointerdown','pointermove','wheel']:[];
    for(const name of events)document.addEventListener(name,hint,{passive:true,capture:true});
    try{
      await this.request('store-projection-delta',{baseRevisionId:delta.baseRevisionId,replace:delta.replace===true,revisionId:delta.revisionId,width:delta.width,height:delta.height,tileSize:delta.tileSize,surfaceIds:[...delta.surfaceIds],tiles},transfer);
      return true;
    }finally{for(const name of events)document.removeEventListener(name,hint,true);}
  }
  async storageStatus(requestPersistence=false){
    const storage=navigator.storage;let persisted:boolean|null=null,usage:number|null=null,quota:number|null=null;
    try{persisted=storage?.persisted?await storage.persisted():null;if(requestPersistence&&persisted===false&&storage?.persist){try{persisted=await storage.persist();}catch{}}}catch{}
    try{const estimate=storage?.estimate?await storage.estimate():null;usage=estimate?.usage??null;quota=estimate?.quota??null;}catch{}
    this.patch({storagePersisted:persisted,storageUsage:usage,storageQuota:quota});return {persisted,usage,quota};
  }
  destroy(){this.destroyed=true;this.resume.cancel();this.previews.stop();this.cancelRetry();this.cancelIdle();this.failWorker(new Error('作品の保護処理が終了しました。'));this.worker.terminate();removeEventListener('online',this.onlineState);removeEventListener('offline',this.onlineState);removeEventListener('beforeunload',this.beforeUnload);document.removeEventListener('visibilitychange',this.visibility,{capture:true});removeEventListener('pagehide',this.pagehide,{capture:true});}
  private schedule(){if(this.idleHandle!==null||this.activeDrain||this.retryTimer!==null)return;const idle=(window as unknown as {requestIdleCallback?:(fn:()=>void,o?:{timeout:number})=>number}).requestIdleCallback;if(idle)this.idleHandle=idle(()=>{this.idleHandle=null;void this.drain();},{timeout:120});else this.idleHandle=window.setTimeout(()=>{this.idleHandle=null;void this.drain();},60);}
  private cancelIdle(){if(this.idleHandle===null)return;const cancel=(window as unknown as {cancelIdleCallback?:(id:number)=>void}).cancelIdleCallback;if(cancel)cancel(this.idleHandle);else clearTimeout(this.idleHandle);this.idleHandle=null;}
  private async drain(){
    if(this.binding)await this.binding;
    if(this.blankBase)return;
    if(this.activeDrain)return this.activeDrain;
    if(!this.capturePending())return;
    const run=(async()=>{
      while(this.queue.length){
        const count=protectionBatchSize(this.queue),item=this.queue[count-1]!,failures=this.storageFailures;
        // Only block-free strokes can precede the final item. Retry references
        // stay in the queue until the worker verifies the complete prefix.
        try{
          const prior=this.queue.slice(0,count-1).map(({packet,selectedLayerId,supportedAlgorithms})=>
            ({packet,selectedLayerId,supportedAlgorithms}));
          const {blocks,transfer}=await prepareBlocks(item.document,item.packet);
          const result=await this.request('protect',{prior,selectedLayerId:item.selectedLayerId,name:item.name,
            packet:item.packet,blocks,supportedAlgorithms:item.supportedAlgorithms,previewLayers:item.previewLayers},transfer);
          const sequence=item.packet.handoff.commitSequence;
          if(result.documentId!==item.document.root.documentId||result.sequence!==sequence||
             result.protectedThrough!==sequence||this.queue[count-1]!==item)
            throw Error('保存した作品と編集順を確認できません。');
          this.queue.splice(0,count);
          const storage=result.storage;
          this.patch({protectedThrough:sequence,backend:String(result.backend??this.stateValue.backend),
            ...(storage?{storageUsage:storage.usage,storagePersisted:storage.persisted,storageQuota:storage.quota}:{}),
            queueLength:this.queue.length,protectionPending:this.queue.length>0,lastProtectionTime:Date.now(),
            ...(failures===this.storageFailures?{storageError:null}:{})});
        }catch(error){
          this.patch({storageError:message(error),protectionPending:true,queueLength:this.queue.length});
          this.scheduleRetry();
          break;
        }
      }
    })();
    this.activeDrain=run;try{await run;}finally{if(this.activeDrain===run)this.activeDrain=null;if(this.queue.length&&!this.stateValue.storageError)this.schedule();}
  }
  private request(type:string,payload:Record<string,unknown>,transfer:Transferable[]=[]){
    if(this.workerFailure||this.destroyed)return Promise.reject(this.workerFailure??new Error('作品の保護処理が終了しました。'));
    const id=this.nextId++;
    return new Promise<any>((resolve,reject)=>{
      this.pendingRequests.set(id,{resolve,reject});
      try{this.worker.postMessage({id,type,...payload},transfer);}
      catch(error){this.pendingRequests.delete(id);reject(error);}
    });
  }
  private failWorker(error:Error){
    if(this.workerFailure)return;
    this.workerFailure=error;
    for(const pending of this.pendingRequests.values())pending.reject(error);
    this.pendingRequests.clear();
    this.patch({storageError:error.message});
  }
  private patch(patch:Partial<PersistenceState>){
    if(patch.storageError)this.storageFailures++;
    if(patch.storageError===null){
      if(this.captures.length)patch={...patch,storageError:this.stateValue.storageError};
      else {this.cancelRetry();this.retryDelay=500;}
    }
    const next={...this.stateValue,...patch,offline:!navigator.onLine,queueLength:this.queue.length+this.captures.length};
    if(this.navigationPending>0||this.blankBase||next.queueLength)next.protectionPending=true;
    next.dirty=next.savedRevision===null?true:next.currentRevision!==next.savedRevision;
    this.stateValue=Object.freeze(next);this.onChange(this.stateValue);
  }
  private applyStorage(value:unknown){if(!value||typeof value!=='object')return;const x=value as {persisted?:unknown;usage?:unknown;quota?:unknown};this.patch({storagePersisted:typeof x.persisted==='boolean'?x.persisted:null,storageUsage:typeof x.usage==='number'?x.usage:null,storageQuota:typeof x.quota==='number'?x.quota:null});}
  private async writeExternal(handle:unknown,bytes:Uint8Array,expectedFingerprint:string|null,report?:(step:string)=>void){
    type Writable={write:(b:Blob|BufferSource|string)=>Promise<void>;truncate?:(size:number)=>Promise<void>;close:()=>Promise<void>;abort?:()=>Promise<void>};
    const h=handle as {getFile:()=>Promise<File>;createWritable:(options?:{keepExistingData?:boolean})=>Promise<Writable>};if(!h?.getFile||!h?.createWritable)throw new Error('保存先を使用できません。');
    if(expectedFingerprint&&await fingerprintHandle(handle)!==expectedFingerprint)throw new ExternalFileConflict(await h.getFile());
    // encode-save transfers a uniquely owned byte buffer from the Worker. It is
    // not modified while this awaited write and read-back verification run.
    // Avoid cloning a potentially huge native save file before writing it.
    const stable=bytes,writable=await h.createWritable({keepExistingData:false});
    let expectedHash:string;
    try{
      await writable.truncate?.(0);
      // Hash the immutable source while writing. A failed digest aborts before close.
      [expectedHash]=await Promise.all([
        fingerprintOwnedBytes(stable),
        writeNativeChunks(stable,writable)
      ]);
      await writable.truncate?.(stable.byteLength);
      await writable.close();
    }catch(error){try{await writable.abort?.();}catch{}throw error;}
    report?.('保存内容を照合中');
    return await verifyExternalWrite(h,stable,expectedHash);
  }
  // This is a best-effort warning only. Android and background tab termination
  // may bypass beforeunload entirely, so checkpointing continues normally.
  private beforeUnload=(event:BeforeUnloadEvent)=>{
    if(this.destroyed||!this.controller||!needsUnloadWarning(this.stateValue))return;
    event.preventDefault();
    event.returnValue='';
  };
  private visibility=()=>{if(document.visibilityState==='hidden'){this.resume.cancel();void this.flushPrepared().catch(error=>this.patch({storageError:message(error)}));}};private pagehide=()=>{this.resume.cancel();void this.flushPrepared().catch(error=>this.patch({storageError:message(error)}));};private onlineState=()=>this.patch({offline:!navigator.onLine});
}

function previewLayersFor(document:CoreDocument,revisionId:RevisionId):readonly PreviewLayer[]{
  const root=document.revision(revisionId).root;
  return root.rootLayerIds.map(id=>previewLayer(root.getLayer(id),root.groupsForLayer(id)));
}
function runtimeSupportedAlgorithms(packet:CoreRecoveryPacketV1){
  const supported=new Set<string>();for(const operation of packet.revision.command.operations)for(const ref of operation.algorithmVersionRefs)supported.add(ref);return Object.freeze([...supported]);
}
async function fingerprintHandle(handle:unknown){
  const file=await (handle as {getFile:()=>Promise<File>}).getFile();
  return file.size+':'+file.lastModified+':'+await fingerprintFileChunks(file);
}
async function verifyExternalWrite(handle:{getFile:()=>Promise<File>},expected:Uint8Array,expectedHash:string){
  const delays=[0,30,80,160,320,640,1200,2000];
  let lastSize:number|null=null,lastReason='読み戻しできませんでした';
  for(const delay of delays){
    if(delay)await sleep(delay);
    try{
      const file=await handle.getFile();lastSize=file.size;
      if(file.size!==expected.byteLength){lastReason='保存先のサイズが反映待ちです';continue;}
      // Verify every byte indirectly, via the same ordered chunk fingerprint as
      // the encoded source, without loading the entire saved file into RAM.
      const actualHash=await fingerprintFileChunks(file);
      if(actualHash===expectedHash)return file.size+':'+file.lastModified+':'+actualHash;
      lastReason='保存先の内容がまだ反映されていません';
    }catch(error){lastReason=message(error);}
  }
  const sizeText=lastSize===null?'不明':String(lastSize);
  throw new Error('保存先の検証に失敗しました。書き込み後のファイルが端末側で正しく確認できませんでした（確認サイズ '+sizeText+' B / 予定 '+expected.byteLength+' B、'+lastReason+'）。');
}
function sleep(ms:number){return new Promise<void>(resolve=>setTimeout(resolve,ms));}
function downloadBlob(bytes:Uint8Array,name:string){const blob=new Blob([exactBlobBuffer(bytes)],{type:'application/octet-stream'}),url=URL.createObjectURL(blob),anchor=document.createElement('a');anchor.href=url;anchor.download=name;anchor.style.display='none';document.body.append(anchor);anchor.click();anchor.remove();setTimeout(()=>URL.revokeObjectURL(url),30_000);}
function safeFileName(value:string){return (value.trim()||'Illustro作品').replace(/[\\/:*?"<>|\u0000-\u001f]+/g,'_').slice(0,120);}
function message(error:unknown){return error instanceof Error?error.message:String(error);}

export function isProjectionCache(value:unknown):value is ProjectionCache{
  if(!value||typeof value!=='object')return false;
  const x=value as ProjectionCache;
  if(typeof x.revisionId!=='string'||!Number.isSafeInteger(x.width)||!Number.isSafeInteger(x.height)||x.width<1||x.height<1||!Array.isArray(x.layers))return false;
  if(x.version===1)return x.layers.every(layer=>typeof layer?.surfaceId==='string'&&layer.pixels instanceof Uint8Array&&layer.pixels.byteLength===x.width*x.height*4);
  if(x.version!==2||x.tileSize!==128)return false;
  const maxX=Math.ceil(x.width/128),maxY=Math.ceil(x.height/128),surfaces=new Set<string>();
  for(const layer of x.layers){
    if(!layer||typeof layer.surfaceId!=='string'||surfaces.has(layer.surfaceId)||!Array.isArray(layer.tiles))return false;
    surfaces.add(layer.surfaceId);const keys=new Set<string>();
    for(const tile of layer.tiles){
      if(!tile||typeof tile.key!=='string'||!/^\d+,\d+$/.test(tile.key)||keys.has(tile.key)||!(tile.pixels instanceof Uint8Array)||tile.pixels.byteLength!==128*128*4)return false;
      const [tx,ty]=tile.key.split(',').map(Number);if(!Number.isSafeInteger(tx)||!Number.isSafeInteger(ty)||tx<0||ty<0||tx>=maxX||ty>=maxY)return false;
      keys.add(tile.key);
    }
  }
  return true;
}
