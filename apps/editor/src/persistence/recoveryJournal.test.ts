import {beforeAll,describe,it,expect,vi} from 'vitest';
import {linkFrom,validateLink} from './journalLink';
import {CoreDocument} from '@illustro/core';
import type {WorkEntry} from './workLibrary';

let worker:typeof import('./persistence.worker');
beforeAll(async()=>{vi.stubGlobal('self',{postMessage(){}});worker=await import('./persistence.worker');});
class ReadOnlyStore{
  files=new Map<string,Uint8Array>();
  reads:string[]=[];
  async get(path:string){this.reads.push(path);return this.files.get(path)?.slice()??null;}
  async frame(path:string,record:unknown){
    const bytes=new TextEncoder().encode(JSON.stringify(record)),digest=await crypto.subtle.digest('SHA-256',bytes);
    const framed=new Uint8Array(12+bytes.length+32);
    framed.set(new TextEncoder().encode('ILJRNL01'));
    new DataView(framed.buffer).setUint32(8,bytes.length,true);
    framed.set(bytes,12);framed.set(new Uint8Array(digest),12+bytes.length);
    this.files.set(path,framed);
  }
}

async function journal(length=4){
  const store=new ReadOnlyStore(),doc=new CoreDocument({width:256,height:256}),layer=doc.defaultRasterLayerId;
  const documentId=doc.root.documentId,writerEpochId=doc.writerEpochId,path='m05/sessions/'+documentId+'/'+writerEpochId;
  const frame=(seq:number)=>path+'/commits/'+String(seq).padStart(20,'0')+'.frame';
  const heads=[doc.head],blocks:string[]=[];
  await store.frame(path+'/base.frame',doc.capturePersistenceSnapshot());
  for(let i=1;i<=length;i++){
    const tx=doc.begin('edit');
    if(i<=4)tx.setPixel(layer,9,8,[i,3,1,255]);
    else tx.renameLayer(layer,'Layer '+i);
    const packet=doc.captureRecoveryPacket(tx.commit().persistence);
    heads.push(doc.head);
    for(const [id,bytes] of doc.recoveryBlockPayloads(packet)){
      const file=path+'/blocks/'+id+'.bin';
      store.files.set(file,bytes);blocks.push(file);
    }
    await store.frame(frame(i),packet);
  }
  const entry:WorkEntry={documentId,writerEpochId,name:doc.root.name,width:256,height:256,createdAt:1,updatedAt:2,
    openedAt:3,selectedLayerId:layer,thumbnail:null,thumbnailRevision:null,revisionId:doc.head,protectedThrough:String(length),
    previous:{writerEpochId,revisionId:heads[length-1]!,protectedThrough:String(length-1)}};
  const open=(options:Parameters<typeof worker.loadLibraryWork>[2]={})=>worker.loadLibraryWork(store as any,entry,options);
  return {store,entry,open,frame,heads,blocks,path,layer};
}

function hydrate(result:Awaited<ReturnType<typeof worker.loadLibraryWork>>){
  return CoreDocument.restore({snapshot:result.snapshot,consumeBlocks:true,
    blockPayloads:new Map(result.blocks.map(block=>[block.id,block.bytes]))});
}

