import {LINK,validateLink,type JournalLink} from './journalLink';
import {previewLayer} from './previewLayers';
import {coveredWriters,shouldReview,validCount} from './recoveryStatus';
import {needsRecords,recoveryParts,recoveryReader} from './recoveryRecords';
import {StorageQueue} from './storageQueue';
import {transformTile} from './transformTile';
import {ContiguousProtection,protectionBatchSize,MAX_STROKE_BATCH} from './contiguousProtection';
import {hasPixelData} from './pixelPresence';
import {listWorks,getWork,getWorkThumbnail,storeWorkThumbnail,publishWork,updateWork,deleteWork,restoreWork,purgeWork,resetWorkLibrary,isWorkDeleted,lastWorkId,namedSnapshot,type WorkEntry} from './workLibrary';
import {CoreDocument,createCoreRecoveryMerger,validateRasterBlockInput,type CorePersistenceSnapshotV1,type CoreRecoveryPacketV1} from '@illustro/core';
import {decodeIllustroFile,M05_PORTABLE_LIMITS,type PortableSectionInput} from './format';
import {makeEditorState,readEditorState} from './editorState';
import {appendPortableCapabilitySections,encodeVerifiedPortableFile,isPngPreview,KNOWN_REQUIRED_TYPES} from './portable';
import {clampSelectionRect,type SelectionRect} from '../strokeSelection';

type RequestMessage={id:number;type:string;[key:string]:unknown};
type Session={documentId:string;writerEpochId:string;path:string};
type Entry={name:string;kind:'file'|'directory'};
type StoreMode='opfs-sync'|'opfs-async'|'indexeddb';
type ProjectionEncoding='raw-rgba8'|'gzip-rgba8';
type ProjectionIndex=Readonly<{version:1;generationId:string;revisionId:string;width:number;height:number;layers:readonly Readonly<{surfaceId:string;encoding:ProjectionEncoding;rawLength:number}>[]}>;
// Earlier tile indexes could be incomplete after a canvas size change and Undo.
const PROJECTION_DELTA_VERSION=4;
type ProjectionDeltaIndex=Readonly<{version:2|3|typeof PROJECTION_DELTA_VERSION;revisionId:string;width:number;height:number;tileSize:number;surfaceIds:readonly string[];tiles:readonly Readonly<{surfaceId:string;key:string;encoding:ProjectionEncoding;rawLength:number;digest?:string}>[]}>;
type ProjectionCache=Readonly<{version:1;revisionId:string;width:number;height:number;layers:readonly Readonly<{surfaceId:string;pixels:Uint8Array}>[]}>|Readonly<{version:2;verifiedTiles?:true;revisionId:string;width:number;height:number;tileSize:128;layers:readonly Readonly<{surfaceId:string;tiles:readonly Readonly<{key:string;pixels:Uint8Array}>[]}>[]}>;

const out=self as unknown as {postMessage:(value:unknown,transfer?:Transferable[])=>void};
const encoder=new TextEncoder(),decoder=new TextDecoder('utf-8',{fatal:true});
const FRAME_MAGIC=encoder.encode('ILJRNL01'),FRAME_HEADER=12,FRAME_HASH=32,FRAME_LIMIT=64*1024*1024;
const PART_CHARS=4*1024*1024;
const BASE_PARTS='illustro.recovery-base-parts.v1';
type BaseParts={encoding?:'records-v1';schema:typeof BASE_PARTS;documentId:string;writerEpochId:string;snapshotRevisionId:string;name:string;generation:string;hashes:string[]};
let storePromise:Promise<WorkingStore>|null=null,currentSession:Session|null=null;
let libraryWork:WorkEntry|null=null;
let pendingLink:{link:JournalLink;projectionEpoch?:string|undefined}|null=null;
async function linkedSource(link:JournalLink){
  const old=await getWork(link.documentId),p=link.parent;
  if(!old||old.trashedAt||old.writerEpochId!==p.writerEpochId||
     old.protectedThrough!==p.protectedThrough||old.revisionId!==p.revisionId)
    throw Error('この作品は別の画面で更新されています。マイ作品から開き直してください。');
  return old;
}
let staging:{path:string;ids:string[];digests:Map<string,string>}|null=null;
let previewTask:PreviewTask|null=null;
let primed:Awaited<ReturnType<typeof loadLibraryWork>>|undefined;
let justInitializedRoot:Readonly<{documentId:string;writerEpochId:string;revisionId:string;root:CorePersistenceSnapshotV1['revisions'][number]['root']}>|null=null;

const tasks=new StorageQueue<RequestMessage>(async message=>{
  try{await handle(message);}catch(error){reply(message.id,false,undefined,error);}
});
self.onmessage=(event:MessageEvent<RequestMessage>)=>tasks.post(event.data);

// Newly generated document IDs cannot have previous metadata. publishWork
// still checks the current writer inside the same atomic gallery transaction.
async function bindLibrary(store:WorkingStore,message:RequestMessage,fresh=false){
  const session=requireSession(message),cached=justInitializedRoot?.documentId===session.documentId&&justInitializedRoot.writerEpochId===session.writerEpochId?justInitializedRoot:null;
  if(pendingLink?.link.writerEpochId===session.writerEpochId){
    const {link,projectionEpoch}=pendingLink,old=await linkedSource(link);
    if(message.expectedEpoch!==old.writerEpochId||message.expectedThrough!==old.protectedThrough)
      throw Error('作品の保存先が変わりました。開き直してください。');
    const entry:WorkEntry={...old,writerEpochId:session.writerEpochId,protectedThrough:'0',
      previous:link.parent,openedAt:Date.now(),projectionEpoch,redoIds:link.redoIds??[],
      selectedLayerId:uuid(message.selectedLayerId,'selected layer'),
      selection:requestedSelection(message.selection,old.width,old.height)};
    await publishWork(entry,link.parent.writerEpochId,link.parent);
    libraryWork=entry;pendingLink=null;
    return entry;
  }
  // 'init' has already persisted and read-verified the complete root. Reopening the
  // journal and rebuilding Core here was duplicate work on every artwork switch.
  let root:CorePersistenceSnapshotV1['revisions'][number]['root'],revisionId:string,protectedThrough:string;
  if(cached){root=cached.root;revisionId=cached.revisionId;protectedThrough='0';}
  else{
    const loaded=await loadRecovery(store,session);
    const document=CoreDocument.restore({snapshot:loaded.snapshot,blockPayloads:new Map(loaded.blocks.map(b=>[b.id,b.bytes]))});
    const current=document.root;root=loaded.snapshot.revisions.find(revision=>revision.id===document.head)!.root;revisionId=document.head;protectedThrough=loaded.protectedThrough;
    if(current.documentId!==session.documentId)throw new Error('work binding document mismatch');
  }
  const old=fresh?null:await getWork(session.documentId),now=Date.now();
  const entry:WorkEntry={documentId:session.documentId,writerEpochId:session.writerEpochId,revisionId,protectedThrough,
    name:root.name,width:root.width,height:root.height,createdAt:old?.createdAt??root.createdAt,updatedAt:old?.updatedAt??now,openedAt:now,
    selectedLayerId:uuid(message.selectedLayerId,'selected layer'),selection:requestedSelection(message.selection,root.width,root.height),thumbnail:old?.thumbnail??null,thumbnailRevision:old?.thumbnailRevision??null,
    previewLayers:root.rootLayerIds.map(id=>{
      const layer=root.layers.find(layer=>layer.id===id);if(!layer)throw new Error('work binding layer missing');
      return previewLayer(layer,(root.layerGroups??[]).filter(group=>group.members.some(member=>member===id)));
    }),
    previous:old?{writerEpochId:old.writerEpochId,revisionId:old.revisionId,protectedThrough:old.protectedThrough}:null,preserved:message.preserved};
  const expectedHead=typeof message.expectedThrough==='string'?{revisionId,protectedThrough:message.expectedThrough}:undefined;
  await publishWork(entry,typeof message.expectedEpoch==='string'?message.expectedEpoch:null,expectedHead);
  libraryWork=entry;justInitializedRoot=null;
  return entry;
}

async function encodeSave(message:RequestMessage,store?:WorkingStore){
  const snapshot=message.snapshot as CorePersistenceSnapshotV1;if(snapshot?.schema!=='illustro.core.snapshot'||snapshot.schemaVersion!==1)throw new Error('invalid save snapshot');
  const selectedLayerId=uuid(message.selectedLayerId,'selected layer'),blocks=protectionInputs(message.blocks,true),generationId=uuid(message.generationId,'generation id'),createdAt=integer(message.createdAt,'createdAt',0);
  const sectionInputs:PortableSectionInput[]=[{id:'document',type:'document.core.v1',required:true,bytes:encoder.encode(JSON.stringify(snapshot))}];
  appendPortableCapabilitySections(snapshot,sectionInputs);
  const byId=new Map(blocks.map(x=>[x.id,x.bytes]));for(const descriptor of snapshot.blocks){const bytes=byId.get(descriptor.id);if(!bytes)throw new Error('save block dependency missing');sectionInputs.push({id:'block:'+descriptor.id,type:'raster.block.v1',required:true,bytes});}
  const target=snapshot.revisions.find(r=>r.id===snapshot.snapshotRevisionId);if(!target)throw new Error('save target missing');
  sectionInputs.push({id:'editor-state',type:'editor.state.v2',required:false,bytes:encoder.encode(JSON.stringify(
    makeEditorState(selectedLayerId,requestedSelection(message.selection,target.root.width,target.root.height),target.root.width,target.root.height)
  ))});
  const preserved=preservedSections(message.preserved);for(const section of preserved.sections){if(section.required)throw new Error('unknown preserved section cannot be required');if(sectionInputs.some(x=>x.id===section.id))continue;sectionInputs.push(section);}
  // The core snapshot and all required raster blocks were verified above.
  // A rescue copy must not depend on optional working-store caches.
  const saveSession=store&&currentSession?.documentId===target.root.documentId?currentSession:null;
  const allowedRevisions=new Set(snapshot.revisions.map(r=>r.id));
  const [preview,encodedTiles]=await Promise.all([
    // The optional thumbnail can disappear during a library update.
    // Never suppress errors for the document or projection data.
    message.rescue?null:getWorkThumbnail(target.root.documentId,snapshot.snapshotRevisionId).then(async thumbnail=>{
      if(!thumbnail||thumbnail.size>8*1024*1024||thumbnail.type!=='image/png')return null;
      const image=new Uint8Array(await thumbnail.arrayBuffer());
      return isPngPreview(image)?image:null;
    }).catch(()=>null),
    saveSession&&store?loadProjectionDeltaTiles(store,saveSession,allowedRevisions,async(descriptor,bytes)=>{
      // Version 3 authenticates the compressed bytes already validated by the
      // checkpoint writer. Use the validated legacy decoding path otherwise.
      if(!descriptor.digest||descriptor.encoding==='raw-rgba8'&&bytes.byteLength!==descriptor.rawLength)
        throw new Error('projection tile requires decoding');
      return {descriptor,bytes};
    },true):null,
  ]);
  if(preview)sectionInputs.push({id:'render-preview',type:'render.preview.png.v1',required:false,bytes:preview});
  if(encodedTiles){
    const {index,layers}=encodedTiles;
    const sections=index.surfaceIds.map(surfaceId=>({
      surfaceId,tiles:layers.get(surfaceId)!.map(({descriptor,bytes})=>{
        const {key,encoding,rawLength}=descriptor,sectionId='render-cache-tile:'+surfaceId+':'+key;
        sectionInputs.push({id:sectionId,type:'render.cache.tile.v2',required:false,bytes});
        return {key,sectionId,encoding,rawLength};
      }),
    }));
    sectionInputs.push({id:'render-cache',type:'render.cache.index.v2',required:false,bytes:encoder.encode(JSON.stringify({
      version:2,revisionId:index.revisionId,width:index.width,height:index.height,tileSize:128,layers:sections,
    }))});
  }else if(saveSession&&store){
    const checkpoint=await loadProjectionCheckpointRaw(store,saveSession,allowedRevisions);
    if(checkpoint?.version===2){
      const layers=[] as Array<{surfaceId:string;tiles:Array<{key:string;sectionId:string;encoding:ProjectionEncoding;rawLength:number}>}>;
      for(const layer of checkpoint.layers){
        const tiles=[] as Array<{key:string;sectionId:string;encoding:ProjectionEncoding;rawLength:number}>;
        for(const tile of layer.tiles){
          const encoded=await encodeProjectionPixels(tile.pixels),sectionId='render-cache-tile:'+layer.surfaceId+':'+tile.key;
          sectionInputs.push({id:sectionId,type:'render.cache.tile.v2',required:false,bytes:encoded.bytes});
          tiles.push({key:tile.key,sectionId,encoding:encoded.encoding,rawLength:tile.pixels.byteLength});
        }
        layers.push({surfaceId:layer.surfaceId,tiles});
      }
      const index={version:2,revisionId:checkpoint.revisionId,width:checkpoint.width,height:checkpoint.height,tileSize:128,layers};
      sectionInputs.push({id:'render-cache',type:'render.cache.index.v2',required:false,bytes:encoder.encode(JSON.stringify(index))});
    }else if(checkpoint?.version===1){
      const encodedLayers=[] as Array<{surfaceId:string;encoding:ProjectionEncoding;rawLength:number;bytes:Uint8Array}>;
      for(const layer of checkpoint.layers){const encoded=await encodeProjectionPixels(layer.pixels);encodedLayers.push({surfaceId:layer.surfaceId,encoding:encoded.encoding,rawLength:layer.pixels.byteLength,bytes:encoded.bytes});}
      const index={version:1,revisionId:checkpoint.revisionId,width:checkpoint.width,height:checkpoint.height,layers:encodedLayers.map(layer=>({surfaceId:layer.surfaceId,encoding:layer.encoding,rawLength:layer.rawLength,sectionId:'render-cache-layer:'+layer.surfaceId}))};
      sectionInputs.push({id:'render-cache',type:'render.cache.index.v1',required:false,bytes:encoder.encode(JSON.stringify(index))});
      for(const layer of encodedLayers)sectionInputs.push({id:'render-cache-layer:'+layer.surfaceId,type:'render.cache.layer.v1',required:false,bytes:layer.bytes});
    }
  }
  const bytes=await encodeVerifiedPortableFile({generationId,documentId:target.root.documentId,snapshotRevisionId:snapshot.snapshotRevisionId,createdAt,sections:sectionInputs,manifestExtras:preserved.manifestExtras});
  const transfers=[bytes.buffer as ArrayBuffer];reply(message.id,true,{bytes,durationMs:0},undefined,transfers);
}

