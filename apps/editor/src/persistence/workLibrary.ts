import {PREVIEW_VERSION,previewImages,type PreviewSize,type PreviewImages} from './previewImages';
import type {CorePersistenceSnapshotV1} from '@illustro/core';
import type {SelectionRect} from '../strokeSelection';

/** Catalog publication is one IndexedDB transaction. Its journal dependencies are
 * written and read-verified first by the M05 worker. The catalog is not a scan
 * of recovery candidates: membership and the chosen revision are explicit. */
export type WorkEntry=Readonly<{
  documentId:string;writerEpochId:string;revisionId:string;protectedThrough:string;
  name:string;width:number;height:number;createdAt:number;updatedAt:number;openedAt:number;
  selectedLayerId:string;selection?:SelectionRect|null;thumbnail:Blob|null;thumbnailRevision:string|null;
  thumbnailToken?:string;thumbnailVersion?:number;
  /** Layer order and styles are small metadata for regenerating thumbnails without opening an editor. */
  previewLayers?:readonly Readonly<{surfaceId:string;visible:boolean;opacity:number;baseColor?:'white';simpleStack?:true}>[];
  projectionEpoch?:string|undefined;redoIds?:readonly string[];
  previous:Readonly<{writerEpochId:string;revisionId:string;protectedThrough:string}>|null;
  preserved?:unknown;
  /** C05 personal catalog state. These fields do not belong to raster history. */
  catalogFolder?:string;catalogTags?:readonly string[];favorite?:boolean;trashedAt?:number|null;
}>;
// Keep the v1 database compatible with previously published QA and app builds.
// Only the gallery result is metadata-only; individual preview Blobs load on demand.
let dbPromise:Promise<IDBDatabase>|null=null;
function db(){return dbPromise??=new Promise<IDBDatabase>((resolve,reject)=>{
  const request=indexedDB.open('illustro-work-library-v1',1);
  request.onupgradeneeded=()=>{request.result.createObjectStore('works',{keyPath:'documentId'});request.result.createObjectStore('settings');};
  request.onsuccess=()=>resolve(request.result);request.onerror=()=>{dbPromise=null;reject(request.error);};
});}
export async function listWorks(includeDeleted=false):Promise<WorkEntry[]>{const database=await db();return new Promise((resolve,reject)=>{
  const result:WorkEntry[]=[],tx=database.transaction('works','readonly'),store=tx.objectStore('works');
  // A bounded batch retains neither a gallery-wide array of blobs nor a
  // separate IndexedDB task per card. The key is the documentId in v1.
  const read=(range?:IDBKeyRange)=>{
    const page=store.getAll(range,64);
    page.onsuccess=()=>{
      const rows:WorkEntry[]=page.result;
      for(const work of rows)if(!work.trashedAt||includeDeleted){
        result.push({...work,thumbnail:null,thumbnailRevision:work.thumbnail instanceof Blob&&work.thumbnail.size?work.thumbnailRevision:null});
      }
      if(rows.length===64)read(IDBKeyRange.lowerBound(rows[63]!.documentId,true));
    };
  };
  read();
  tx.oncomplete=()=>resolve(result);tx.onabort=()=>reject(tx.error);
});}
export async function getWork(id:string):Promise<WorkEntry|null>{const database=await db();return new Promise((resolve,reject)=>{
  const tx=database.transaction('works','readonly'),request=tx.objectStore('works').get(id);
  tx.oncomplete=()=>resolve(request.result??null);tx.onabort=()=>reject(tx.error);
});}
// The v1 card remains available to old readers and portable exports. Larger
// and smaller variants live outside the catalog, so autosave never copies them.
const imageKey=(id:string,size:PreviewSize)=>'work-preview:'+size+':'+id;
export async function getWorkThumbnail(documentId:string,revisionId:string,size:PreviewSize='card'):Promise<Blob|null>{
  const database=await db();
  return new Promise((resolve,reject)=>{
    const tx=database.transaction(size==='card'?['works']:['works','settings'],'readonly');
    const req=tx.objectStore('works').get(documentId);
    const extra=size==='card'?undefined:tx.objectStore('settings').get(imageKey(documentId,size));
    tx.oncomplete=()=>{
      const row=req.result as WorkEntry|undefined,item=extra?.result;
      if(!row||row.thumbnailRevision!==revisionId){resolve(null);return;}
      resolve(item&&item.token===row.thumbnailToken&&item.image instanceof Blob&&item.image.size?item.image:row.thumbnail);
    };
    tx.onabort=()=>reject(tx.error);
  });
}
export async function storeWorkThumbnail(documentId:string,revisionId:string,image:Blob,
  options:{ifToken?:string|null;imported?:boolean}={}):Promise<boolean>{
  const images=await previewImages(image),database=await db(),token=crypto.randomUUID();
  const save=(variants:PreviewImages)=>new Promise<boolean>((resolve,reject)=>{
    const tx=database.transaction(['works','settings'],'readwrite'),works=tx.objectStore('works'),
      settings=tx.objectStore('settings'),request=works.get(documentId);let stored=false;
    request.onsuccess=()=>{
      const work=request.result as WorkEntry|undefined;
      // A slow repair must not replace a live capture, even at the same revision.
      if(!work||work.trashedAt||work.revisionId!==revisionId||
        (options.ifToken!==undefined&&(work.thumbnailToken??null)!==options.ifToken)||
        (options.imported&&work.thumbnailRevision===revisionId&&work.thumbnail))return;
      works.put({...work,thumbnail:variants.card,thumbnailRevision:revisionId,
        thumbnailVersion:options.imported?0:PREVIEW_VERSION,thumbnailToken:token});
      for(const size of ['tiny','large'] as const){
        const key=imageKey(documentId,size);
        if(variants[size])settings.put({token,image:variants[size]},key);
        else settings.delete(key);
      }
      stored=true;
    };
    tx.oncomplete=()=>resolve(stored);tx.onabort=()=>reject(tx.error);
  });
  try{return await save(images);}
  catch(error){
    if(!(error instanceof DOMException&&error.name==='QuotaExceededError'&&(images.large||images.tiny)))throw error;
    return save({card:images.card});
  }
}
export async function publishWork(entry:WorkEntry,expectedEpoch:string|null,expectedHead?:{revisionId:string;protectedThrough:string}){const database=await db();await new Promise<void>((resolve,reject)=>{
  const tx=database.transaction(['works','settings'],'readwrite'),works=tx.objectStore('works'),request=works.get(entry.documentId);let reason:Error|null=null;
  request.onsuccess=()=>{const current=request.result as WorkEntry|undefined;
    if((current?.writerEpochId??null)!==expectedEpoch||
       expectedHead&&(current?.revisionId!==expectedHead.revisionId||current.protectedThrough!==expectedHead.protectedThrough||current.trashedAt)){reason=new Error('この作品は別の画面で更新されています。マイ作品から開き直すか、作品ファイルを保存してください。');tx.abort();return;}
    const merged:WorkEntry={
      ...entry,
      // Thumbnail generation runs independently of the writer. Keep the image
      // read in THIS transaction, never the one from a pre-save snapshot.
      ...(current?{thumbnail:current.thumbnail,thumbnailRevision:current.thumbnailRevision,
        thumbnailVersion:current.thumbnailVersion??0,thumbnailToken:current.thumbnailToken??''}:{}),
      catalogFolder:current?.catalogFolder??entry.catalogFolder??'',
      catalogTags:current?.catalogTags??entry.catalogTags??[],
      favorite:current?.favorite??entry.favorite??false,
      trashedAt:current?.trashedAt??entry.trashedAt??null
    };
    works.put(merged);
    if(!merged.trashedAt){
      tx.objectStore('settings').delete('deleted:'+entry.documentId);
      tx.objectStore('settings').put(entry.documentId,'last-work');
    }
  };
  tx.oncomplete=()=>resolve();tx.onabort=()=>reject(reason??tx.error??new Error('作品の保存に失敗しました。'));
});const read=await getWork(entry.documentId);if(!read||read.revisionId!==entry.revisionId||read.writerEpochId!==entry.writerEpochId)throw new Error('作品の保存結果を確認できませんでした。');}
export async function updateWork(id:string,change:(entry:WorkEntry)=>WorkEntry){const database=await db();await new Promise<void>((resolve,reject)=>{
  const tx=database.transaction('works','readwrite'),store=tx.objectStore('works'),request=store.get(id);let reason:Error|null=null;
  request.onsuccess=()=>{if(!request.result){reason=new Error('作品が見つかりません。');tx.abort();return;}try{store.put(change(request.result));}catch(error){reason=error instanceof Error?error:Error(String(error));tx.abort();}};
  tx.oncomplete=()=>resolve();tx.onabort=()=>reject(reason??tx.error);
});}
/** Ordinary deletion is reversible. Recovery bytes are kept until explicit purge. */
export async function deleteWork(id:string){
  const database=await db();
  await new Promise<void>((resolve,reject)=>{
    const tx=database.transaction(['works','settings'],'readwrite'),works=tx.objectStore('works'),
      settings=tx.objectStore('settings'),lookup=works.get(id),last=settings.get('last-work');
    let reason:Error|null=null;
    lookup.onsuccess=()=>{
      const entry=lookup.result as WorkEntry|undefined;
      if(!entry){reason=Error('作品が見つかりません。');tx.abort();return;}
      works.put({...entry,trashedAt:Date.now()});
      settings.put(true,'deleted:'+id);
    };
    last.onsuccess=()=>{if(last.result===id)settings.delete('last-work');};
    tx.oncomplete=()=>resolve();tx.onabort=()=>reject(reason??tx.error??Error('作品をゴミ箱へ移せませんでした。'));
  });
  if(!(await getWork(id))?.trashedAt)throw Error('ゴミ箱への移動を確認できませんでした。');
}
export async function restoreWork(id:string){
  const database=await db();
  await new Promise<void>((resolve,reject)=>{
    const tx=database.transaction(['works','settings'],'readwrite'),
      works=tx.objectStore('works'),settings=tx.objectStore('settings'),req=works.get(id);
    let reason:Error|null=null;
    req.onsuccess=()=>{
      const work=req.result as WorkEntry|undefined;
      if(!work){reason=Error('ゴミ箱に作品がありません。');tx.abort();return;}
      works.put({...work,trashedAt:null});
      settings.delete('deleted:'+id);
    };
    tx.oncomplete=()=>resolve();tx.onabort=()=>reject(reason??tx.error??Error('作品を復元できませんでした。'));
  });
  if((await getWork(id))?.trashedAt)throw Error('作品の復元結果を確認できませんでした。');
}
/** Permanent removal is separate and must be explicitly confirmed by the UI. */
export async function purgeWork(id:string){
  const database=await db();
  await new Promise<void>((resolve,reject)=>{
    const tx=database.transaction(['works','settings'],'readwrite'),settings=tx.objectStore('settings');
    tx.objectStore('works').delete(id);settings.delete(imageKey(id,'tiny'));settings.delete(imageKey(id,'large'));settings.put(true,'deleted:'+id);
    tx.oncomplete=()=>resolve();tx.onabort=()=>reject(tx.error??Error('作品を完全に削除できませんでした。'));
  });
  if(await getWork(id))throw Error('作品を完全に削除できませんでした。');
}
export type CatalogChanges=Readonly<{folder?:string;tags?:readonly string[];favorite?:boolean}>;
export function normalizeCatalog(changes:CatalogChanges){
  return {
    ...(changes.folder!==undefined?{catalogFolder:changes.folder.trim().slice(0,80)}:{}),
    ...(changes.tags!==undefined?{catalogTags:[...new Set(changes.tags.map(v=>v.trim().slice(0,32)).filter(Boolean))].slice(0,16)}:{}),
    ...(changes.favorite!==undefined?{favorite:changes.favorite}:{}),
  };
}
export async function updateWorkCatalog(id:string,changes:CatalogChanges){
  const patch=normalizeCatalog(changes);
  await updateWork(id,work=>{
    if(work.trashedAt)throw Error('この作品はゴミ箱にあります。');
    return {...work,...patch};
  });
  return patch;
}
/** Clear the My Works catalog without changing the database version. */
export async function resetWorkLibrary(){const database=await db();await new Promise<void>((resolve,reject)=>{
  const tx=database.transaction(['works','settings'],'readwrite');
  tx.objectStore('works').clear();tx.objectStore('settings').clear();
  tx.oncomplete=()=>resolve();tx.onabort=()=>reject(tx.error);
});}
export async function lastWorkId():Promise<string|null>{const database=await db();return new Promise((resolve,reject)=>{
  const tx=database.transaction('settings','readonly'),request=tx.objectStore('settings').get('last-work');tx.oncomplete=()=>resolve(request.result??null);tx.onabort=()=>reject(tx.error);
});}
export function namedSnapshot(snapshot:CorePersistenceSnapshotV1,name:string,documentId?:string):CorePersistenceSnapshotV1{
  const clean=name.trim().slice(0,120);if(!clean)throw new Error('作品名を入力してください。');
  const now=Date.now();return {...snapshot,revisions:snapshot.revisions.map(revision=>({...revision,root:{...revision.root,name:clean,...(documentId?{documentId,createdAt:now,modifiedAt:now}:{})}}))};
}

export async function isWorkDeleted(id:string):Promise<boolean>{const database=await db();return new Promise((resolve,reject)=>{const tx=database.transaction('settings'),request=tx.objectStore('settings').get('deleted:'+id);tx.oncomplete=()=>resolve(request.result===true);tx.onabort=()=>reject(tx.error);});}