describe('library journal recovery',()=>{
  it('streams a long history, keeps all edits and skips optional cache reads when requested',async()=>{
    const {store,open,heads,layer}=await journal(1025);
    const result=await open({strictHead:true,skipProjection:true});
    expect(result.fallback).toBe(false);
    expect(result.protectedThrough).toBe('1025');
    expect(store.reads.filter(path=>path.includes('/commits/')).length).toBe(1025);
    expect(store.reads.some(path=>path.includes('/projection'))).toBe(false);
    const doc=hydrate(result);
    expect(doc.revisionCount).toBe(1026);
    expect(doc.head).toBe(heads[1025]);
    expect(doc.readPixel(layer,9,8)).toEqual([4,3,1,255]);
    doc.undo();expect(doc.head).toBe(heads[1024]);
    doc.redo();expect(doc.head).toBe(heads[1025]);
  },15000);
  it('rejects a corrupt head in strict mode and reads the exact previous revision only on request',async()=>{
    const {store,open,frame,heads,layer,entry}=await journal();
    const tail=store.files.get(frame(4))!;tail[19]=tail[19]!^1;
    await expect(open({strictHead:true})).rejects.toThrow('integrity');
    const previous=await open({previousOnly:true,skipProjection:true});
    expect(previous.fallback).toBe(true);
    expect(previous.snapshot.snapshotRevisionId).toBe(heads[3]);
    expect(hydrate(previous).readPixel(layer,9,8)).toEqual([3,3,1,255]);
    expect((await open()).fallback).toBe(true);
    await expect(worker.loadLibraryWork(store as any,{...entry,previous:null},{previousOnly:true})).rejects.toThrow('前の保存');
  });
  it.each(['gap','truncated block','bad frame','wrong session'])('rescues only a contiguous prefix after %s',async kind=>{
    const {store,open,frame,heads,layer,blocks}=await journal();
    if(kind==='gap')store.files.delete(frame(3));
    if(kind==='truncated block')store.files.set(blocks[2]!,new Uint8Array(4));
    if(kind==='bad frame')store.files.set(frame(3),new Uint8Array(5));
    if(kind==='wrong session'){
      const packet=JSON.parse(new TextDecoder().decode(store.files.get(frame(3))!.subarray(12,-32)));
      packet.handoff.writerEpochId=crypto.randomUUID();
      await store.frame(frame(3),packet);
    }
    await expect(open({strictHead:true})).rejects.toThrow();
    await expect(open({previousOnly:true})).rejects.toThrow();
    const result=await open({prefixOnly:true});
    expect(result.fallback).toBe(true);
    expect(result.protectedThrough).toBe('2');
    expect(result.projectionCache).toBeNull();
    const doc=hydrate(result);
    expect(doc.head).toBe(heads[2]);expect(doc.readPixel(layer,9,8)).toEqual([2,3,1,255]);
    doc.undo();expect(doc.readPixel(layer,9,8)).toEqual([1,3,1,255]);
    expect(store.files.has(frame(4))).toBe(true);
  });
  it('never substitutes another revision for a missing gallery head or a selected Undo',async()=>{
    const {entry,store,heads}=await journal();
    const read=(revisionId:string)=>worker.loadLibraryWork(store as any,{...entry,revisionId},{strictHead:true});
    await expect(read(crypto.randomUUID())).rejects.toThrow('revision unavailable');
    expect(hydrate(await read(heads[2]!)).head).toBe(heads[2]);
  });
  it('shares exact repeats, but keeps changes outside of the sample and preserves separate Undo values',async()=>{
    const {store,open,blocks,layer}=await journal();
    store.files.set(blocks[1]!,store.files.get(blocks[0]!)!.slice());
    const result=await open({strictHead:true});
    expect(result.blocks[1]!.bytes).toBe(result.blocks[0]!.bytes);
    expect(result.blocks[2]!.bytes).not.toBe(result.blocks[1]!.bytes);
    const doc=hydrate(result);doc.undo();
    expect(doc.readPixel(layer,9,8)).toEqual([3,3,1,255]);
    doc.undo();expect(doc.readPixel(layer,9,8)).toEqual([1,3,1,255]);
  });
  it('does not read an oversized optional layer or depend on an accessible cache directory',async()=>{
    const {store,path,open,heads}=await journal();
    const width=8192,height=8192;
    await store.frame(path+'/projection.frame',{version:1,revisionId:heads[4],generationId:crypto.randomUUID(),width,height,
      layers:[{surfaceId:crypto.randomUUID(),encoding:'gzip-rgba8',rawLength:width*height*4}]});
    expect((await open({strictHead:true})).projectionCache).toBeNull();
    expect(store.reads.some(path=>path.includes('/projection-data/'))).toBe(false);
    const read=store.get.bind(store);
    store.get=async path=>{if(path.includes('/projection'))throw Error('cache unavailable');return read(path);};
    const loaded=await open({strictHead:true});
    expect(loaded.projectionCache).toBeNull();
    expect(hydrate(loaded).head).toBe(heads[4]);
  });
});