async function handle(message:RequestMessage){
  // A rescue request is self-contained. It must work with no storage access,
  // including a rejected or blocked attempt to open the working database.
  if(message.type==='encode-save'&&message.rescue===true)return encodeSave(message);
  if(message.type==='library-thumbnail'){
    const stored=await storeWorkThumbnail(uuid(message.documentId,'document id'),String(message.revisionId??''),
      message.thumbnail as Blob,{imported:message.imported===true});
    reply(message.id,true,{stored});return;
  }
  const store=await getStore();
  store.beginRequest();
  switch(message.type){
    case 'library-list':{reply(message.id,true,{works:await listWorks(),lastWorkId:await lastWorkId()});break;}
    // A failed switch must not rewrite an unrelated work to reacquire it.
    case 'resume-writer':{
      const session=readSession(message),row=await getWork(session.documentId);
      if(!row||row.trashedAt||row.writerEpochId!==session.writerEpochId||
         row.revisionId!==message.revisionId||row.protectedThrough!==message.protectedThrough)
        throw Error('元の作品が別の画面で変更されました。マイ作品から開き直してください。');
      pendingLink=null;currentSession=session;libraryWork=row;justInitializedRoot=null;staging=null;
      protectionProofs.clear();
      protectionProofs.set(session.path,new ContiguousProtection<VerifiedHead>(BigInt(row.protectedThrough)));
      reply(message.id,true,{});break;
    }
    case 'library-bind':{reply(message.id,true,await bindLibrary(store,message));break;}
    case 'rescue-options':
    case 'rescue-layer':{
      const entry=await getWork(uuid(message.documentId,'document id'));
      if(!entry||entry.trashedAt)throw Error('作品が見つかりません。');
      const picture=await rescueIndex(store,entry);
      if(message.type==='rescue-options'){
        const saves=await documentSaveState(store,entry.documentId);
        reply(message.id,true,{picture:picture?.index.revisionId??null,backup:saves.lastGood||saves.previousGood});break;
      }
      if(!picture||picture.index.revisionId!==message.pictureRevision||entry.writerEpochId!==message.writerEpochId||entry.revisionId!==message.revisionId)
        throw Error('保存された画像が更新されました。');
      const surface=uuid(message.surfaceId,'layer surface');
      if(!picture.index.surfaceIds.includes(surface))throw Error('レイヤーが見つかりません。');
      const tiles=await rescueTiles(store,picture.path,picture.index,surface);
      reply(message.id,true,{tiles},undefined,tiles.map(t=>t.pixels.buffer as ArrayBuffer));break;
    }
    case 'library-prime':{
      const entry=await getWork(uuid(message.documentId,'document id'));
      if(!entry||entry.trashedAt){reply(message.id,true,false);break;}
      // Speculation is optional. Bound journal, raster and decoded cache
      // independently, even if an old session references many writers.
      let history=6*1024*1024,pixels=24*1024*1024,remaining=1800;
      const bounded:PreviewStore={entries:path=>store.entries(path),cacheBudget:32*1024*1024,
        async get(path){
          if(path.includes('/commits/')&&--remaining<0)throw Error('History budget');
          const bytes=await store.get(path);
          if(bytes){
            if(path.includes('/blocks/'))pixels-=bytes.length;
            else if(!path.includes('/projection'))history-=bytes.length;
            if(history<0||pixels<0)throw Error('Prefetch budget');
          }
          return bytes;
        }};
      primed=await loadLibraryWork(bounded,entry,{strictHead:true});
      // A budget-limited miss must not force a full replay on click.
      if(bounded.cacheTooLarge&&!primed.projectionCache)primed=undefined;
      reply(message.id,true,!!primed);break;
    }
    case 'library-claim':
    case 'library-load':{
      const entry=await getWork(uuid(message.documentId,'document id'));if(!entry)throw new Error('作品が見つかりません。');
      previewTask=null;
      const saved=primed;primed=undefined;
      if(message.type==='library-claim'&&(!saved||entry.trashedAt||saved.entry.documentId!==entry.documentId||
        saved.entry.writerEpochId!==entry.writerEpochId||saved.entry.revisionId!==entry.revisionId||
        saved.entry.protectedThrough!==entry.protectedThrough||saved.entry.name!==entry.name||
        JSON.stringify(saved.entry.redoIds)!==JSON.stringify(entry.redoIds))){
        reply(message.id,true,null);break;
      }
      const loaded=message.type==='library-claim'?{...saved!,entry}:await loadLibraryWork(store,entry,{skipProjection:message.skipProjection===true,
        previousOnly:message.previousOnly===true,prefixOnly:message.prefixOnly===true,strictHead:message.strictHead===true});
      const {projectionCache}=loaded;
      const transfers:Transferable[]=loaded.blocks.map(block=>block.bytes.buffer as ArrayBuffer);
      for(const layer of projectionCache?.layers??[]){if('pixels' in layer)transfers.push(layer.pixels.buffer as ArrayBuffer);else for(const tile of layer.tiles)transfers.push(tile.pixels.buffer as ArrayBuffer);}
      reply(message.id,true,loaded,undefined,[...new Set(transfers)]);break;
    }
    case 'library-selection':{
      if(libraryWork)await publishCurrent({selectedLayerId:uuid(message.selectedLayerId,'selected layer')});reply(message.id,true,{});break;
    }
    case 'library-editor-selection':{
      if(libraryWork)await publishCurrent({selection:requestedSelection(message.selection,libraryWork.width,libraryWork.height)});
      reply(message.id,true,{});break;
    }
    case 'library-preview-step':{
      const id=uuid(message.documentId,'document id'),entry=await getWork(id);
      if(!entry||entry.trashedAt||!previewRenderer){previewTask=null;reply(message.id,true,{state:'unavailable'});break;}
      if(message.revisionId!==undefined&&message.revisionId!==entry.revisionId||
        message.force!==true&&entry.thumbnailRevision===entry.revisionId&&entry.thumbnail){
        previewTask=null;reply(message.id,true,{state:'current'});break;
      }
      try{
        const manual=message.manual===true;
        if(!previewTask||previewTask.documentId!==id||previewTask.revisionId!==entry.revisionId||
          previewTask.writerEpochId!==entry.writerEpochId||previewTask.manual!==manual){
          previewTask=null;
          previewTask={documentId:id,revisionId:entry.revisionId,writerEpochId:entry.writerEpochId,
            token:entry.thumbnailToken??null,manual,
            advance:previewRenderer(entry,previewSources(store,entry,manual))};
        }
        if(previewTask.token!==(entry.thumbnailToken??null)){
          previewTask=null;reply(message.id,true,{state:'current'});break;
        }
        const image=await previewTask.advance();
        if(!image){reply(message.id,true,{state:'pending'});break;}
        const token=previewTask.token;
        previewTask=null;
        const stored=await storeWorkThumbnail(id,entry.revisionId,image,{ifToken:token});
        reply(message.id,true,{state:stored?'complete':'current'});
      }catch(error){previewTask=null;console.warn('Deferred saved-preview reconstruction:',error);reply(message.id,true,{state:'unavailable'});}
      break;
    }
    case 'library-rename':{
      const id=uuid(message.documentId,'document id'),name=String(message.name??'').trim().slice(0,120);if(!name)throw new Error('作品名を入力してください。');
      await updateWork(id,entry=>({...entry,name,updatedAt:Date.now()}));if(libraryWork?.documentId===id)libraryWork={...libraryWork,name};reply(message.id,true,{});break;
    }
    case 'library-delete':{
      const id=uuid(message.documentId,'document id');
      await deleteWork(id);
      if(libraryWork?.documentId===id)libraryWork=null;
      // C05: keep OPFS journals so the user can restore from Trash.
      reply(message.id,true,{trashed:true});break;
    }
    case 'library-restore':{
      const id=uuid(message.documentId,'document id');
      await restoreWork(id);reply(message.id,true,{restored:true});break;
    }
    case 'library-purge':{
      const id=uuid(message.documentId,'document id'),work=await getWork(id);
      if(!work?.trashedAt)throw Error('完全削除はゴミ箱にある作品だけ実行できます。');
      // Delete recovery data first; leave the catalog until this finishes.
      await store.removeTree('m05/sessions/'+id);
      await store.removeTree('m05/documents/'+id);
      await purgeWork(id);
      if(libraryWork?.documentId===id)libraryWork=null;
      reply(message.id,true,{purged:true});break;
    }
    case 'library-reset':{
      // Debug-only full initialization: remove internal works AND recovery files,
      // so a deleted artwork cannot reappear under the Resume section.
      try{await store.removeTree('m05');}catch(error){
        if(!(error instanceof DOMException&&error.name==='NotFoundError'))throw error;
      }
      await resetWorkLibrary();
      pendingLink=null;currentSession=null;libraryWork=null;staging=null;justInitializedRoot=null;previewTask=null;protectionProofs.clear();
      reply(message.id,true,{reset:true});break;
    }
    case 'init-linked':{
      // A validated catalog head can reference immutable, already persisted
      // data. Only publish this writer once the renderer has also succeeded.
      const session=readSession(message),link=message.link as JournalLink;
      validateLink(link,session);
      const old=await linkedSource(link),now=Date.now(),{path,documentId,writerEpochId}=session;
      if(await store.exists(path+'/base.frame'))throw Error('writer already exists');
      const meta={version:1,documentId,writerEpochId,createdAt:now,updatedAt:now,
        savedRevisionId:null,parent:link.parent,title:old.name};
      const [saves]=await Promise.all([documentSaveState(store,documentId),(async()=>{
        await putVerified(store,path+'/base.frame',await frameJson(link));
        await putVerified(store,path+'/meta.frame',await frameJson(meta));
      })()]);
      const projectionEpoch=message.projectionEpoch===old.writerEpochId||message.projectionEpoch===old.projectionEpoch||
        message.projectionEpoch===old.previous?.writerEpochId
        ?message.projectionEpoch as string|undefined:undefined;
      currentSession=session;pendingLink={link,projectionEpoch};
      justInitializedRoot=null;libraryWork=null;staging=null;protectionProofs.clear();
      reply(message.id,true,{backend:store.mode,protectedThrough:'0',...saves});break;
    }
    case 'init-blocks':{
      const {path}=readSession(message),blocks=protectionInputs(message.blocks);
      if(path===currentSession?.path||!blocks.length||blocks.length>16)throw Error('invalid staging request');
      if(message.offset===0){
        if(await store.exists(path+'/base.frame'))throw Error('writer already exists');
        staging={path,ids:[],digests:new Map()};
      }
      if(!staging||staging.path!==path||message.offset!==staging.ids.length)throw Error('invalid staging order');
      await writeBlocks(store,path,blocks,staging.digests);
      for(const block of blocks)staging.ids.push(block.id);
      reply(message.id,true,{});break;
    }
    case 'init':{
      const documentId=uuid(message.documentId,'document id'),writerEpochId=uuid(message.writerEpochId,'writer epoch'),snapshot=message.snapshot as CorePersistenceSnapshotV1,blocks=protectionInputs(message.blocks);
      if(snapshot?.schema!=='illustro.core.snapshot'||snapshot.schemaVersion!==1)throw new Error('invalid recovery base snapshot');
      const path=sessionPath(documentId,writerEpochId);
      const staged=message.staged===true&&staging?.path===path?staging:null;
      if(message.staged===true&&(!staged||blocks.length))throw Error('invalid staged work');
      const ids=staged?staged.ids:blocks.map(block=>block.id);
      if(snapshot.blocks.length!==ids.length||snapshot.blocks.some((block,i)=>block.id!==ids[i]))
        throw Error('incomplete initial raster data');
      const current=snapshot.revisions.find(revision=>revision.id===snapshot.snapshotRevisionId);
      if(!current||current.root.documentId!==documentId||!current.root.rootLayerIds.length)throw new Error('invalid work root');
      const now=Date.now(),savedRevisionId=message.savedRevisionId===null||message.savedRevisionId===undefined?null:uuid(message.savedRevisionId,'saved revision'),meta={version:1,documentId,writerEpochId,createdAt:now,updatedAt:now,savedRevisionId,title:current.root.name};
      // Only an actual newly generated, pixel-free document is eligible.
      // The gallery remains unpublished until both files read back correctly.
      const initialSession={documentId,writerEpochId,path};
      const fresh=message.newBlank===true&&!snapshot.blocks.length&&!savedRevisionId;
      const metaWrite=async()=>putVerified(store,path+'/meta.frame',await frameJson(meta));
      const [saves]=await Promise.all([documentSaveState(store,documentId),
        writeBlocks(store,path,blocks,staged?.digests).then(digests=>
          writeRecoveryBase(store,initialSession,withBlockDigests(snapshot,digests),current.root.name)),
        fresh?metaWrite():undefined]);
      if(!fresh)await metaWrite();
      pendingLink=null;currentSession=initialSession;protectionProofs.clear();libraryWork=null;staging=null;
      justInitializedRoot={documentId,writerEpochId,revisionId:snapshot.snapshotRevisionId,root:current.root};
      if(message.newBlank===true)await bindLibrary(store,message,fresh);
      reply(message.id,true,{backend:store.mode,protectedThrough:'0',...saves});break;
    }
    case 'protect':{
      const session=requireSession(message),packet=message.packet as CoreRecoveryPacketV1,blocks=protectionInputs(message.blocks),supported=new Set(stringArray(message.supportedAlgorithms,'supported algorithms'));
      const prior=(message.prior??[]) as {packet:CoreRecoveryPacketV1;selectedLayerId:string;supportedAlgorithms:string[]}[];
      if(!Array.isArray(prior)||prior.length>=MAX_STROKE_BATCH)throw Error('invalid protection batch size');
      const entries=[...prior,{packet,selectedLayerId:uuid(message.selectedLayerId,'selected layer')}];
      if(entries.length>1&&protectionBatchSize(entries)!==entries.length)throw Error('invalid protection batch order');
      for(const item of prior){
        uuid(item.selectedLayerId,'selected layer');
        validateClosure(item.packet,[],new Set(stringArray(item.supportedAlgorithms,'supported algorithms')));
      }
      validateClosure(packet,blocks,supported);
      const digests=await writeBlocks(store,session.path,blocks);
      const seq=BigInt(packet.handoff.commitSequence);
      let proof=protectionProofs.get(session.path);
      if(!proof){
        proof=new ContiguousProtection<VerifiedHead>(entries[0]!.packet.handoff.commitSequence==='1'?0n:await scanProtected(store,session));
        protectionProofs.set(session.path,proof);
      }
      // Independent files may finish out of order. Never advance the public
      // head until every frame in this contiguous group has been read back.
      await verifiedBatches(entries,item=>item.packet.handoff.commitSequence,async item=>{
        const finalPath=session.path+'/commits/'+item.packet.handoff.commitSequence.padStart(20,'0')+'.frame';
        const bytes=await frameJson(withBlockDigests(item.packet,digests)),existing=await store.get(finalPath);
        if(existing){
          if(await equalDigest(existing,bytes))return;
          let valid=false;try{await unframeJson(existing);valid=true;}catch{}
          if(valid)throw new Error('duplicate recovery packet differs');
        }
        await putVerified(store,finalPath,bytes);
      });
      for(const item of entries){
        const root=item.packet.replacementRoot??libraryWork;
        proof.verified(BigInt(item.packet.handoff.commitSequence),{revisionId:item.packet.revision.id,
          selectedLayerId:item.selectedLayerId,width:root?.width??0,height:root?.height??0});
      }
      const protectedThrough=proof.through;
      if(proof.value){await writeHead(store,session,proof.value.revisionId,protectedThrough);if(libraryWork)await publishCurrent({...proof.value,redoIds:[],protectedThrough:protectedThrough.toString(),updatedAt:Date.now(),...(packet.revision.id===proof.value.revisionId?{previewLayers:parsePreviewLayers(message.previewLayers),...(typeof message.name==='string'?{name:message.name}:{})}:{})});}
      await touchMeta(store,session,undefined,packet.revision.id===proof.value?.revisionId&&typeof message.name==='string'?message.name:undefined);
      reply(message.id,true,{documentId:session.documentId,sequence:seq.toString(),protectedThrough:protectedThrough.toString(),backend:store.mode,storage:protectionStorageInfo()});break;
    }
    case 'set-head':{
      const session=requireSession(message),revisionId=uuid(message.revisionId,'revision id');
      const redoIds=Array.isArray(message.redoIds)?message.redoIds.map(id=>uuid(id,'redo revision')):[];
      await writeHead(store,session,revisionId,protectionProofs.get(session.path)?.through??
        (libraryWork?.writerEpochId===session.writerEpochId?BigInt(libraryWork.protectedThrough):undefined),redoIds);
      await touchMeta(store,session,undefined,typeof message.name==='string'?message.name:undefined);
      if(libraryWork)await publishCurrent({revisionId,redoIds,selectedLayerId:typeof message.selectedLayerId==='string'?uuid(message.selectedLayerId,'selected layer'):libraryWork.selectedLayerId,...(typeof message.name==='string'?{name:message.name}:{}),width:Number(message.width)||libraryWork.width,height:Number(message.height)||libraryWork.height,previewLayers:parsePreviewLayers(message.previewLayers),updatedAt:Date.now()});
      reply(message.id,true,{backend:store.mode});break;
    }
    case 'flush':{
      // The serialized writer already read back every acknowledged frame.
      // Only a cold recovery needs a disk scan.
      const through=currentSession?(protectionProofs.get(currentSession.path)?.through??await scanProtected(store,currentSession)):0n;
      reply(message.id,true,{protectedThrough:through.toString(),backend:store.mode});break;
    }
    case 'store-projection-checkpoint':{
      const session=requireSession(message),revisionId=uuid(message.revisionId,'projection revision'),width=dimension(message.width,'projection width'),height=dimension(message.height,'projection height'),layers=projectionLayerInputs(message.layers,width,height);
      await storeProjectionCheckpoint(store,session,revisionId,width,height,layers);
      reply(message.id,true,{backend:store.mode,revisionId});break;
    }
    case 'store-projection-delta':{
      const session=requireSession(message),revisionId=uuid(message.revisionId,'projection revision'),width=dimension(message.width,'projection width'),height=dimension(message.height,'projection height'),tileSize=integer(message.tileSize,'projection tile size',1),surfaceIds=stringArray(message.surfaceIds,'projection surfaces').map(x=>uuid(x,'projection surface')),tiles=projectionTileInputs(message.tiles,tileSize);
      await storeProjectionDelta(store,session,revisionId,width,height,tileSize,surfaceIds,tiles,message.replace===true,
        message.baseRevisionId===undefined?undefined:uuid(message.baseRevisionId,'projection base'),tasks.checkpointBreak);
      reply(message.id,true,{backend:store.mode,revisionId,tileCount:tiles.length});break;
    }
    case 'list-recovery':{
      const inventory=async()=>{
        const candidates=await listRecoveryCandidates(store);
        reply(message.id,true,{candidates,backend:store.mode,storage:await storageInfo()});
      };
      // The initial discovery is read-only. Opening one work must not wait
      // for a complete inventory of every other work and its old writers.
      if(!currentSession)void inventory().catch(error=>reply(message.id,false,undefined,error));
      else await inventory();
      break;
    }
    case 'load-recovery':{
      const documentId=uuid(message.documentId,'document id'),writerEpochId=uuid(message.writerEpochId,'writer epoch'),session={documentId,writerEpochId,path:sessionPath(documentId,writerEpochId)};
      const loaded=await loadRecovery(store,session,undefined,undefined,{prefixOnly:true}),projectionCache=await loadProjectionCheckpointRaw(store,session,new Set((loaded.snapshot.revisions as readonly {id:string}[]).map(r=>r.id)));const transfers:Transferable[]=[];
      for(const block of loaded.blocks)transfers.push(block.bytes.buffer as ArrayBuffer);
      for(const layer of projectionCache?.layers??[]){if('pixels' in layer)transfers.push(layer.pixels.buffer as ArrayBuffer);else for(const tile of layer.tiles)transfers.push(tile.pixels.buffer as ArrayBuffer);}
      const entry=await getWork(documentId);
      reply(message.id,true,{...loaded,projectionCache,selection:entry?.selection??null},undefined,[...new Set(transfers)]);break;
    }
    case 'encode-save':return encodeSave(message,store);
    case 'activate-last-good':{
      const session=requireSession(message),bytes=uint8(message.bytes,'save bytes');
      // These bytes are owned by this worker. Keep all digest and schema
      // checks, but don't allocate another full payload for each readback.
      const options={knownRequiredTypes:KNOWN_REQUIRED_TYPES,borrowSectionBytes:true};
      await decodeIllustroFile(bytes,options);
      const saveRoot=documentSavePath(session.documentId),lastPath=saveRoot+'/last.illustro',previousPath=saveRoot+'/previous.illustro',candidatePath=saveRoot+'/candidate.illustro';
      await putVerified(store,candidatePath,bytes);
      const previous=(await store.get(lastPath))??(await store.get(session.path+'/saves/last.illustro'));
      if(previous){await decodeIllustroFile(previous,options);await putVerified(store,previousPath,previous);}
      const verified=await putVerified(store,lastPath,bytes);
      await decodeIllustroFile(verified,options);
      await store.remove(candidatePath);await touchMeta(store,session,String(message.savedRevisionId??''));reply(message.id,true,{lastGood:true,previousGood:Boolean(previous),backend:store.mode});break;
    }
    case 'load-last-good':{
      const session=readSession(message),saveRoot=documentSavePath(session.documentId);
      for(const source of ['last','previous'] as const){
        const path='/'+source+'.illustro',bytes=(await store.get(saveRoot+path))??(await store.get(session.path+'/saves'+path));
        if(!bytes)continue;
        try{await decodeIllustroFile(bytes,{knownRequiredTypes:KNOWN_REQUIRED_TYPES,borrowSectionBytes:true});}
        catch{continue;}
        reply(message.id,true,{bytes,source},undefined,[bytes.buffer as ArrayBuffer]);return;
      }
      throw new Error('正常に保存できた作品がありません。');
    }
    case 'decode-portable':{
      const bytes=uint8(message.bytes,'portable bytes'),decoded=await decodeIllustroFile(bytes,{knownRequiredTypes:KNOWN_REQUIRED_TYPES,borrowSectionBytes:true}),projectionCache=await decodeProjectionCache(decoded);
      // The section views share a single transfer. Retained metadata and
      // raster blocks take their own copies during semantic restoration.
      const sections=[...decoded.sections.values()],transfers=[bytes.buffer as ArrayBuffer];
      for(const layer of projectionCache?.layers??[]){if('pixels' in layer)transfers.push(layer.pixels.buffer as ArrayBuffer);else for(const tile of layer.tiles)transfers.push(tile.pixels.buffer as ArrayBuffer);}
      reply(message.id,true,{manifest:decoded.manifest,sections,projectionCache},undefined,[...new Set(transfers)]);break;
    }
    default:throw new Error('unknown persistence worker request');
  }
}

