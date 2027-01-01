import {describe,it,expect} from 'vitest';
import {BrushSurface} from './brushSurface';
import {CanonicalBuilder,referenceBrushes} from '@illustro/brush-rt';

it('keeps one journal payload per verified stroke and still rejects a divergent replay',()=>{
  const builder=new CanonicalBuilder(referenceBrushes[0]!,[12,34]);
  for(let i=0;i<80;i++)builder.accept({x:10+i,y:50+i,t:i*8,pressure:.75,pointerType:'pen'});
  builder.finish();
  const saved=JSON.parse(JSON.stringify(builder.record()));
  const s=Object.create(BrushSurface.prototype) as any;
  s.restoredRecords=new WeakMap();
  const op={parameters:{strokeRecord:saved}};
  const validated=s.validatedReplayRecord(op);
  expect(validated.raw).toBe(saved.raw);
  expect(validated.geometry).toBe(saved.geometry);
  expect(validated.commands).toBe(saved.commands);
  expect(s.strokeRecord(op)).toBe(validated);
  const corrupt=structuredClone(saved);
  corrupt.commands[0][0]+=1;
  expect(()=>s.validatedReplayRecord({parameters:{strokeRecord:corrupt}})).toThrow(/replay mismatch/);
});

it('indexes verified checkpoint strokes lazily and still validates every uncovered stroke',async()=>{
  const builder=new CanonicalBuilder(referenceBrushes[0]!,[12,34]);
  builder.accept({x:10,y:50,t:0,pressure:.75,pointerType:'pen'});
  builder.finish();
  const stroke=(id:string)=>({kind:'brush.stroke',key:{transactionId:id,operationOrdinal:0},targetEntityIds:['ink'],
    parameters:{strokeRecord:JSON.parse(JSON.stringify(builder.record()))}});
  const a=stroke('a'),b=stroke('b');
  const s=Object.create(BrushSurface.prototype) as any;
  Object.defineProperties(s,{busy:{value:false},backend:{value:'WebGL2'}});
  const layer={id:'ink',surface:{descriptor:{surfaceId:'surface'}}};
  const root={width:512,height:384,documentId:'work',rootLayerIds:['ink'],getLayer:()=>layer,hasLayer:()=>true};
  const doc={head:'b',root,hasRevision:()=>true,revision:()=>({root}),
    operationsTo:(revision:string)=>revision==='a'?[a]:[a,b],rasterReplayPlan(revision:string){
      return {operations:this.operationsTo(revision),seededLayers:new Set(),followsGeometry:false};
    }};
  const cache={version:2,verifiedTiles:true,revisionId:'a',width:512,height:384,tileSize:128,layers:[{surfaceId:'surface',tiles:[]}]};
  let packet:any[]=[];
  Object.assign(s,{controller:{document:doc,layers:[layer]},syncLayerStack(){},onStateChanged(){},
    runtimeKeys:()=>['0,0'],restoredRecords:new WeakMap(),renderer:{worker:{}},
    session:{async restore(entries:any[]){packet=entries;}}});
  const open=(epoch?:string)=>s.restoreDocumentProjection(cache,undefined,undefined,undefined,epoch);
  await open('verified');
  expect(packet.map(e=>[e.cached,e.deferred])).toEqual([[true,true],[false,false]]);
  expect(packet[0].record).toBe(a.parameters.strokeRecord);
  expect(packet[1].record).toBe(s.strokeRecord(b));
  cache.revisionId='b';
  await open('verified');
  expect(packet.every(e=>e.cached&&e.deferred)).toBe(true);
  a.parameters.strokeRecord.seed[1]=-1;
  await expect(open('verified')).rejects.toThrow(/invalid seed/);
  a.parameters.strokeRecord.seed[1]=34;
  a.parameters.strokeRecord.commands[0][0]+=1;
  await expect(open()).rejects.toThrow(/replay mismatch/);
  cache.verifiedTiles=false;
  await expect(open('verified')).rejects.toThrow(/replay mismatch/);
  cache.verifiedTiles=true;
  cache.width=256;
  await expect(open('verified')).rejects.toThrow(/replay mismatch/);
});

