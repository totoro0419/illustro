import {describe,it,expect} from 'vitest';
import {BrushSurface} from './brushSurface';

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