function parsePreviewLayers(value:unknown):NonNullable<WorkEntry['previewLayers']>{
  if(!Array.isArray(value)||value.length>100000)throw new Error('Invalid work preview layers');
  const seen=new Set<string>();return value.map(item=>{
    if(!item||typeof item!=='object')throw new Error('Invalid preview layer');
    const x=item as Record<string,unknown>,surfaceId=uuid(x.surfaceId,'preview surface');
    if(seen.has(surfaceId)||typeof x.visible!=='boolean'||typeof x.opacity!=='number'||!Number.isFinite(x.opacity)||x.opacity<0||x.opacity>1)throw new Error('Invalid preview layer state');
    if(x.baseColor!==undefined&&x.baseColor!=='white')throw new Error('Invalid preview base color');
    seen.add(surfaceId);return {surfaceId,visible:x.visible,opacity:x.opacity,...(x.simpleStack===true?{simpleStack:true as const}:{}),...(x.baseColor==='white'?{baseColor:'white' as const}:{})};
  });
}
// Unlike a preview, a rescue never replays the journal and never substitutes
// an older picture for the chosen revision without a separate explicit choice.
export async function rescueIndex(store:WorkingStore,entry:WorkEntry){
  const layers=entry.previewLayers;
  if(!layers?.length)return null;
  let older:{path:string;index:ProjectionDeltaIndex}|null=null;
  for(const candidate of [entry,entry.projectionEpoch?{writerEpochId:entry.projectionEpoch}:null,entry.previous]){
    if(!candidate)continue;
    try{
      const path=sessionPath(entry.documentId,uuid(candidate.writerEpochId,'epoch'));
      const frame=await store.get(path+'/projection-v2.frame');if(!frame)continue;
      const index=parseProjectionDeltaIndex(await unframeJson(frame));
      if(index.version!==PROJECTION_DELTA_VERSION||index.tileSize!==128||
        index.width!==entry.width||index.height!==entry.height||index.surfaceIds.length!==layers.length||
        !index.tiles.length||new Set(index.surfaceIds).size!==layers.length||
        !layers.every((layer,i)=>layer.surfaceId===index.surfaceIds[i])||
        !index.tiles.every(tile=>tile.digest&&index.surfaceIds.includes(tile.surfaceId)))continue;
      if(index.revisionId===entry.revisionId)return {path,index};
      older??={path,index};
    }catch{/* The original work is never edited by a rescue. */}
  }
  return older;
}
export async function rescueTiles(store:WorkingStore,path:string,index:ProjectionDeltaIndex,surfaceId:string){
  const tiles:{key:string;pixels:Uint8Array}[]=[];
  for(const d of index.tiles){
    if(d.surfaceId!==surfaceId)continue;
    const bytes=await store.get(path+'/projection-v2/'+surfaceId+'/'+tileFileName(d.key,d.digest)+'.bin');
    if(!bytes||!d.digest||await digestHex(bytes)!==d.digest)throw Error('保存画像の一部を確認できません。');
    tiles.push({key:d.key,pixels:await decodeProjectionPixels(bytes,d.encoding,d.rawLength)});
  }
  return tiles;
}
type PreviewStore=Pick<WorkingStore,'get'|'entries'>&{cacheBudget?:number;cacheTooLarge?:boolean};
type PreviewTask={
  documentId:string;revisionId:string;writerEpochId:string;token:string|null;manual:boolean;
  advance:()=>Promise<Blob|null>;
};
export type PreviewProjection={
  surfaceIds:readonly string[];
  read:(surfaceId:string,tx:number,ty:number)=>Promise<Uint8Array>;
};
export type PreviewSources=ReturnType<typeof previewSources>;
// The dedicated preview worker installs the rendering code. Keep brush replay
// and the export compositor out of the startup path for the autosave worker.
type PreviewRenderer=(entry:WorkEntry,sources:PreviewSources)=>PreviewTask['advance'];
let previewRenderer:PreviewRenderer|undefined;
export function installPreviewRenderer(renderer:PreviewRenderer){previewRenderer=renderer;}