it('retains hashes from verified writes, detects a same-size changed block and rescues its predecessor',async()=>{
  const {store,open,blocks,frame,path,heads,layer}=await journal();
  const readPacket=(i:number)=>JSON.parse(new TextDecoder().decode(store.files.get(frame(i))!.subarray(12,-32)));
  const writeStore=Object.assign(store,{async put(file:string,bytes:Uint8Array){store.files.set(file,bytes.slice());}});
  const hashes=new Map<string,string>();
  for(let index=0;index<blocks.length;index++){
    const file=blocks[index]!,packet=readPacket(index+1),bytes=store.files.get(file)!;
    store.files.delete(file);
    const batch=[{id:packet.blocks[0].id,bytes}];
    await worker.writeBlocks(writeStore as any,path,batch,hashes);
    await worker.writeBlocks(writeStore as any,path,batch,hashes);
    await store.frame(frame(index+1),worker.withBlockDigests(packet,hashes));
  }
  expect(hashes.size).toBe(4);
  expect(hydrate(await open({strictHead:true})).head).toBe(heads[4]);
  const corrupt=store.files.get(blocks[2]!)!;corrupt[100]=corrupt[100]!^1;
  await expect(open({strictHead:true})).rejects.toThrow('block integrity');
  const rescue=await open({prefixOnly:true});
  expect(rescue.protectedThrough).toBe('2');
  expect(hydrate(rescue).readPixel(layer,9,8)).toEqual([2,3,1,255]);
});

it('requires a verified block digest for both the original and the split recovery base',async()=>{
  const {store,entry,open,path}=await journal();
  const latest=hydrate(await open()),snapshot=latest.capturePersistenceSnapshot();
  const blocks=[...latest.persistenceBlockPayloads(snapshot)].map(([id,bytes])=>({id,bytes}));
  const hashes=await worker.writeBlocks(store as any,path,blocks);
  const verified=worker.withBlockDigests(snapshot,hashes);
  const {recoveryParts,recoveryReader}=await import('./recoveryRecords');
  const reader=recoveryReader();
  for(const part of recoveryParts(verified,512))reader.append(part);
  expect(reader.finish()).toEqual(verified);
  const readBase=()=>worker.loadLibraryWork(store as any,{...entry,protectedThrough:'0'},{strictHead:true});
  await store.frame(path+'/base.frame',verified);
  expect(hydrate(await readBase()).head).toBe(latest.head);
  const changed=store.files.get(path+'/blocks/'+blocks[0]!.id+'.bin')!;
  changed[17]=changed[17]!^1;
  await expect(readBase()).rejects.toThrow('block integrity');
  expect(()=>worker.withBlockDigests(snapshot,new Map())).toThrow('digest');
});

