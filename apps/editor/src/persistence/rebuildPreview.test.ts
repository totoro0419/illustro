import {beforeAll,expect,it,vi} from 'vitest';
import {unzlibSync} from 'fflate';
import {CoreDocument} from '@illustro/core';
import {CanonicalBuilder,referenceBrushes} from '@illustro/brush-rt';
import {EditorController} from '../controller';
import {captureExport,renderFrozenArtworkOnCpu} from '../export/basicExport';
import {rebuildPreview,savedStack} from './rebuildPreview';
import {previewLayer} from './previewLayers';
import {describeStroke,strokeTilesForCanvas} from '../strokeCommit';
import type {WorkEntry} from './workLibrary';
import type {PreviewSources} from './persistence.worker';

let worker:typeof import('./persistence.worker');
beforeAll(async()=>{vi.stubGlobal('self',{postMessage(){}});worker=await import('./persistence.worker');});
function fixture(doc:CoreDocument){
  const {width,height,documentId}=doc.root,writerEpochId=doc.writerEpochId,path='m05/sessions/'+documentId+'/'+writerEpochId;
  const entry:WorkEntry={documentId,writerEpochId,revisionId:doc.head,protectedThrough:'0',width,height,
    createdAt:1,updatedAt:2,openedAt:3,thumbnail:null,thumbnailRevision:null,previous:null,name:'preview',selectedLayerId:doc.defaultRasterLayerId,
    previewLayers:doc.root.rootLayerIds.map(id=>{
      const layer=doc.root.getLayer(id);
      return {surfaceId:layer.surface.descriptor.surfaceId,visible:true,opacity:1,simpleStack:true as const};
    })};
  const files=new Map<string,Uint8Array>();
  const disk={get:vi.fn(async(key:string)=>files.get(key)?.slice()??null),entries:async()=>[],
    async put(key:string,data:Uint8Array){files.set(key,data.slice());}};
  const frame=async(name:string,value:unknown)=>{
    const bytes=new TextEncoder().encode(JSON.stringify(value));
    const data=new Uint8Array(12+bytes.length+32);
    data.set(new TextEncoder().encode('ILJRNL01'));
    new DataView(data.buffer).setUint32(8,bytes.length,true);
    data.set(bytes,12);data.set(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),12+bytes.length);
    files.set(path+'/'+name,data);
  };
  const journal=async()=>{
    const snapshot=doc.capturePersistenceSnapshot();
    for(const [id,bytes] of doc.persistenceBlockPayloads(snapshot))files.set(path+'/blocks/'+id+'.bin',bytes);
    await frame('base.frame',snapshot);
  };
  const projection=(tiles:readonly {surfaceId:string;key:string;pixels:Uint8Array}[])=>worker.storeProjectionDelta(
    disk as any,{...entry,path},doc.head,width,height,128,entry.previewLayers!.map(layer=>layer.surfaceId),tiles,true);
  return {entry,disk,files,journal,projection,frame};
}

// Decode the source-resolution RGBA PNG emitted by encodePng. Compare pixels
// before any browser resizing, premultiplication or CSS.
async function finish(entry:WorkEntry,sources:PreviewSources){
  const run=rebuildPreview(entry,sources);
  for(let step=0;step<100;step++){
    const image=await run();if(!image)continue;
    const bytes=new Uint8Array(await image.arrayBuffer()),data=new DataView(bytes.buffer);
    const width=data.getUint32(16),height=data.getUint32(20);
    for(let pos=8;pos<bytes.length;pos+=12+data.getUint32(pos)){
      if(data.getUint32(pos+4)!==0x49444154)continue;
      const raw=unzlibSync(bytes.slice(pos+8,pos+8+data.getUint32(pos)));
      const pixels=new Uint8ClampedArray(width*height*4);
      for(let y=0;y<height;y++){
        const offset=(width*4+1)*y;
        expect(raw[offset]).toBe(0);
        pixels.set(raw.subarray(offset+1,offset+1+width*4),y*width*4);
      }
      return {width,height,pixels};
    }
  }
  throw Error('Preview did not finish');
}