export function previewSources(store:PreviewStore,entry:WorkEntry,manual:boolean){
  const {documentId,writerEpochId,width,height,revisionId,protectedThrough}=entry;
  const session={documentId,writerEpochId,path:sessionPath(documentId,writerEpochId)};
  dimension(width,'preview width');dimension(height,'preview height');
  // Reading a full history for every gallery item can exhaust a tablet.
  // A bounded replay is optional and never switches to an older revision.
  async function journal(metadataOnly:boolean){
    const limit=metadataOnly?(manual?4096:1024):(manual?2048:256);
    if(!/^\d{1,20}$/.test(protectedThrough)||Number(protectedThrough)>limit)throw Error('Preview replay limit');
    const mb=1024*1024;
    let jsonBytes=(manual?16:4)*mb,blockBytes=(manual?48:16)*mb,strokeBytes=(manual?64:24)*mb;
    const pending=new Map<string,number>();
    const bounded:PreviewStore={
      entries:path=>store.entries(path),
      async get(path){
        const file=await store.get(path);
        if(file){
          if(path.includes('/blocks/'))blockBytes-=file.length;
          else if(metadataOnly&&path.includes('/commits/')){
            strokeBytes-=file.length;
            pending.set(path.split('/').at(-1)!,file.length);
          }else jsonBytes-=file.length;
          if(jsonBytes<0||blockBytes<0||strokeBytes<0)throw Error('Preview byte budget exceeded');
        }
        return file;
      }
    };
    // Keep revision ancestry and layer changes for Undo and branching.
    // Verified brush-only packets cannot change the stack. Discard their
    // samples immediately, as finished pixels come from the projection.
    function stylePacket(packet:CoreRecoveryPacketV1){
      const filename=packet.handoff.commitSequence.padStart(20,'0')+'.frame';
      const bytes=pending.get(filename);if(bytes===undefined)throw Error('Preview commit mismatch');
      pending.delete(filename);
      const {revision}=packet;
      if(!packet.layerStates.length&&!packet.blocks.length&&!packet.replacementRoot&&
        revision.command.operations.every(op=>op.kind==='brush.stroke')){
        return {...packet,tileChanges:[],revision:{...revision,command:{...revision.command,operations:[]}}};
      }
      jsonBytes-=bytes;if(jsonBytes<0)throw Error('Preview style budget exceeded');
      return packet;
    }
    const loaded=await loadRecovery(bounded,session,revisionId,protectedThrough,metadataOnly?{metadataOnly:stylePacket}:{});
    const root=loaded.snapshot.revisions.find(r=>r.id===revisionId)?.root;
    if(!root||root.width!==width||root.height!==height||root.documentId!==documentId)
      throw Error('Saved preview identity mismatch');
    return {root,loaded};
  }
  return {
    projection:async()=>{
      // OPFS may expose a new, still-empty cache file during publication.
      // The previous cache must also match the exact requested revision.
      for(const epoch of new Set([writerEpochId,entry.projectionEpoch,entry.previous?.writerEpochId])){
        if(!epoch||!isUuid(epoch))continue;
        try{
          const image=await previewProjection(store,sessionPath(documentId,epoch),entry,manual);
          if(image)return image;
        }catch{/* The verified journal is independent of optional image data. */}
      }
      return null;
    },
    metadata:async()=>(await journal(true)).root,
    async replay(){
      const {loaded}=await journal(false);
      return CoreDocument.restore({snapshot:loaded.snapshot,consumeBlocks:true,
        blockPayloads:new Map(loaded.blocks.map(block=>[block.id,block.bytes]))});
    },
  };
}

async function previewProjection(store:PreviewStore,path:string,entry:WorkEntry,manual:boolean):Promise<PreviewProjection|null>{
  const {width,height,revisionId}=entry;
  const matches=(x:ProjectionDeltaIndex|ProjectionIndex)=>x.width===width&&x.height===height&&x.revisionId===revisionId;
  const frame=await store.get(path+'/projection-v2.frame');
  const empty=new Uint8Array(128*128*4);
  if(frame){
    const index=parseProjectionDeltaIndex(await unframeJson(frame));
    if(matches(index)&&index.version===PROJECTION_DELTA_VERSION&&index.tileSize===128){
      const surfaces=new Set(index.surfaceIds);
      if(surfaces.size!==index.surfaceIds.length)throw Error('Duplicate preview surface');
      const lookup=new Map<string,typeof index.tiles[number]>();
      for(const tile of index.tiles){
        const [x,y]=parseTileKey(tile.key);
        if(!tile.digest||!surfaces.has(tile.surfaceId)||x*128>=width||y*128>=height||tile.key!==x+','+y)
          throw Error('Invalid saved preview tile');
        lookup.set(tile.surfaceId+':'+tile.key,tile);
      }
      // Keep only descriptors and the currently composited tile in memory.
      return {surfaceIds:index.surfaceIds,async read(id,x,y){
        const d=lookup.get(id+':'+x+','+y);
        if(!d)return empty;
        const bytes=await store.get(path+'/projection-v2/'+id+'/'+tileFileName(d.key,d.digest)+'.bin');
        if(!bytes||await digestHex(bytes)!==d.digest)throw Error('Saved preview tile failed verification');
        return decodeProjectionPixels(bytes,d.encoding,d.rawLength);
      }};
    }
  }
  const old=await store.get(path+'/projection.frame');
  if(!old)return null;
  const legacy=parseProjectionIndex(await unframeJson(old));
  if(!matches(legacy)||width*height*4*legacy.layers.length>(manual?48:16)*1024*1024)return null;
  // Legacy files are entire layers. Bound expanded data before decoding.
  const layers=new Map(legacy.layers.map(layer=>[layer.surfaceId,layer]));
  const images=new Map<string,Uint8Array>();
  return {surfaceIds:[...layers.keys()],async read(id,x,y){
    let source=images.get(id);
    if(!source){
      const layer=layers.get(id),file=await store.get(path+'/projection-data/'+legacy.generationId+'/'+id+'.bin');
      if(!file||!layer)throw Error('Legacy preview layer is missing');
      source=await decodeProjectionPixels(file,layer.encoding,layer.rawLength);
      images.set(id,source);
    }
    const pixels=new Uint8Array(128*128*4),w=Math.min(128,width-128*x),h=Math.min(128,height-128*y);
    for(let row=0;row<h;row++){
      const start=((128*y+row)*width+128*x)*4;
      pixels.set(source.subarray(start,start+w*4),row*128*4);
    }
    return pixels;
  }};
}

function requireSession(message:RequestMessage):Session{
  if(!currentSession)throw new Error('persistence session not initialized');const documentId=String(message.documentId??currentSession.documentId),writerEpochId=String(message.writerEpochId??currentSession.writerEpochId);
  if(documentId!==currentSession.documentId||writerEpochId!==currentSession.writerEpochId)throw new Error('session isolation mismatch');return currentSession;
}
function readSession(message:RequestMessage):Session{
  if(message.documentId!==undefined||message.writerEpochId!==undefined){
    if(message.documentId===undefined||message.writerEpochId===undefined)throw new Error('incomplete persisted session identity');
    const documentId=uuid(message.documentId,'document id'),writerEpochId=uuid(message.writerEpochId,'writer epoch');return {documentId,writerEpochId,path:sessionPath(documentId,writerEpochId)};
  }
  if(!currentSession)throw new Error('persistence session not initialized');return currentSession;
}
function validateClosure(packet:CoreRecoveryPacketV1,blocks:readonly {id:string;bytes:Uint8Array}[],supported:Set<string>){
  if(!packet||packet.schema!=='illustro.core.recovery-packet'||packet.schemaVersion!==1)throw new Error('invalid recovery packet');if(!currentSession||packet.handoff.documentId!==currentSession.documentId||packet.handoff.writerEpochId!==currentSession.writerEpochId)throw new Error('recovery session mismatch');
  if(packet.handoff.requiredResourceIds.length)throw new Error('M05 recovery resource dependency unavailable');for(const ref of packet.handoff.requiredAlgorithmVersionRefs)if(!supported.has(ref))throw new Error('algorithm dependency unavailable: '+ref);
  const required=new Set(packet.handoff.requiredBlockIds),provided=new Set(blocks.map(x=>x.id));if(required.size!==provided.size||[...required].some(id=>!provided.has(id)))throw new Error('recovery block dependency closure incomplete');
  const descriptorIds=new Set(packet.blocks.map(x=>x.id));if(descriptorIds.size!==required.size||[...required].some(id=>!descriptorIds.has(id)))throw new Error('recovery block descriptor closure incomplete');
}
// Independent files may overlap, but a commit, retry or cleanup must never
// race outstanding writes. Duplicate keys retain their original order.
async function verifiedBatches<T>(items:readonly T[],key:(item:T)=>string,write:(item:T)=>Promise<void>,between?:(()=>Promise<void>)){
  const size=new Set(items.map(key)).size===items.length?4:1;
  for(let start=0;start<items.length;start+=size){
    const results=await Promise.allSettled(items.slice(start,start+size).map(write));
    for(const result of results)if(result.status==='rejected')throw result.reason;
    if(between&&start+size<items.length)await between();
  }
}
// The frame hash covers block IDs and checksums. Old frames without this
// field stay readable, and no checksum is added to the portable file format.
type JournalBlock=CorePersistenceSnapshotV1['blocks'][number]&{sha256?:string};
export function withBlockDigests<T extends CorePersistenceSnapshotV1|CoreRecoveryPacketV1>(record:T,digests:ReadonlyMap<string,string>):T{
  if(!record.blocks.length)return record;
  const blocks=record.blocks.map(block=>{
    const sha256=digests.get(block.id);if(!sha256)throw Error('missing recovery block digest');
    return {...block,sha256};
  });
  return {...record,blocks};
}

// Retry a partial write only when this worker observed the original missing block.
const interruptedBlocks=new WeakMap<WorkingStore,Set<string>>();
export async function writeBlocks(store:WorkingStore,path:string,blocks:readonly {id:string;bytes:Uint8Array}[],digests=new Map<string,string>()){
  const computed=new WeakMap<Uint8Array,Promise<string>>();
  await verifiedBatches(blocks,b=>b.id,async block=>{
    uuid(block.id,'block id');
    const file=path+'/blocks/'+block.id+'.bin',bytes=block.bytes;
    // Reuse the hash needed for read-back verification. Solid tiles can
    // also share one input in this batch, but every file is checked.
    const pending=computed.get(bytes)??digestHex(bytes);computed.set(bytes,pending);
    const [existing,hash]=await Promise.all([store.get(file),pending]);
    let interrupted=interruptedBlocks.get(store);
    if(existing){
      if(existing.length===bytes.length&&await digestHex(existing)===hash){
        interrupted?.delete(file);digests.set(block.id,hash);return;
      }
      if(!interrupted?.has(file)||existing.length>=bytes.length||
         !existing.every((v,i)=>v===bytes[i]))throw new Error('stored block collision');
    }
    try{
      await putVerified(store,file,bytes,hash);
      interrupted?.delete(file);digests.set(block.id,hash);
    }catch(error){
      if(!interrupted){interrupted=new Set();interruptedBlocks.set(store,interrupted);}
      interrupted.add(file);throw error;
    }
  });
  return digests;
}
async function scanProtected(store:PreviewStore,session:Session){
  const entries=await store.entries(session.path+'/commits'),seqs=entries.filter(x=>x.kind==='file'&&/^\d{20}\.frame$/.test(x.name)).map(x=>BigInt(x.name.slice(0,20))).sort((a,b)=>a<b?-1:a>b?1:0);
  let expected=1n;for(const seq of seqs){if(seq!==expected)break;const bytes=await store.get(session.path+'/commits/'+seq.toString().padStart(20,'0')+'.frame');if(!bytes)break;
    try{const packet=await unframeJson(bytes) as CoreRecoveryPacketV1;if(packet?.schema!=='illustro.core.recovery-packet'||packet.handoff?.writerEpochId!==session.writerEpochId||packet.handoff?.commitSequence!==seq.toString())break;}catch{break;}expected++;}
  return expected-1n;
}
// Previously a >64 MiB base would be written and acknowledged, but the
// journal reader could never reopen it. Publish the index *after* all parts
// of a generation have been verified. Ordinary bases retain their old frame.
async function writeRecoveryBase(store:WorkingStore,session:Session,snapshot:CorePersistenceSnapshotV1,name:string){
  const path=session.path+'/base.frame';
  if(!needsRecords(snapshot)){
    const json=JSON.stringify(snapshot);
    const bytes=encoder.encode(json);
    if(bytes.length<=PART_CHARS){await putVerified(store,path,await framePayload(bytes));return;}
  }
  const generation=crypto.randomUUID(),folder=session.path+'/base-parts/'+generation,hashes:string[]=[];
  let total=0;
  try{
    for(const segment of recoveryParts(snapshot,PART_CHARS)){
      const part=encoder.encode(segment),file=folder+'/'+hashes.length;
      total+=part.length;
      if(total>M05_PORTABLE_LIMITS.maxSectionBytes)throw Error('復元用の作品データが大きすぎます。');
      const hash=await digestHex(part);
      await store.put(file,part);
      const read=await store.get(file);
      if(!read||read.length!==part.length||await digestHex(read)!==hash)throw Error('recovery base part verification failed');
      hashes.push(hash);
    }
  }catch(error){await store.removeTree(folder).catch(()=>{});throw error;}
  const index:BaseParts={schema:BASE_PARTS,encoding:'records-v1',documentId:session.documentId,writerEpochId:session.writerEpochId,
    snapshotRevisionId:snapshot.snapshotRevisionId,name,generation,hashes};
  await putVerified(store,path,await frameJson(index));
}