it('carries verified pixels across staged worker messages, record chunks and a later commit',async()=>{
  const disk=new ReadOnlyStore();
  // The worker sees an empty private origin. Only file reads/writes are
  // supplied here, so a gallery publication by init-blocks would fail.
  const directory=(prefix:string):any=>({
    getDirectoryHandle:async(name:string)=>directory(!prefix&&name.startsWith('illustro-')?'':prefix+name+'/'),
    async getFileHandle(name:string,options:{create:boolean}){
      const path=prefix+name;
      if(!disk.files.has(path)&&!options.create)throw new DOMException('missing','NotFoundError');
      return {
        async getFile(){return {arrayBuffer:async()=>disk.files.get(path)!.slice().buffer};},
        async createWritable(){
          let pending:Uint8Array;
          return {async write(bytes:Uint8Array){pending=bytes.slice();},async close(){disk.files.set(path,pending);}};
        },
      };
    },
  });
  vi.stubGlobal('navigator',{storage:{getDirectory:async()=>directory('')}});
  let serial=0;
  const send=(type:string,payload:object)=>new Promise<void>((resolve,reject)=>{
    const id=++serial;
    (self as any).postMessage=(reply:{id:number;ok:boolean;error?:string})=>{
      if(reply.id!==id)return reject(Error('unexpected worker reply'));
      if(reply.ok)resolve();else reject(Error(reply.error));
    };
    (self as any).onmessage({data:{id,type,...payload}});
  });
  const source=new CoreDocument({width:1024,height:1280}),layer=source.defaultRasterLayerId;
  const fill=source.begin('fill');
  fill.replaceLayerRaster(layer,new Uint8Array(1024*1280*4).fill(219));fill.commit();
  for(let i=0;i<100;i++){
    const tx=source.begin('rename');tx.renameLayer(layer,'layer '+i);tx.commit();
  }
  const snapshot=source.capturePersistenceSnapshot(),blockPayloads=source.persistenceBlockPayloads(snapshot);
  const doc=CoreDocument.restore({snapshot,blockPayloads}),identity={documentId:doc.root.documentId,writerEpochId:doc.writerEpochId};
  const path='m05/sessions/'+identity.documentId+'/'+identity.writerEpochId;
  const blocks=[...doc.blockTransfers(snapshot,true)];
  expect(blocks.length).toBeGreaterThan(16);
  await send('init-blocks',{...identity,offset:0,blocks:blocks.slice(0,16)});
  const init={...identity,staged:true,snapshot,blocks:[]};
  await expect(send('init',init)).rejects.toThrow('incomplete initial raster');
  expect(disk.files.has(path+'/base.frame')).toBe(false);
  await send('init-blocks',{...identity,offset:16,blocks:blocks.slice(16)});
  await send('init',init);
  expect([...disk.files.keys()].some(key=>key.includes('/base-parts/'))).toBe(true);
  const pixel=doc.begin('pixel');pixel.setPixel(layer,17,21,[4,5,6,255]);
  const packet=doc.captureRecoveryPacket(pixel.commit().persistence);
  await send('protect',{...identity,packet,selectedLayerId:layer,blocks:[...doc.blockTransfers(packet,true)],
    supportedAlgorithms:packet.handoff.requiredAlgorithmVersionRefs});
  const entry:WorkEntry={...identity,name:doc.root.name,width:1024,height:1280,createdAt:1,updatedAt:2,openedAt:3,
    selectedLayerId:layer,thumbnail:null,thumbnailRevision:null,revisionId:doc.head,protectedThrough:'1',previous:null};
  const open=()=>worker.loadLibraryWork(disk as any,entry,{strictHead:true});
  const restored=hydrate(await open());
  expect(restored.readPixel(layer,17,21)).toEqual([4,5,6,255]);
  restored.undo();expect(restored.readPixel(layer,17,21)).toEqual([219,219,219,219]);
  const last=disk.files.get(path+'/blocks/'+blocks.at(-1)!.id+'.bin')!;
  last[15]=last[15]!^1;
  await expect(open()).rejects.toThrow('block integrity');
  vi.unstubAllGlobals();
});

it('recovers matching layer images without the journal, and rejects damage or changed layer identities',async()=>{
  const {entry,store,path}=await journal();
  const first=crypto.randomUUID(),second=crypto.randomUUID();
  const row={...entry,previewLayers:[{surfaceId:first,opacity:1,visible:true,baseColor:'white' as const},
    {surfaceId:second,opacity:.6,visible:false}]};
  store.files.clear();
  const disk=Object.assign(store,{async put(file:string,bytes:Uint8Array){store.files.set(file,bytes.slice());}});
  const pixels=new Uint8Array(128*128*4);pixels.set([99,3,6,255]);
  await worker.storeProjectionDelta(disk as any,{...entry,path},entry.revisionId,256,256,128,[first,second],
    [{surfaceId:second,key:'0,0',pixels}],true);
  const lookup=(value:WorkEntry)=>worker.rescueIndex(disk as any,value);
  const image=await lookup(row);expect(image?.index.revisionId).toBe(row.revisionId);
  expect((await lookup({...row,revisionId:crypto.randomUUID()}))?.index.revisionId).toBe(row.revisionId);
  expect(await lookup({...row,previewLayers:row.previewLayers.slice(1)})).toBeNull();
  const {pictureCopy}=await import('./pictureRecovery');
  const load=()=>pictureCopy(row,surface=>worker.rescueTiles(disk as any,path,image!.index,surface));
  const {document,selectedLayerId}=await load();
  expect(document.root.documentId).not.toBe(row.documentId);
  expect(document.root.rootLayerIds.length).toBe(2);
  expect(document.root.getLayer(selectedLayerId)).toMatchObject({opacity:.6,visible:false});
  expect(document.readPixel(selectedLayerId,0,0)).toEqual([99,3,6,255]);
  expect(document.commitSequence).toBe(0n);
  const tile=[...disk.files.keys()].find(k=>k.endsWith('.bin'))!;
  disk.files.get(tile)![0]=255;
  await expect(load()).rejects.toThrow('保存画像');
});