it('preserves fine lines on fractional tile boundaries without journal reads or OffscreenCanvas',async()=>{
  const doc=new CoreDocument({width:2049,height:256});
  const {entry,disk,projection}=fixture(doc);
  const surfaceId=entry.previewLayers![0]!.surfaceId;
  const pixels=new Uint8Array(128*128*4).fill(255);
  for(let x=0;x<128;x++)pixels.set([255,0,0,255],(127*128+x)*4);
  await projection(Array.from({length:34},(_,i)=>({surfaceId,key:i%17+','+Math.floor(i/17),pixels})));
  disk.get.mockClear();
  const result=await finish(entry,worker.previewSources(disk,entry,false));
  expect([result.width,result.height]).toEqual([1024,128]);
  for(let x=0;x<1024;x++){
    const offset=(63*1024+x)*4;
    // A half-covered row is 127.5 before float32 accumulation/rounding.
    expect(Math.abs(result.pixels[offset+1]!-127.5)).toBe(.5);
    expect(result.pixels[offset]).toBe(255);
    expect(result.pixels[offset+1]).toBe(result.pixels[offset+2]);
  }
  expect(result.pixels.every((value,i)=>i%4!==3||value===255)).toBe(true);
  expect(disk.get.mock.calls.every(([path])=>path.includes('/projection-v2'))).toBe(true);
});

it('composites the saved mask, clipping and opacity on source tiles when the old gallery did not store styles',async()=>{
  const doc=new CoreDocument({width:256,height:128});
  const {entry}=fixture(doc),snapshot=doc.capturePersistenceSnapshot();
  const root=snapshot.revisions[0]!.root,layer=root.layers[0]!,base=layer.surface.descriptor.surfaceId;
  const mask={enabled:true,inverted:false,density:1,shape:'rectangle' as const,x:128,y:0,width:128,height:128};
  const top={...layer,id:crypto.randomUUID(),opacity:.5,clipSourceId:doc.defaultRasterLayerId,vectorMask:mask,
    surface:{...layer.surface,descriptor:{...layer.surface.descriptor,surfaceId:crypto.randomUUID() as typeof base}}};
  const bare={...entry,previewLayers:[{surfaceId:base,visible:true,opacity:1}]};
  const result=await finish(bare,{
    metadata:async()=>({...root,rootLayerIds:[layer.id,top.id],layers:[layer,top]}),
    replay:async()=>{throw Error('Unexpected history replay');},
    projection:async()=>({surfaceIds:[base,top.surface.descriptor.surfaceId],async read(id){
      const bytes=new Uint8Array(128*128*4);
      for(let i=0;i<bytes.length;i+=4)bytes.set(id===base?[255,0,0,255]:[0,0,255,255],i);
      if(id===base)bytes[7]=0;
      return bytes;
    }})
  });
  const pixel=(x:number)=>Array.from(result.pixels.slice(4*x,4*x+4));
  expect(pixel(126)).toEqual([255,0,0,255]);
  expect(pixel(130)).toEqual([128,0,128,255]);
  expect(pixel(129)).toEqual([0,0,0,0]);
});

it('rejects a corrupted display tile and replays the verified journal without changing source files',async()=>{
  const doc=new CoreDocument({width:256,height:128}),tx=doc.begin('ink');
  tx.setPixel(doc.defaultRasterLayerId,152,4,[67,24,125,255]);tx.commit();
  const {entry,projection,files,disk,journal}=fixture(doc);
  await journal();
  const surfaceId=entry.previewLayers![0]!.surfaceId;
  await projection(['0,0','1,0'].map(key=>({surfaceId,key,pixels:new Uint8Array(128*128*4).fill(255)})));
  const file=[...files.keys()].find(key=>key.includes('/1:0.'))!;
  files.get(file)![0]=files.get(file)![0]!^1;
  const before=files.size;
  const result=await finish(entry,worker.previewSources(disk,entry,false));
  expect(files.size).toBe(before);
  expect(result.pixels[3]).toBe(0);
  const start=4*(4*256+152);
  expect(Array.from(result.pixels.slice(start,start+4))).toEqual([67,24,125,255]);
});