async function readRecoveryBase(store:PreviewStore,session:Session,allowLink=true):
  Promise<{base:CorePersistenceSnapshotV1;link?:JournalLink}>{
  const frame=await store.get(session.path+'/base.frame');if(!frame)throw Error('recovery base missing');
  const base=await unframeJson(frame) as CorePersistenceSnapshotV1|BaseParts|JournalLink;
  if(base.schema===LINK){
    if(!allowLink)throw Error('Invalid linked base');
    validateLink(base,session);
    const origin={documentId:session.documentId,writerEpochId:base.origin,path:sessionPath(session.documentId,base.origin)};
    const root=await readRecoveryBase(store,origin,false);
    return {base:root.base,link:base};
  }
  if(base.schema!==BASE_PARTS)return {base};
  if((base.encoding!==undefined&&base.encoding!=='records-v1')||base.documentId!==session.documentId||base.writerEpochId!==session.writerEpochId||
    !isUuid(base.generation)||!Array.isArray(base.hashes)||!base.hashes.length||
    base.hashes.length>1+Math.ceil(M05_PORTABLE_LIMITS.maxSectionBytes/PART_CHARS))throw Error('invalid recovery base index');
  // An embedded U+FEFF at a part boundary is data, not a byte-order mark.
  const utf8=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}),parts:string[]=[];
  let total=0;
  const reader=base.encoding==='records-v1'?recoveryReader():null;
  for(const [i,hash] of base.hashes.entries()){
    const part=await store.get(session.path+'/base-parts/'+base.generation+'/'+i);
    if(!part||!part.length||part.length>PART_CHARS*3||(total+=part.length)>M05_PORTABLE_LIMITS.maxSectionBytes||
      await digestHex(part)!==hash)throw Error('recovery base part missing or damaged');
    if(reader)reader.append(utf8.decode(part));else parts.push(utf8.decode(part));
  }
  const snapshot=reader?reader.finish():JSON.parse(parts.join('')) as CorePersistenceSnapshotV1;
  if(snapshot.snapshotRevisionId!==base.snapshotRevisionId||snapshot.revisions.find(r=>r.id===snapshot.snapshotRevisionId)?.root.documentId!==session.documentId)
    throw Error('recovery base identity mismatch');
  return {base:snapshot};
}
type LibraryReadOptions={skipProjection?:boolean;previousOnly?:boolean;prefixOnly?:boolean;strictHead?:boolean};

// A recovery choice only reads an existing session. Never publish a partial
// revision, change the gallery head or start a new writer from this worker.
export async function loadLibraryWork(store:PreviewStore,entry:WorkEntry,options:LibraryReadOptions={}){
  const {documentId}=entry;
  const read=async(head:NonNullable<WorkEntry['previous']>,prefixOnly=false)=>{
    const {writerEpochId,revisionId,protectedThrough}=head;
    const session={documentId,writerEpochId,path:sessionPath(documentId,uuid(writerEpochId,'writer epoch'))};
    const loaded=await loadRecovery(store,session,revisionId,protectedThrough,{prefixOnly,redoIds:head===entry&&!prefixOnly?entry.redoIds:undefined});
    return {loaded,session};
  };
  const previous=entry.previous;
  if(options.previousOnly&&!previous)throw Error('前の保存記録がありません。');
  let fallback=!!(options.previousOnly||options.prefixOnly),result;
  try{result=await read(options.previousOnly?previous!:entry,options.prefixOnly);}
  catch(error){
    if(!previous||fallback||options.strictHead)throw error;
    fallback=true;result=await read(previous);
  }
  const {loaded,session}=result;
  const currentName=loaded.snapshot.revisions.find(revision=>revision.id===loaded.snapshot.snapshotRevisionId)?.root.name;
  const snapshot=currentName===entry.name||fallback?loaded.snapshot:namedSnapshot(loaded.snapshot,entry.name);
  // Cache bytes are optional. In a prefix rescue the last valid revision
  // can differ from the gallery and is always rebuilt from the journal.
  let projectionCache:ProjectionCache|null=null,projectionEpoch:string|undefined;
  if(!options.skipProjection&&!options.prefixOnly){
    const ids=new Set(snapshot.revisions.map(r=>r.id));
    projectionCache=await loadProjectionCheckpointRaw(store,session,ids);
    if(projectionCache)projectionEpoch=session.writerEpochId;
    // Earlier builds created a fresh full base on each open. A quick
    // close could leave the only complete image in the previous writer.
    if(!fallback&&!projectionCache){
      for(const epoch of new Set([entry.projectionEpoch,entry.previous?.writerEpochId])){
        if(!epoch||!isUuid(epoch)||epoch===session.writerEpochId)continue;
        const prior={documentId,writerEpochId:epoch,path:sessionPath(documentId,epoch)};
        const allowed=epoch===entry.projectionEpoch?ids:new Set([snapshot.snapshotRevisionId]);
        projectionCache=await loadProjectionCheckpointRaw(store,prior,allowed);
        if(projectionCache){projectionEpoch=epoch;break;}
      }
    }
  }
  return {...loaded,snapshot,entry,fallback,projectionCache,projectionEpoch};
}

async function loadRecovery(store:PreviewStore,session:Session,chosenHead?:string,chosenThrough?:string,
  options:{prefixOnly?:boolean;redoIds?:readonly string[]|undefined;metadataOnly?:(packet:CoreRecoveryPacketV1)=>unknown}={}){
  const {base,link}=await readRecoveryBase(store,session);
  if(base.revisions.find(r=>r.id===base.snapshotRevisionId)?.root.documentId!==session.documentId)
    throw Error('recovery base identity mismatch');
  const merger=createCoreRecoveryMerger(base);
  if(chosenThrough!==undefined&&!/^(0|[1-9][0-9]{0,19})$/.test(chosenThrough))throw Error('invalid recovery sequence');
  const end=chosenThrough===undefined?await scanProtected(store,session):BigInt(chosenThrough);
  const blocks=new Map<string,Uint8Array>(),shared=new Map<string,Uint8Array>();
  const digests=new Map<string,string>();
  const sources=new Map<string,string>();
  const rememberDigests=(items:readonly JournalBlock[],path:string)=>{
    for(const {id,sha256} of items){
      if(!sources.has(id))sources.set(id,path);
      if(sha256===undefined)continue;
      if(typeof sha256!=='string'||!/^[0-9a-f]{64}$/.test(sha256)||digests.has(id)&&digests.get(id)!==sha256)
        throw Error('invalid recovery block digest');
      digests.set(id,sha256);
    }
  };
  const readBlocks=async(descriptors:CorePersistenceSnapshotV1['blocks'])=>{
    for(let offset=0;offset<descriptors.length;offset+=8){
      const group=await Promise.all(descriptors.slice(offset,offset+8).map(async({id,descriptor})=>{
        const bytes=blocks.get(id)??await store.get(sources.get(id)!+'/blocks/'+uuid(id,'block id')+'.bin');
        if(!bytes)throw Error('recovery block dependency missing');
        validateRasterBlockInput({bytes,descriptor});
        const hash=digests.get(id);
        if(hash&&await digestHex(bytes)!==hash)throw Error('recovery block integrity failed');
        return {id,bytes:shareRecoveryBlock(shared,bytes)};
      }));
      for(const block of group)blocks.set(block.id,block.bytes);
    }
  };
  // Only an explicit rescue reads each packet's blocks *before* accepting
  // the next revision. A damaged tile must stop recovery before its edit.
  rememberDigests(base.blocks,link?sessionPath(session.documentId,link.origin):session.path);
  if(options.prefixOnly)await readBlocks(base.blocks);
  async function appendRange(writerEpochId:string,end:bigint){
    const path=sessionPath(session.documentId,writerEpochId);
    let through=0n;
    batches:for(let seq=1n;seq<=end;){
      const reads:Promise<unknown>[]=[];
      for(let count=0;count<16&&seq<=end;count++,seq++){
        const file=path+'/commits/'+seq.toString().padStart(20,'0')+'.frame';
        reads.push(store.get(file).then(bytes=>{if(!bytes)throw Error('recovery packet gap');return unframeJson(bytes);}));
      }
      // Release parsed packet deltas after every batch. allSettled keeps both
      // the order and a valid prefix even when a later read fails first.
      for(const item of await Promise.allSettled(reads)){
        try{
          if(item.status==='rejected')throw item.reason;
          const packet=item.value as CoreRecoveryPacketV1;
          if(packet.handoff?.documentId!==session.documentId||packet.handoff.writerEpochId!==writerEpochId)
            throw Error('recovery packet identity mismatch');
          rememberDigests(packet.blocks,path);
          if(options.prefixOnly)await readBlocks(packet.blocks);
          merger.append(options.metadataOnly?options.metadataOnly(packet):packet);
          through++;
        }catch(error){
          if(!options.prefixOnly)throw error;
          break batches;
        }
      }
    }
    return through;
  }
  // A rescue stops at the first bad dependency across *all* writer ranges.
  // Never join a later range to an incomplete earlier one.
  let truncated=false,lastHead:string|undefined=base.snapshotRevisionId;
  for(const part of link?.segments??[]){
    const count=BigInt(part.protectedThrough);
    const accepted=await appendRange(part.writerEpochId,count);
    if(accepted!==count){truncated=true;if(accepted)lastHead=undefined;break;}
    lastHead=part.revisionId;
    if(!merger.hasRevision(part.revisionId))throw Error('journal endpoint missing');
    merger.nextEpoch();
  }
  if(!truncated&&link&&!merger.hasRevision(link.parent.revisionId))throw Error('journal parent missing');
  const through=truncated?0n:await appendRange(session.writerEpochId,end);
  if(!truncated&&through!==end){
    truncated=true;
    lastHead=through===0n?link?.parent.revisionId:undefined;
  }
  const recovered=chosenHead===undefined&&!truncated?await readRecoverySelection(store,session,through):undefined;
  const selected=truncated?lastHead:chosenHead??recovered?.revisionId??(through===0n?link?.parent.revisionId:undefined);
  const redo=truncated?undefined:options.redoIds??recovered?.redoIds??
    (link&&through===0n&&selected===link.parent.revisionId?link.redoIds:undefined);
  const snapshot=merger.finish(selected,redo);
  if(chosenHead!==undefined&&!options.prefixOnly&&snapshot.snapshotRevisionId!==chosenHead)
    throw Error('saved work revision unavailable');
  if(!options.prefixOnly&&!options.metadataOnly)await readBlocks(snapshot.blocks);
  const payloads=options.metadataOnly?[]:snapshot.blocks.map(({id})=>{
    const bytes=blocks.get(id);if(!bytes)throw Error('recovery block dependency missing');
    return {id,bytes};
  });
  return {snapshot,link,blocks:payloads,protectedThrough:through.toString(),documentId:session.documentId,writerEpochId:session.writerEpochId};
}

// Fills and erased layers often contain hundreds of identical 256 KiB
// blocks. A sample selects one candidate; only byte-exact equality shares
// the read-only buffer. Keep all IDs and validate every file independently.
function shareRecoveryBlock(shared:Map<string,Uint8Array>,bytes:Uint8Array){
  if(bytes.byteLength<65536||bytes.byteLength%4||bytes.byteOffset%4)return bytes;
  const words=new Uint32Array(bytes.buffer,bytes.byteOffset,bytes.byteLength/4);
  const key=words.length+':'+words[0]+':'+words[words.length>>>1]+':'+words[words.length-1];
  const previous=shared.get(key);
  if(previous){
    const other=new Uint32Array(previous.buffer,previous.byteOffset,words.length);
    let i=0;while(i<words.length&&words[i]===other[i])i++;
    if(i===words.length)return previous;
  }
  if(shared.size>=64)shared.delete(shared.keys().next().value!);
  shared.set(key,bytes);
  return bytes;
}