it('opens sparse geometry over logical paper without expanding every layer or detaching history',async()=>{
  const s=Object.create(BrushSurface.prototype) as any;
  Object.defineProperties(s,{busy:{value:false},backend:{value:'WebGL2'}});
  const layers=[{baseColor:'white',surface:{descriptor:{surfaceId:'paper'},tiles:{size:0}}},
    {id:'ink',surface:{descriptor:{surfaceId:'paint'},tiles:{size:1}}}];
  const original=new Uint8Array(128*128*4).fill(7);
  let transfers=0;
  const doc={head:'b',root:{width:4000,height:4000,documentId:'large'},rasterReplayPlan(){
    return {operations:[],seededLayers:new Set(),followsGeometry:true};
  },readBaseRasterTiles(id:string){
    expect(id).toBe('ink');return [{key:'0,0',pixels:original.slice()}];
  }};
  Object.assign(s,{controller:{document:doc,layers},syncLayerStack(){},onStateChanged(){},
    renderer:{worker:{}},session:{async restore(_entries:unknown,cache:any,_needsSeed:boolean,_patch:unknown,_key:string,consume:boolean){
      expect(cache.version).toBe(2);expect(cache.layers).toHaveLength(1);
      expect(consume).toBe(true);
      const sent=structuredClone(cache,{transfer:[cache.layers[0].tiles[0].pixels.buffer]});
      expect(sent.layers[0].tiles[0].pixels[0]).toBe(7);transfers++;
    }}});
  await s.restoreDocumentProjection(undefined,undefined,undefined,undefined,'epoch');
  expect(transfers).toBe(1);expect(original.byteLength).toBe(128*128*4);
});

describe('history preparation without canonical barriers',()=>{
  for(const pending of [true,false])it(`waits only for submitted GPU ownership (pending=${pending})`,async()=>{
    const events:string[]=[],surface=Object.create(BrushSurface.prototype) as BrushSurface;
    Object.assign(surface,{handoff:{pending:pending?1:0,barrier(){throw Error('Undo must not wait for the worker');}},gpuFinishes:new Map(),renderer:{async prepareHistory(){events.push('gpu');}},settleLogicalStrokes(){throw Error('Undo must not wait for logical registration');}});
    await surface.prepareHistory();expect(events).toEqual(['gpu']);
  });
});

it('retires all four replay tiles of a materialized block and preserves neighbouring strokes',async()=>{
  const surface=Object.create(BrushSurface.prototype) as BrushSurface;
  const packets:{surfaceKey:string;keys:string[]}[][]=[];
  const head='revision-one',target='ink';
  const layer={surfaceKey:target,record:{},operation:{},keys:['0,0','1,1','2,1']};
  Object.assign(surface,{
    ruler:{dragging:false}, // This fixture bypasses the BrushSurface constructor.
    paintIndex:{head,entries:[layer,{...layer,surfaceKey:'other'}]},
    controller:{document:{head:'revision-two',root:{},rasterReplayPlan(){throw Error('unexpected full scan');}}},
    syncLayerStack(){},renderer:{},session:{async restore(records:typeof packets[number]){packets.push(records);}}
  });
  await surface.restoreDocumentProjection(undefined,undefined,undefined,{
    base:head as import('@illustro/core').RevisionId,surfaceId:target,keepLive:false,
    tiles:[{key:'1,0',pixels:new Uint8Array(128*128*4)}]});
  expect(packets[0]?.map(entry=>entry.keys)).toEqual([['2,1'],['0,0','1,1','2,1']]);
});

it('reuses a fill replay index only for the same immutable target revision',async()=>{
  const s=Object.create(BrushSurface.prototype) as any;
  Object.defineProperties(s,{busy:{value:false},backend:{value:"WebGL2"}});
  let scans=0;
  const doc={head:'b',root:{},currentRevision:{},rasterReplayPlan(){
    scans++;return {operations:[],seededLayers:new Set(),followsGeometry:false};
  }};
  Object.assign(s,{controller:{document:doc,layers:[]},replayViews:new WeakMap(),replayViewCount:0,
    syncLayerStack(){},onStateChanged(){},renderer:{},session:{async restore(){}},
    changeBetween:()=>({from:'a',to:'b',surfaceId:'ink',delta:{next:[],previous:[]}})});
  const visit=()=>s.restoreDocumentProjection(undefined,'a',[{}]);
  await visit();await visit();expect(scans).toBe(1);
  doc.currentRevision={};await visit();expect(scans).toBe(2);
});

it('loans only an unused packed replay page and debits the cache before handing it off',()=>{
 const s=Object.create(BrushSurface.prototype) as any;
 const n=128*128*4*130;
 const a=new ArrayBuffer(n),b=new ArrayBuffer(n);
 const entry=(page:ArrayBuffer,reusable:boolean)=>({tiles:[{pixels:new Uint8Array(page,0,128*128*4)}],bytes:n,reusable});
 Object.assign(s,{renderer:{worker:{}},seeds:new Map([['staging',entry(a,false)],['spare',entry(b,true)]]),seedBytes:2*n});
 expect(s.takeSeedPage(n+1)).toBeUndefined();
 expect(s.takeSeedPage(n)).toBe(b);
 expect(s.seeds.has('spare')).toBe(false);
 expect(s.seedBytes).toBe(n);
 expect(s.takeSeedPage(n)).toBeUndefined();
 expect(s.seeds.has('staging')).toBe(true);
});