describe('linked reopen without copying saved pixels',()=>{
  it('reads only the closed range and keeps undo, redo and a later branch across empty reopens',async()=>{
    const {store,open,entry,heads,layer,frame}=await journal();
    const first=hydrate(await open({strictHead:true}));
    first.undo();
    const selected={...entry,revisionId:first.head};
    const link=linkFrom(selected,undefined,first.writerEpochId,first.redoRevisionIds);
    const path='m05/sessions/'+entry.documentId+'/';
    await store.frame(path+first.writerEpochId+'/base.frame',link);
    // Even a valid-looking extra record in a closed writer is outside the published prefix.
    store.files.set(frame(5),store.files.get(frame(4))!);
    const bare={...selected,writerEpochId:first.writerEpochId,protectedThrough:'0'};
    const again=await worker.loadLibraryWork(store as any,bare,{strictHead:true});
    expect(store.reads).not.toContain(frame(5));
    const next=hydrate(again);
    expect(next.readPixel(layer,9,8)).toEqual([3,3,1,255]);
    const second=linkFrom(bare,again.link,next.writerEpochId,next.redoRevisionIds);
    expect(second.segments).toEqual(link.segments);
    await store.frame(path+next.writerEpochId+'/base.frame',second);
    next.redo();expect(next.head).toBe(heads[4]);next.undo();
    const edit=next.begin('new branch');edit.setPixel(layer,9,8,[99,3,1,255]);
    const packet=next.captureRecoveryPacket(edit.commit().persistence);
    const current=path+next.writerEpochId,tail=current+'/commits/00000000000000000001.frame';
    await store.frame(tail,packet);
    for(const [id,bytes] of next.recoveryBlockPayloads(packet))store.files.set(current+'/blocks/'+id+'.bin',bytes);
    const latest={...bare,writerEpochId:next.writerEpochId,revisionId:next.head,protectedThrough:'1'};
    const read=async(prefixOnly=false)=>hydrate(await worker.loadLibraryWork(store as any,latest,{strictHead:true,prefixOnly}));
    const resumed=await read();expect(resumed.readPixel(layer,9,8)).toEqual([99,3,1,255]);
    resumed.undo();expect(resumed.head).toBe(heads[3]);resumed.redo();expect(resumed.head).toBe(next.head);
    store.files.delete(tail);
    await expect(read()).rejects.toThrow('gap');
    expect((await read(true)).head).toBe(heads[3]);
    store.files.delete(frame(2));expect((await read(true)).head).toBe(heads[1]);
  });
  it('uses an exact previous image after a legacy full reopen, ignoring other revisions',async()=>{
    const {store,entry,heads}=await journal(2);
    const epoch=crypto.randomUUID(),path='m05/sessions/'+entry.documentId+'/'+epoch;
    const row={...entry,previous:{...entry,writerEpochId:epoch}};
    const read=()=>worker.loadLibraryWork(store as any,row,{strictHead:true});
    const index={version:4,width:256,height:256,tileSize:128,surfaceIds:[crypto.randomUUID()],tiles:[]};
    await store.frame(path+'/projection-v2.frame',{...index,revisionId:heads[1]});
    expect((await read()).projectionCache).toBeNull();
    await store.frame(path+'/projection-v2.frame',{...index,revisionId:entry.revisionId});
    const matched=await read();
    expect(matched.projectionEpoch).toBe(epoch);
    expect(matched.projectionCache?.revisionId).toBe(entry.revisionId);
    expect(matched.projectionCache).toMatchObject({verifiedTiles:true});
  });
  it('rejects duplicate, mismatched and cyclic references even in a correctly framed file',async()=>{
    const {store,entry,open}=await journal(2);
    const writerEpochId=hydrate(await open()).writerEpochId;
    const link=linkFrom(entry,undefined,writerEpochId);
    expect(()=>validateLink({...link,segments:[...link.segments,...link.segments]},link)).toThrow('Cyclic');
    expect(()=>validateLink({...link,parent:{...link.parent,protectedThrough:'1'}},link)).toThrow('mismatch');
    const row={...entry,writerEpochId,protectedThrough:'0'};
    await store.frame('m05/sessions/'+entry.documentId+'/'+writerEpochId+'/base.frame',{...link,origin:writerEpochId});
    await expect(worker.loadLibraryWork(store as any,row,{strictHead:true})).rejects.toThrow('link');
  });
});