async function storeProjectionCheckpoint(store:WorkingStore,session:Session,revisionId:string,width:number,height:number,layers:readonly {surfaceId:string;pixels:Uint8Array}[]){
  const generationId=crypto.randomUUID(),indexLayers:Array<{surfaceId:string;encoding:ProjectionEncoding;rawLength:number}>=[];
  for(const layer of layers){const encoded=await encodeProjectionPixels(layer.pixels),file=session.path+'/projection-data/'+generationId+'/'+layer.surfaceId+'.bin';await putVerified(store,file,encoded.bytes);indexLayers.push({surfaceId:layer.surfaceId,encoding:encoded.encoding,rawLength:layer.pixels.byteLength});}
  const index:ProjectionIndex=Object.freeze({version:1,generationId,revisionId,width,height,layers:Object.freeze(indexLayers.map(x=>Object.freeze(x)))});
  await putVerified(store,session.path+'/projection.frame',await frameJson(index));
}
// Opening should never expand a second unbounded image alongside all undo
// data. Above this *optional* cache budget, replay from the original data.
const RECOVERY_CACHE_BYTES=96*1024*1024;
async function loadProjectionCheckpointRaw(store:PreviewStore,session:Session,allowedRevisions:ReadonlySet<string>):Promise<ProjectionCache|null>{
  const delta=await loadProjectionDeltaRaw(store,session,allowedRevisions);if(delta)return delta;
  try{
    const frame=await store.get(session.path+'/projection.frame');if(!frame)return null;
    const index=parseProjectionIndex(await unframeJson(frame));
    if(!allowedRevisions.has(index.revisionId))return null;
    if(index.width*index.height*4*index.layers.length>(store.cacheBudget??RECOVERY_CACHE_BYTES)){
      if(store.cacheBudget)store.cacheTooLarge=true;
      return null;
    }
    const layers=[] as Array<{surfaceId:string;pixels:Uint8Array}>;
    // Legacy snapshots stored full layers. Release each compressed source
    // after decoding it rather than holding two copies of the whole work.
    for(const {surfaceId,encoding,rawLength} of index.layers){
      const bytes=await store.get(session.path+'/projection-data/'+index.generationId+'/'+surfaceId+'.bin');
      if(!bytes)return null;
      layers.push({surfaceId,pixels:await decodeProjectionPixels(bytes,encoding,rawLength)});
    }
    return Object.freeze({version:1 as const,revisionId:index.revisionId,width:index.width,height:index.height,layers:Object.freeze(layers.map(x=>Object.freeze(x)))});
  }catch{return null;}
}
// The optional display cache is already compressed and verified on write.
// Borrow it only while assembling a save. Recovery always checks the disk.
const recentProjection=new Map<string,Uint8Array>();
let recentBytes=0;
function rememberProjection(hash:string,bytes:Uint8Array){
  if(recentProjection.has(hash))return;
  recentProjection.set(hash,bytes);recentBytes+=bytes.byteLength;
  while(recentBytes>4*1024*1024||recentProjection.size>256){
    const oldest=recentProjection.keys().next().value!;
    recentBytes-=recentProjection.get(oldest)!.byteLength;
    recentProjection.delete(oldest);
  }
}
export async function storeProjectionDelta(store:WorkingStore,session:Session,revisionId:string,width:number,height:number,tileSize:number,surfaceIds:readonly string[],tiles:readonly {surfaceId:string;key:string;pixels:Uint8Array}[],replace=false,baseRevisionId?:string,between?:()=>Promise<void>){
  const path=session.path+'/projection-v2.frame',old=await store.get(path);let previous:ProjectionDeltaIndex|null=null;
  if(old)try{previous=parseProjectionDeltaIndex(await unframeJson(old));}catch{}
  const map=new Map<string,ProjectionDeltaIndex['tiles'][number]>(),file=(tile:ProjectionDeltaIndex['tiles'][number])=>session.path+'/projection-v2/'+tile.surfaceId+'/'+tileFileName(tile.key,tile.digest)+'.bin';
  const previousFiles=new Set(previous?.tiles.map(file)??[]),staged=new Set<string>();let cleanupErrors=0;
  let cleaned=0;
  const cleanup=async(target:string)=>{
    try{await store.remove(target);}catch(error){if(++cleanupErrors<=4)console.warn('Projection checkpoint file cleanup deferred',error);}
    if(between&&++cleaned%8===0)await between();
  };
  if(!replace&&(!previous||baseRevisionId!==undefined&&previous.revisionId!==baseRevisionId||previous.version!==PROJECTION_DELTA_VERSION||previous.width!==width||previous.height!==height||previous.tileSize!==tileSize))
    throw new Error('Projection checkpoint needs a full seed');
  if(!replace&&previous)for(const item of previous.tiles)if(surfaceIds.includes(item.surfaceId))map.set(item.surfaceId+'\u0000'+item.key,{...item});
  try{
  const order=new Map([...map.keys()].map((key,i)=>[key,i]));
  // A paint swatch can occur hundreds of times in one immutable batch.
  // Share only its encoding, keeping per-file verification and atomic replace.
  const seen=new WeakSet<Uint8Array>(),shared=new WeakSet<Uint8Array>();
  const prepare=async(pixels:Uint8Array)=>{
    if(!hasPixelData(pixels))return null;
    const encoded=await encodeProjectionPixels(pixels);
    return {encoded,hash:await digestHex(encoded.bytes)};
  };
  const swatches=new WeakMap<Uint8Array,ReturnType<typeof prepare>>();
  for(const tile of tiles){
    if(seen.has(tile.pixels))shared.add(tile.pixels);else seen.add(tile.pixels);
    const id=tile.surfaceId+'\u0000'+tile.key;
    if(!order.has(id))order.set(id,order.size);
  }
  await verifiedBatches(tiles,t=>t.surfaceId+'\u0000'+t.key,async tile=>{
    if(!surfaceIds.includes(tile.surfaceId))return;
    const id=tile.surfaceId+'\u0000'+tile.key;
    let task=swatches.get(tile.pixels);
    if(!task){
      task=prepare(tile.pixels);
      if(shared.has(tile.pixels))swatches.set(tile.pixels,task);
    }
    const payload=await task;
    if(!payload){map.delete(id);return;}
    const {encoded,hash}=payload,descriptor={surfaceId:tile.surfaceId,key:tile.key,encoding:encoded.encoding,rawLength:tile.pixels.byteLength,digest:hash},target=file(descriptor);
    if(!previousFiles.has(target))staged.add(target);
    // Existing checkpoint files stay immutable until its replacement index is durable.
    const existing=previousFiles.has(target)?await store.get(target):null;
    if(!existing||await digestHex(existing)!==hash)await putVerified(store,target,encoded.bytes);
    if(encoded.encoding==='gzip-rgba8')rememberProjection(hash,encoded.bytes);
    map.set(id,descriptor);
  },between);
  const index:ProjectionDeltaIndex=Object.freeze({version:PROJECTION_DELTA_VERSION,revisionId,width,height,tileSize,surfaceIds:Object.freeze([...surfaceIds]),tiles:Object.freeze([...map.entries()].sort(([a],[b])=>order.get(a)!-order.get(b)!).map(([,x])=>Object.freeze(x)))});
  await putVerified(store,path,await frameJson(index));
  }catch(error){
    const saved=await store.get(path).catch(()=>null);
    // Clean interrupted staging only when the prior index is still authoritative.
    if((!old&&!saved)||(old&&saved&&await equalDigest(old,saved)))for(const target of staged)await cleanup(target);
    throw error;
  }
  const currentFiles=new Set([...map.values()].map(file));
  for(const target of previousFiles)if(!currentFiles.has(target))await cleanup(target);
}
type ProjectionTile=ProjectionDeltaIndex['tiles'][number];
async function loadProjectionDeltaTiles<T>(store:PreviewStore,session:Session,allowedRevisions:ReadonlySet<string>,
  unpack:(descriptor:ProjectionTile,bytes:Uint8Array)=>Promise<T>,forSave=false){
  try{
    const frame=await store.get(session.path+'/projection-v2.frame');if(!frame)return null;
    const index=parseProjectionDeltaIndex(await unframeJson(frame));
    // V2/V3 were written without some newer integrity metadata; preserve their
    // historical readable tile filenames while validating any digest present.
    if(![2,3,PROJECTION_DELTA_VERSION].includes(index.version)||!allowedRevisions.has(index.revisionId)||index.tileSize!==128)return null;
    if(!forSave&&index.tiles.length*index.tileSize*index.tileSize*4>(store.cacheBudget??RECOVERY_CACHE_BYTES)){
      if(store.cacheBudget)store.cacheTooLarge=true;
      return null;
    }
    const layers=new Map(index.surfaceIds.map(id=>[id,[] as T[]]));
    for(let offset=0;offset<index.tiles.length;offset+=8){
      const batch=index.tiles.slice(offset,offset+8);
      const loaded=await Promise.all(batch.map(async descriptor=>{
        const hit=forSave&&index.version===PROJECTION_DELTA_VERSION&&descriptor.encoding==='gzip-rgba8'&&descriptor.digest
          ?recentProjection.get(descriptor.digest):undefined;
        const bytes=hit??await store.get(session.path+'/projection-v2/'+descriptor.surfaceId+'/'+tileFileName(descriptor.key,descriptor.digest)+'.bin');
        if(!bytes||(!hit&&descriptor.digest&&await digestHex(bytes)!==descriptor.digest))throw new Error('projection tile missing or changed');
        const [tx,ty]=parseTileKey(descriptor.key);
        if(tx*index.tileSize>=index.width||ty*index.tileSize>=index.height)throw new Error('projection tile outside canvas');
        return {surfaceId:descriptor.surfaceId,value:await unpack(descriptor,bytes)};
      }));
      for(const {surfaceId,value} of loaded){const layer=layers.get(surfaceId);if(!layer)return null;layer.push(value);}
    }
    return {index,layers};
  }catch{return null;}
}

export async function loadProjectionDeltaRaw(store:PreviewStore,session:Session,allowedRevisions:ReadonlySet<string>):Promise<ProjectionCache|null>{
  // Each file still passes its own integrity check above. Share only
  // decoded, read-only bytes within this load, including concurrent reads.
  const decoded=new Map<string,Promise<Uint8Array>>();
  const saved=await loadProjectionDeltaTiles(store,session,allowedRevisions,async(descriptor,bytes)=>{
    const id=descriptor.digest&&descriptor.encoding+':'+descriptor.digest;
    let task=id?decoded.get(id):undefined;
    if(!task){
      task=decodeProjectionPixels(bytes,descriptor.encoding,descriptor.rawLength);
      if(id){
        if(decoded.size>=64)decoded.delete(decoded.keys().next().value!);
        decoded.set(id,task);
      }
    }
    return {key:descriptor.key,pixels:await task};
  });
  if(!saved)return null;
  const {index,layers}=saved;
  return Object.freeze({version:2 as const,revisionId:index.revisionId,width:index.width,height:index.height,tileSize:128 as const,
    ...(index.version===PROJECTION_DELTA_VERSION&&index.tiles.every(tile=>tile.digest)?{verifiedTiles:true as const}:{}),
    layers:Object.freeze(index.surfaceIds.map(surfaceId=>Object.freeze({surfaceId,tiles:Object.freeze(layers.get(surfaceId)!.map(tile=>Object.freeze(tile)))})))});
}
function parseProjectionDeltaIndex(value:unknown):ProjectionDeltaIndex{
  if(!value||typeof value!=='object')throw new Error('invalid projection delta index');const x=value as Record<string,unknown>;if(x.version!==2&&x.version!==3&&x.version!==PROJECTION_DELTA_VERSION)throw new Error('unsupported projection delta index');
  const revisionId=uuid(x.revisionId,'projection revision'),width=dimension(x.width,'projection width'),height=dimension(x.height,'projection height'),tileSize=integer(x.tileSize,'projection tile size',1),surfaceIds=stringArray(x.surfaceIds,'projection surfaces').map(v=>uuid(v,'projection surface'));
  if(tileSize>1024||!Array.isArray(x.tiles)||x.tiles.length>1000000)throw new Error('invalid projection delta tiles');const seen=new Set<string>(),tiles=x.tiles.map(value=>{if(!value||typeof value!=='object')throw new Error('invalid projection delta tile');const item=value as Record<string,unknown>,surfaceId=uuid(item.surfaceId,'projection surface'),key=tileKey(item.key),id=surfaceId+'\u0000'+key;if(seen.has(id))throw new Error('duplicate projection delta tile');seen.add(id);const encoding=projectionEncoding(item.encoding),rawLength=integer(item.rawLength,'projection tile length',0);if(rawLength!==tileSize*tileSize*4)throw new Error('projection tile size mismatch');const digest=item.digest;if(digest!==undefined&&(typeof digest!=='string'||!(/^[0-9a-f]{64}$/).test(digest)))throw new Error('invalid projection tile digest');return Object.freeze({surfaceId,key,encoding,rawLength,...(typeof digest==='string'?{digest}:{})});});
  return Object.freeze({version:x.version,revisionId,width,height,tileSize,surfaceIds:Object.freeze(surfaceIds),tiles:Object.freeze(tiles)});
}
function projectionTileInputs(value:unknown,tileSize:number){
  if(!Array.isArray(value)||value.length>1000000)throw new Error('invalid projection tile list');const expected=tileSize*tileSize*4,seen=new Set<string>();
  return value.map(item=>{if(!item||typeof item!=='object')throw new Error('invalid projection tile');const x=item as {surfaceId?:unknown;key?:unknown;pixels?:unknown},surfaceId=uuid(x.surfaceId,'projection surface'),key=tileKey(x.key),pixels=uint8(x.pixels,'projection tile pixels'),id=surfaceId+'\u0000'+key;if(seen.has(id))throw new Error('duplicate projection tile');seen.add(id);if(pixels.byteLength!==expected)throw new Error('projection tile payload mismatch');return {surfaceId,key,pixels};});
}
function tileKey(value:unknown){if(typeof value!=='string'||!/^\d+,\d+$/.test(value))throw new Error('invalid projection tile key');return value;}
function parseTileKey(key:string){const parts=key.split(','),x=Number(parts[0]),y=Number(parts[1]);if(!Number.isSafeInteger(x)||!Number.isSafeInteger(y)||x<0||y<0)throw new Error('invalid projection tile key');return [x,y] as const;}
function tileFileName(key:string,digest?:string){return key.replace(',',':')+(digest?'.'+digest:'');}
async function digestHex(bytes:Uint8Array){return [...await digest(bytes)].map(value=>value.toString(16).padStart(2,'0')).join('');}