it('replays a real stroke when projection is missing and refuses unbounded list-time replay',async()=>{
  const ctl=new EditorController(267,165);
  const brush=referenceBrushes.find(p=>p.id==='foundation-g-pen')??referenceBrushes[0]!;
  const builder=new CanonicalBuilder(brush,[5,7]);
  for(const x of [110,125,140,160,190,220,260])
    builder.accept({x,y:70,t:x,pressure:1,pointerType:'pen',tilt:0,azimuth:0,twist:0});
  builder.finish();
  await ctl.finishStroke(ctl.target(),builder.record());
  const {entry,disk,journal}=fixture(ctl.document);
  await journal();
  const result=await finish(entry,worker.previewSources(disk,entry,false));
  const expected=await renderFrozenArtworkOnCpu(captureExport(ctl.document));
  expect(result.pixels.some((v,i)=>i%4===3&&v>0)).toBe(true);
  expect(result.pixels.every((v,i)=>expected[i]===v)).toBe(true);
  disk.get.mockClear();
  const heavy={...entry,protectedThrough:'10000'};
  await expect(finish(heavy,worker.previewSources(disk,heavy,false))).rejects.toThrow('limit');
  expect(disk.get.mock.calls.every(([path])=>path.includes('/projection'))).toBe(true);
});

it('reads the exact stack for a chosen old revision without discarding brush samples from normal recovery',async()=>{
  const width=240,height=140,doc=new CoreDocument({width,height}),id=doc.defaultRasterLayerId;
  const {entry,disk,journal,frame}=fixture(doc);
  const descriptor=()=>previewLayer(doc.root.getLayer(id),doc.root.groupsForLayer(id));
  await journal();
  const brush=referenceBrushes.find(p=>p.id==='foundation-g-pen')??referenceBrushes[0]!;
  const builder=new CanonicalBuilder(brush,[3,6]);
  builder.accept({x:16,y:70,t:1,pressure:1,pointerType:'pen',tilt:0,azimuth:0,twist:0});builder.finish();
  const stroke=builder.record(),edit=doc.begin('stroke');
  edit.recordRasterOperation(id,describeStroke(stroke,false),await strokeTilesForCanvas(stroke,width,height));
  await frame('commits/00000000000000000001.frame',doc.captureRecoveryPacket(edit.commit().persistence));
  expect(descriptor().simpleStack).toBe(true);
  const second=doc.begin('blend');
  second.setLayerBlend(id,{mode:'multiply',space:'encoded',seed:0});
  await frame('commits/00000000000000000002.frame',doc.captureRecoveryPacket(second.commit().persistence));
  const current={...entry,revisionId:doc.head,protectedThrough:'2'};
  expect(descriptor().simpleStack).toBeUndefined();
  const sources=worker.previewSources(disk,current,false);
  expect(savedStack(await sources.metadata())[0]?.blend?.mode).toBe('multiply');
  const full=captureExport(await sources.replay());
  expect(full.strokes[0]?.record.commands.length).toBe(stroke.commands.length);
  doc.undo();
  expect(descriptor().simpleStack).toBe(true);
  const before=worker.previewSources(disk,{...current,revisionId:doc.head},false);
  expect(savedStack(await before.metadata())[0]?.blend).toBeUndefined();
  doc.redo();
  expect(descriptor().simpleStack).toBeUndefined();
});

it('rebuilds a legacy whole-layer image including partial edge tiles',async()=>{
  const width=149,height=156,doc=new CoreDocument({width,height});
  const {entry,frame,files,disk}=fixture(doc);
  const surfaceId=entry.previewLayers![0]!.surfaceId,generationId=crypto.randomUUID();
  const data=new Uint8Array(width*height*4);
  data.set([21,96,130,255],data.length-4);
  await frame('projection.frame',{version:1,generationId,revisionId:doc.head,width,height,
    layers:[{surfaceId,encoding:'raw-rgba8',rawLength:data.length}]});
  files.set('m05/sessions/'+entry.documentId+'/'+entry.writerEpochId+'/projection-data/'+generationId+'/'+surfaceId+'.bin',data);
  const result=await finish(entry,worker.previewSources(disk,entry,false));
  expect(Array.from(result.pixels.slice(-4))).toEqual([21,96,130,255]);
});