async function decodeProjectionCache(decoded:Awaited<ReturnType<typeof decodeIllustroFile>>):Promise<ProjectionCache|null>{
  const section=decoded.sections.get('render-cache');if(!section||section.descriptor.required)return null;
  try{
    const raw=JSON.parse(decoder.decode(section.bytes)) as Record<string,unknown>,version=raw.version;
    if(version===2&&section.descriptor.type==='render.cache.index.v2'){
      const revisionId=uuid(raw.revisionId,'projection revision'),width=dimension(raw.width,'projection width'),height=dimension(raw.height,'projection height');
      if(raw.tileSize!==128||!Array.isArray(raw.layers)||raw.layers.length>100000)return null;
      const seen=new Set<string>(),layers:Array<{surfaceId:string;tiles:Array<{key:string;pixels:Uint8Array}>}>=[];
      let remaining=RECOVERY_CACHE_BYTES;
      for(const item of raw.layers){
        if(!item||typeof item!=='object')return null;const entry=item as Record<string,unknown>,surfaceId=uuid(entry.surfaceId,'projection surface');
        if(seen.has(surfaceId)||!Array.isArray(entry.tiles)||entry.tiles.length>1000000)return null;seen.add(surfaceId);
        remaining-=entry.tiles.length*128*128*4;if(remaining<0)return null;
        const tileKeys=new Set<string>(),tiles:Array<{key:string;pixels:Uint8Array}>=[];
        for(const row of entry.tiles){
          if(!row||typeof row!=='object')return null;const t=row as Record<string,unknown>,key=tileKey(t.key),[tx,ty]=parseTileKey(key);
          if(tx*128>=width||ty*128>=height||tileKeys.has(key))return null;tileKeys.add(key);
          const sectionId='render-cache-tile:'+surfaceId+':'+key,encoding=projectionEncoding(t.encoding),rawLength=integer(t.rawLength,'projection tile size',0);
          if(t.sectionId!==sectionId||rawLength!==128*128*4)return null;
          const payload=decoded.sections.get(sectionId);if(!payload||payload.descriptor.type!=='render.cache.tile.v2'||payload.descriptor.required)return null;
          tiles.push({key,pixels:await decodeProjectionPixels(payload.bytes,encoding,rawLength)});
        }
        layers.push({surfaceId,tiles});
      }
      return Object.freeze({version:2 as const,revisionId,width,height,tileSize:128 as const,layers:Object.freeze(layers.map(layer=>Object.freeze({surfaceId:layer.surfaceId,tiles:Object.freeze(layer.tiles.map(tile=>Object.freeze(tile)))})))});
    }
    if(version!==1||section.descriptor.type!=='render.cache.index.v1')return null;
    const revisionId=uuid(raw.revisionId,'projection revision'),width=dimension(raw.width,'projection width'),height=dimension(raw.height,'projection height'),list=raw.layers;
    if(!Array.isArray(list)||list.length>100000||width*height*4*list.length>RECOVERY_CACHE_BYTES)return null;const seen=new Set<string>(),layers:Array<{surfaceId:string;pixels:Uint8Array}>=[];
    for(const item of list){if(!item||typeof item!=='object')return null;const x=item as Record<string,unknown>,surfaceId=uuid(x.surfaceId,'projection surface');if(seen.has(surfaceId))return null;seen.add(surfaceId);
      const encoding=projectionEncoding(x.encoding),rawLength=integer(x.rawLength,'projection raw length',0),sectionId=String(x.sectionId??'');if(rawLength!==width*height*4||sectionId!=='render-cache-layer:'+surfaceId)return null;
      const payload=decoded.sections.get(sectionId);if(!payload||payload.descriptor.type!=='render.cache.layer.v1'||payload.descriptor.required)return null;
      layers.push({surfaceId,pixels:await decodeProjectionPixels(payload.bytes,encoding,rawLength)});
    }
    return Object.freeze({version:1 as const,revisionId,width,height,layers:Object.freeze(layers.map(x=>Object.freeze(x)))});
  }catch{return null;}
}
function parseProjectionIndex(value:unknown):ProjectionIndex{
  if(!value||typeof value!=='object')throw new Error('invalid projection index');const x=value as Record<string,unknown>;if(x.version!==1)throw new Error('unsupported projection index');
  const generationId=uuid(x.generationId,'projection generation'),revisionId=uuid(x.revisionId,'projection revision'),width=dimension(x.width,'projection width'),height=dimension(x.height,'projection height');
  if(!Array.isArray(x.layers)||x.layers.length>100000)throw new Error('invalid projection layers');const seen=new Set<string>(),layers=x.layers.map(value=>{if(!value||typeof value!=='object')throw new Error('invalid projection layer');const item=value as Record<string,unknown>,surfaceId=uuid(item.surfaceId,'projection surface');if(seen.has(surfaceId))throw new Error('duplicate projection surface');seen.add(surfaceId);
    const encoding=projectionEncoding(item.encoding),rawLength=integer(item.rawLength,'projection raw length',0);if(rawLength!==width*height*4)throw new Error('projection size mismatch');return Object.freeze({surfaceId,encoding,rawLength});});
  return Object.freeze({version:1 as const,generationId,revisionId,width,height,layers:Object.freeze(layers)});
}
function projectionLayerInputs(value:unknown,width:number,height:number){
  if(!Array.isArray(value)||value.length>100000)throw new Error('invalid projection layer list');const expected=width*height*4,seen=new Set<string>();
  return value.map(item=>{if(!item||typeof item!=='object')throw new Error('invalid projection layer');const x=item as {surfaceId?:unknown;pixels?:unknown},surfaceId=uuid(x.surfaceId,'projection surface'),pixels=uint8(x.pixels,'projection pixels');if(seen.has(surfaceId))throw new Error('duplicate projection surface');seen.add(surfaceId);if(pixels.byteLength!==expected)throw new Error('projection pixel size mismatch');return {surfaceId,pixels};});
}
async function encodeProjectionPixels(bytes:Uint8Array):Promise<{encoding:ProjectionEncoding;bytes:Uint8Array}>{
  const Compression=globalThis.CompressionStream;
  if(!Compression)return {encoding:'raw-rgba8',bytes:bytes.slice()};
  try{
    const zip=new Compression('gzip');
    const compressed=bytes.byteLength<=65536?await transformTile(zip,bytes,bytes.byteLength+1024):
      new Uint8Array(await new Response(new Blob([bytes as Uint8Array<ArrayBuffer>]).stream().pipeThrough(zip)).arrayBuffer());
    if(compressed.byteLength+64<bytes.byteLength)return {encoding:'gzip-rgba8',bytes:compressed};
  }catch{}
  return {encoding:'raw-rgba8',bytes:bytes.slice()};
}
async function decodeProjectionPixels(bytes:Uint8Array,encoding:ProjectionEncoding,rawLength:number){
  if(encoding==='raw-rgba8'){if(bytes.byteLength!==rawLength)throw new Error('projection raw size mismatch');return bytes.byteLength===bytes.buffer.byteLength?bytes:bytes.slice();}
  const Decompression=globalThis.DecompressionStream;if(!Decompression)throw new Error('gzip projection cache unsupported');
  const unzip=new Decompression('gzip');
  if(rawLength<=65536){
    const tile=await transformTile(unzip,bytes,rawLength);
    if(tile.byteLength!==rawLength)throw new Error('projection inflate size mismatch');
    return tile;
  }
  // A malformed compressed layer must not grow a Response without bound.
  const reader=new Blob([bytes as Uint8Array<ArrayBuffer>]).stream().pipeThrough(unzip).getReader();
  const out=new Uint8Array(rawLength);let offset=0;
  for(;;){
    const {value,done}=await reader.read();if(done)break;
    if(value.length>rawLength-offset){await reader.cancel();throw Error('projection inflate size mismatch');}
    out.set(value,offset);offset+=value.length;
  }
  if(offset!==rawLength)throw Error('projection inflate size mismatch');
  return out;
}
function projectionEncoding(value:unknown):ProjectionEncoding{if(value==='raw-rgba8'||value==='gzip-rgba8')return value;throw new Error('invalid projection encoding');}
function dimension(value:unknown,name:string){const n=integer(value,name,1);if(n>8192)throw new Error(name+' too large');return n;}

type RecoveryMarker={revisionId:string;protectedThrough?:string;editedAt?:number;redoIds?:readonly string[]};
type RecoveryStore=Pick<WorkingStore,'exists'|'entries'|'get'>;
async function readMarker(store:Pick<RecoveryStore,'get'>,path:string):Promise<RecoveryMarker|undefined>{
  try{
    const bytes=await store.get(path+'/head.frame');
    if(!bytes)return;
    const raw=await unframeJson(bytes) as Record<string,unknown>;
    return {revisionId:uuid(raw.revisionId,'revision id'),
      ...(Array.isArray(raw.redoIds)&&raw.redoIds.every(isUuid)?{redoIds:raw.redoIds}:{}),
      ...(validCount(raw.protectedThrough)?{protectedThrough:raw.protectedThrough}:{}),
      ...(typeof raw.editedAt==='number'&&Number.isSafeInteger(raw.editedAt)&&raw.editedAt>0?{editedAt:raw.editedAt}:{})};
  }catch{return;}
}
export async function readRecoverySelection(store:Pick<RecoveryStore,'get'>,session:Pick<Session,'path'>,through:bigint){
  const marker=await readMarker(store,session.path);
  // A crash after writing a new frame but before writing its head leaves a
  // valid *old* marker. Restore the most recent verified contiguous frame.
  // A matching marker can deliberately select an earlier revision after Undo.
  if(!marker||marker.protectedThrough!==undefined&&BigInt(marker.protectedThrough)!==through)return;
  return {revisionId:marker.revisionId,...(marker.redoIds?{redoIds:marker.redoIds}:{})};
}
async function writeHead(store:WorkingStore,session:Session,revisionId:string,through?:bigint,redoIds?:readonly string[]){
  await putVerified(store,session.path+'/head.frame',await frameJson({
    version:1,revisionId:uuid(revisionId,'revision id'),editedAt:Date.now(),...(redoIds?{redoIds}:{}),
    ...(through!==undefined?{protectedThrough:through.toString()}:{})
  }));
}

// Discovery is only an inventory. For a recorded tip, probe for a later
// interrupted batch without enumerating thousands of already-saved files.
// Opening a candidate still authenticates each frame and dependency.
export async function recoveryCount(store:Pick<RecoveryStore,'exists'|'entries'>,path:string,recorded?:string){
  const dir=path+'/commits',file=(seq:bigint)=>seq.toString().padStart(20,'0')+'.frame';
  if(validCount(recorded)){
    const n=BigInt(recorded);
    if((!n||await store.exists(dir+'/'+file(n)))&&!await store.exists(dir+'/'+file(n+1n)))return n;
  }
  const names=new Set((await store.entries(dir)).filter(e=>e.kind==='file').map(e=>e.name));
  let n=0n;
  while(names.has(file(n+1n)))n++;
  return n;
}
async function listRecoveryCandidates(store:WorkingStore){
  const out:Array<Record<string,unknown>>=[],root='m05/sessions';
  for(const doc of await store.entries(root)){
    if(doc.kind!=='directory'||!isUuid(doc.name)||await isWorkDeleted(doc.name))continue;
    const documentId=doc.name,dir=root+'/'+documentId;
    const parents=new Map<string,NonNullable<WorkEntry['previous']>>();
    const records=[];
    const work=await getWork(documentId).catch(()=>null);
    for(const epoch of await store.entries(dir)){
      if(epoch.kind!=='directory'||!isUuid(epoch.name))continue;
      const writerEpochId=epoch.name,path=dir+'/'+writerEpochId;
      try{
        if(!await store.exists(path+'/base.frame'))continue;
        const [marker,metaBytes]=await Promise.all([readMarker(store,path),store.get(path+'/meta.frame').catch(()=>null)]);
        let meta:Record<string,unknown>={};
        if(metaBytes)try{meta=await unframeJson(metaBytes) as Record<string,unknown>;}catch{}
        const parent=meta.parent as WorkEntry['previous'];
        if(parent&&meta.documentId===documentId&&meta.writerEpochId===writerEpochId&&
            isUuid(parent.writerEpochId)&&isUuid(parent.revisionId)&&validCount(parent.protectedThrough)){
          parents.set(writerEpochId,parent);
        }
        const known=work?.writerEpochId===writerEpochId?work:work?.previous?.writerEpochId===writerEpochId?work.previous:null;
        const count=await recoveryCount(store,path,marker?.protectedThrough??known?.protectedThrough);
        if(!count&&marker?.protectedThrough!=='0')continue;
        const title=(work?.writerEpochId===writerEpochId&&work.name)||
          (typeof meta.title==='string'&&meta.title.trim())||'作品';
        const head=marker?.protectedThrough!==undefined&&BigInt(marker.protectedThrough)<count?undefined:marker;
        records.push({documentId,writerEpochId,title,protectedThrough:count.toString(),
          ...(head?{headRevisionId:head.revisionId}:{}),
          updatedAt:head?.editedAt??(typeof meta.updatedAt==='number'?meta.updatedAt:0),
          savedRevisionId:typeof meta.savedRevisionId==='string'?meta.savedRevisionId:null});
      }catch{/* One unreadable session must not hide another one. */}
    }
    if(!records.length)continue;
    const published=coveredWriters(work,parents);
    const saves=await documentSaveState(store,documentId).catch(()=>({lastGood:false,previousGood:false}));
    for(const record of records){
      const covered=published.get(record.writerEpochId);
      const candidate={...record,...saves,...(covered?{covered:{revisionId:covered.revisionId,protectedThrough:covered.protectedThrough}}:{})};
      // Empty, published sessions do not add a distinct manual backup.
      if(record.protectedThrough!=='0'||shouldReview(candidate,work??undefined))out.push(candidate);
    }
  }
  return out.sort((a,b)=>(Number(b.updatedAt)||0)-(Number(a.updatedAt)||0));
}
async function touchMeta(store:WorkingStore,session:Session,savedRevisionId?:string,title?:string){
  const path=session.path+'/meta.frame',old=await store.get(path);let meta:Record<string,unknown>={version:1,documentId:session.documentId,writerEpochId:session.writerEpochId,createdAt:Date.now()};
  if(old)try{meta=await unframeJson(old) as Record<string,unknown>;}catch{}meta={...meta,updatedAt:Date.now(),...(savedRevisionId?{savedRevisionId}:{}),...(title?.trim()?{title:title.trim().slice(0,4096)}:{})};await putVerified(store,path,await frameJson(meta));
}
function sessionPath(documentId:string,writerEpochId:string){return 'm05/sessions/'+documentId+'/'+writerEpochId;}
function documentSavePath(documentId:string){return 'm05/documents/'+documentId+'/saves';}
async function documentSaveState(store:WorkingStore,documentId:string){
  const root=documentSavePath(documentId);
  const [lastGood,previousGood]=await Promise.all([store.exists(root+'/last.illustro'),store.exists(root+'/previous.illustro')]);
  return {lastGood,previousGood};
}

class WorkingStore{
  mode:StoreMode='indexeddb';private root:FileSystemDirectoryHandle|null=null;private db:IDBDatabase|null=null;
  static async create(){const value=new WorkingStore(),storage=(navigator as unknown as {storage?:{getDirectory?:()=>Promise<FileSystemDirectoryHandle>}}).storage;
    if(storage?.getDirectory){try{value.root=await storage.getDirectory();value.mode='opfs-async';return value;}catch{}}
    value.db=await openDb();value.mode='indexeddb';return value;
  }
  async put(path:string,bytes:Uint8Array){if(this.root){const handle=await this.file(path,true),anyHandle=handle as unknown as {createSyncAccessHandle?:()=>Promise<{truncate:(n:number)=>void;write:(b:Uint8Array,o:{at:number})=>number;flush:()=>void;close:()=>void}>};
      // Use staged writes for mutable files. Always release a failed block write.
      if(path.includes('/blocks/')&&anyHandle.createSyncAccessHandle){
        const sync=await anyHandle.createSyncAccessHandle().catch(()=>null);
        if(sync){
          try{
            const written=sync.write(bytes,{at:0});
            if(written!==bytes.byteLength)throw new Error('short OPFS sync write');
            sync.truncate(bytes.byteLength);sync.flush();this.mode='opfs-sync';return handle;
          }finally{sync.close();}
        }
      }
      const writable=await handle.createWritable();
      try{await writable.write(bytes as unknown as FileSystemWriteChunkType);await writable.close();}
      catch(error){await writable.abort().catch(()=>{});throw error;}
      this.mode='opfs-async';return handle;}
    await idbPut(this.db!,path,bytes);}
  async get(path:string):Promise<Uint8Array|null>{if(this.root){try{const file=await (await this.file(path,false)).getFile();return new Uint8Array(await file.arrayBuffer());}catch(error){if(error instanceof DOMException&&error.name==='NotFoundError')return null;throw error;}}return idbGet(this.db!,path);}
  async exists(path:string){if(this.root){try{await this.file(path,false);return true;}catch{return false;}}return idbHas(this.db!,path);}
  async remove(path:string){if(this.root){try{const parts=split(path),name=parts.pop()!,dir=await this.dir(parts,false);await dir.removeEntry(name);}catch{}return;}await idbDelete(this.db!,path);}
  async entries(path:string):Promise<Entry[]>{if(this.root){try{const dir=await this.dir(split(path),false),result:Entry[]=[];for await(const value of (dir as unknown as {values:()=>AsyncIterableIterator<FileSystemHandle>}).values())result.push({name:value.name,kind:value.kind});return result;}catch{return [];}}
    return idbEntries(this.db!,path);}
  async removeTree(path:string){if(this.root){this.directories.clear();const parts=split(path),name=parts.pop()!,dir=await this.dir(parts,false);await dir.removeEntry(name,{recursive:true});return;}for(const entry of await this.entries(path)){const target=path+'/'+entry.name;if(entry.kind==='directory')await this.removeTree(target);else await this.remove(target);}}
  private async file(path:string,create:boolean){const parts=split(path),name=parts.pop();if(!name)throw new Error('invalid working path');return (await this.dir(parts,create)).getFileHandle(name,{create});}
  // During one serialized request many tiles and history packets share
  // the same directory. Share the lookup, never file contents. Never keep
  // directory handles across commands from other works.
  private directories=new Map<string,Promise<FileSystemDirectoryHandle>>();
  beginRequest(){this.directories.clear();}
  private async dir(parts:string[],create:boolean):Promise<FileSystemDirectoryHandle>{
    if(!parts.length)return this.root!;
    const key=(create?'w/':'r/')+parts.join('/');
    const known=this.directories.get(key);
    if(known)return known;
    const pending=this.dir(parts.slice(0,-1),create).then(dir=>dir.getDirectoryHandle(parts.at(-1)!,{create}));
    if(this.directories.size>=48)this.directories.clear();
    this.directories.set(key,pending);
    try{return await pending;}catch(error){
      if(this.directories.get(key)===pending)this.directories.delete(key);
      throw error;
    }
  }
}
function getStore(){
  return storePromise??=WorkingStore.create().catch(error=>{storePromise=null;throw error;});
}
async function putVerified(store:WorkingStore,path:string,bytes:Uint8Array,expectedHash?:string){
  // Reopen the just-closed file using its handle. Read and check the actual
  // contents; traversing the directory tree again proves nothing extra.
  const handle=await store.put(path,bytes);
  const read=handle?.getFile?new Uint8Array(await (await handle.getFile()).arrayBuffer()):await store.get(path);
  if(!read||read.length!==bytes.length||(expectedHash?await digestHex(read)!==expectedHash:!(await equalDigest(read,bytes))))
    throw new Error('durable write verification failed');
  return read;
}
async function frameJson(value:unknown){return framePayload(encoder.encode(JSON.stringify(value)));}
async function framePayload(payload:Uint8Array){
  // Never acknowledge a write our frame reader will refuse to reopen.
  if(payload.byteLength>FRAME_LIMIT)throw Error('この操作の自動保存データが大きすぎます。作品ファイルを別に保存してください。');
  const hash=await digest(payload),outBytes=new Uint8Array(FRAME_HEADER+payload.byteLength+FRAME_HASH),view=new DataView(outBytes.buffer);outBytes.set(FRAME_MAGIC,0);view.setUint32(8,payload.byteLength,true);outBytes.set(payload,FRAME_HEADER);outBytes.set(hash,FRAME_HEADER+payload.byteLength);return outBytes;}
async function unframeJson(bytes:Uint8Array){if(bytes.byteLength<FRAME_HEADER+FRAME_HASH)throw new Error('truncated recovery frame');for(let i=0;i<FRAME_MAGIC.length;i++)if(bytes[i]!==FRAME_MAGIC[i])throw new Error('invalid recovery frame');const length=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength).getUint32(8,true);if(length>FRAME_LIMIT||FRAME_HEADER+length+FRAME_HASH!==bytes.byteLength)throw new Error('invalid recovery frame length');
  const payload=bytes.subarray(FRAME_HEADER,FRAME_HEADER+length),hash=bytes.subarray(FRAME_HEADER+length);if(!equal(await digest(payload),hash))throw new Error('recovery frame integrity failed');try{return JSON.parse(decoder.decode(payload));}catch{throw new Error('malformed recovery frame');}}
async function digest(bytes:Uint8Array){const copy=bytes.buffer instanceof ArrayBuffer?bytes:bytes.slice();return new Uint8Array(await crypto.subtle.digest('SHA-256',copy as Uint8Array<ArrayBuffer>));}
async function equalDigest(a:Uint8Array,b:Uint8Array){
  if(a.byteLength!==b.byteLength)return false;
  if(a.byteLength<=65536)return equal(a,b);
  const [x,y]=await Promise.all([digest(a),digest(b)]);return equal(x,y);
}
function equal(a:Uint8Array,b:Uint8Array){if(a.length!==b.length)return false;let diff=0;for(let i=0;i<a.length;i++)diff|=(a[i]??0)^(b[i]??0);return diff===0;}
export function protectionInputs(value:unknown,share=false){
  const uniform=new Map<string,Uint8Array>();
  if(!Array.isArray(value))throw Error('invalid block payload list');
  return value.map(item=>{
    if(!item||typeof item!=='object')throw Error('invalid block payload');
    const id=uuid(item.id,'block id');
    if(!('solid' in item))return {id,bytes:uint8(item.bytes,'block bytes')};
    const {solid,length}=item;
    if(!Number.isInteger(solid)||solid<0||solid>0xffffffff||length!==256*256*4)throw Error('invalid uniform block');
    const width=integer(item.width===undefined?256:item.width,'uniform width',1);
    const height=integer(item.height===undefined?256:item.height,'uniform height',1);
    if(width>256||height>256)throw Error('invalid uniform dimensions');
    const key=solid+':'+width+':'+height;
    // writeBlocks reads the bytes only in a bounded batch, after closure validation.
    return {id,get bytes(){
      const hit=uniform.get(key);
      if(hit)return hit;
      const words=new Uint32Array(length/4);
      if(width===256)words.fill(solid,0,width*height);
      else for(let y=0;y<height;y++)words.fill(solid,y*256,y*256+width);
      const pixels=new Uint8Array(words.buffer);
      if(uniform.size<(share?64:4))uniform.set(key,pixels);
      return pixels;
    }};
  });
}
function preservedSections(value:unknown):{manifestExtras:Readonly<Record<string,unknown>>;sections:PortableSectionInput[]}{if(!value||typeof value!=='object')return {manifestExtras:{},sections:[]};const x=value as {manifestExtras?:unknown;optionalSections?:unknown},manifestExtras=x.manifestExtras&&typeof x.manifestExtras==='object'&&!Array.isArray(x.manifestExtras)?x.manifestExtras as Record<string,unknown>:{},sections:PortableSectionInput[]=[];
  if(Array.isArray(x.optionalSections))for(const item of x.optionalSections){if(!item||typeof item!=='object')continue;const s=item as {id?:unknown;type?:unknown;required?:unknown;codec?:unknown;bytes?:unknown;descriptorExtras?:unknown};const descriptorExtras=s.descriptorExtras&&typeof s.descriptorExtras==='object'?s.descriptorExtras as Record<string,unknown>:undefined;sections.push({id:String(s.id??''),type:String(s.type??''),required:false,codec:'none',bytes:uint8(s.bytes,'optional bytes'),...(descriptorExtras?{descriptorExtras}:{})});}return {manifestExtras,sections};}
// Capacity is advisory. A slow quota estimate must never hold up a
// verified commit. Refresh in the background and bound outstanding queries.
let pendingEstimate=false,nextEstimate=0,latestEstimate:Awaited<ReturnType<typeof storageInfo>>|undefined;
function protectionStorageInfo(){
  if(!pendingEstimate&&performance.now()>=nextEstimate){
    pendingEstimate=true;
    void storageInfo().then(value=>{latestEstimate=value;},()=>{}).finally(()=>{
      nextEstimate=performance.now()+10_000;pendingEstimate=false;
    });
  }
  return latestEstimate;
}
async function storageInfo(){const storage=(navigator as unknown as {storage?:{persisted?:()=>Promise<boolean>;estimate?:()=>Promise<{usage?:number;quota?:number}>}}).storage;let persisted:boolean|null=null,usage:number|null=null,quota:number|null=null;try{persisted=storage?.persisted?await storage.persisted():null;}catch{}try{const estimate=storage?.estimate?await storage.estimate():null;usage=estimate?.usage??null;quota=estimate?.quota??null;}catch{}return {persisted,usage,quota};}
function split(path:string){const parts=path.split('/').filter(Boolean);if(parts.some(x=>x==='.'||x==='..'||!/^[A-Za-z0-9._:-]+$/.test(x)))throw new Error('invalid working path');return parts;}
function uint8(value:unknown,name:string){if(value instanceof Uint8Array)return value;throw new Error('invalid '+name);}
function stringArray(value:unknown,name:string){if(!Array.isArray(value)||value.some(x=>typeof x!=='string'))throw new Error('invalid '+name);return value as string[];}
function integer(value:unknown,name:string,min:number){if(typeof value!=='number'||!Number.isSafeInteger(value)||value<min)throw new Error('invalid '+name);return value;}
function isUuid(value:string){return /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);}
function uuid(value:unknown,name:string){if(typeof value!=='string'||!isUuid(value))throw new Error('invalid '+name);return value;}
function reply(id:number,ok:boolean,result?:unknown,error?:unknown,transfer:Transferable[]=[]){out.postMessage(ok?{id,ok:true,result}:{id,ok:false,error:error instanceof Error?error.message:String(error??'persistence failure')},transfer);}

function openDb():Promise<IDBDatabase>{return new Promise((resolve,reject)=>{const request=indexedDB.open('illustro-m05-working',1);request.onupgradeneeded=()=>{if(!request.result.objectStoreNames.contains('files'))request.result.createObjectStore('files');};request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});}
function idbPut(db:IDBDatabase,key:string,value:Uint8Array){return new Promise<void>((resolve,reject)=>{const tx=db.transaction('files','readwrite');tx.objectStore('files').put(value.byteLength===value.buffer.byteLength?value:value.slice(),key);tx.oncomplete=()=>resolve();tx.onabort=()=>reject(tx.error??new Error('保存処理が中断されました。'));});}
function idbGet(db:IDBDatabase,key:string){return new Promise<Uint8Array|null>((resolve,reject)=>{const tx=db.transaction('files','readonly'),request=tx.objectStore('files').get(key);request.onsuccess=()=>{const value=request.result;resolve(value instanceof Uint8Array?value:value instanceof ArrayBuffer?new Uint8Array(value):null);};request.onerror=()=>reject(request.error);});}
function idbHas(db:IDBDatabase,key:string){return new Promise<boolean>((resolve,reject)=>{const tx=db.transaction('files','readonly'),request=tx.objectStore('files').count(key);request.onsuccess=()=>resolve(request.result>0);request.onerror=()=>reject(request.error);});}
function idbDelete(db:IDBDatabase,key:string){return new Promise<void>((resolve,reject)=>{const tx=db.transaction('files','readwrite');tx.objectStore('files').delete(key);tx.oncomplete=()=>resolve();tx.onabort=()=>reject(tx.error??new Error('保存処理が中断されました。'));});}
// All directory keys start with a slash-terminated prefix. The next
// exclusive bound replaces the terminal slash with its successor "0".
function idbEntries(db:IDBDatabase,path:string){return new Promise<Entry[]>((resolve,reject)=>{const prefix=path.replace(/\/+$/,'')+'/',entries=new Map<string,'file'|'directory'>(),tx=db.transaction('files','readonly'),request=tx.objectStore('files').openKeyCursor(IDBKeyRange.bound(prefix,prefix.slice(0,-1)+'0',false,true));request.onsuccess=()=>{const cursor=request.result;if(!cursor){resolve([...entries].map(([name,kind])=>({name,kind})));return;}const key=String(cursor.key);if(key.startsWith(prefix)){const rest=key.slice(prefix.length),slash=rest.indexOf('/'),name=slash<0?rest:rest.slice(0,slash);if(name)entries.set(name,slash<0?'file':'directory');}cursor.continue();};request.onerror=()=>reject(request.error);});}

function requestedSelection(value:unknown,width:number,height:number):SelectionRect|null{
  if(value===undefined||value===null)return null;
  if(!value||typeof value!=='object'||Array.isArray(value))throw new Error('選択範囲の形式が正しくありません。');
  const fields=value as Record<string,unknown>;
  if(['x','y','width','height'].some(key=>typeof fields[key]!=='number'||!Number.isFinite(fields[key]))||
    (fields.width as number)<=0||(fields.height as number)<=0)throw new Error('選択範囲の数値が正しくありません。');
  const rect=clampSelectionRect(value as SelectionRect,width,height);
  return rect.width>0&&rect.height>0
    ?readEditorState({version:2,selectedLayerId:'',selection:{kind:'rectangle',rect}},width,height).selection:null;
}
async function publishCurrent(patch:Partial<WorkEntry>){if(!libraryWork)return;const old=libraryWork,current=await getWork(old.documentId);if(!current)throw new Error('この作品は作品一覧から削除されています。');const entry={...current,...patch,writerEpochId:old.writerEpochId,...(patch.revisionId&&patch.revisionId!==current.revisionId?{previous:{writerEpochId:current.writerEpochId,revisionId:current.revisionId,protectedThrough:current.protectedThrough}}:{})};await publishWork(entry,old.writerEpochId);libraryWork=entry;}

type VerifiedHead={revisionId:string;selectedLayerId:string;width:number;height:number};
const protectionProofs=new Map<string,ContiguousProtection<VerifiedHead>>();
