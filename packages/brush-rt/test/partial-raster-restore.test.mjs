import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

test('drawing-worker restore applies Core tile clips and marks materialized history',async()=>{
 const file=readFileSync(new URL('../src/drawing.worker.mjs',import.meta.url),'utf8');
 const start=file.indexOf('let edge=null'),end=file.indexOf('\nasync function pixel(',start);
 assert.ok(start>0&&end>start);
 const appends=[],indexed=[],states=[];
 const backend={tiles:new Map,previews:new Map,setPresentationHeld:v=>states.push(v),async presentCurrent(){}};
 const renderer={backend,document:{append:(...args)=>appends.push(args),end(){}},proxy:{setEnabled(){},invalidate(){}},async reset(){},async drain(){}};
 const session={seedSequence:0,indexRecord:(...args)=>indexed.push(args),presetForRecord:r=>r.preset};
 const context={diagnostics:false,freshHost:false,compactWorkerReplay(){},renderer,session,records:new Map,pendingTiles:new Set,remember:(_token,record)=>record,
  seed:async()=>{},stats:()=>({}),requestPublish(){},performance};
 runInNewContext(file.slice(start,end)+'\nglobalThis.restoreProjection=restore;',context);
 const record={seed:[1,2],preset:{},commands:[]};
 await context.restoreProjection({entries:[{token:'source',record,surfaceKey:'L',keys:['2,0'],cached:false}],cache:null,geometry:true});
 assert.deepEqual([...appends[0][3]],['2,0']);
 assert.deepEqual(indexed[0][1],['2,0']);
 assert.equal(session.hasRasterBase,true);assert.deepEqual(states,[true,false]);
 appends.length=0;
 await context.restoreProjection({entries:[{token:'cached',record,surfaceKey:'L',keys:['2,0'],cached:true}],cache:null,geometry:false});
 assert.equal(appends.length,0);assert.equal(session.hasRasterBase,false);
});

test('brush display swap needs the exact acknowledged inverse and an unchanged visibility epoch',()=>{
 const file=readFileSync(new URL('../src/drawing.worker.mjs',import.meta.url),'utf8');
 const start=file.indexOf('function historyComposite('),end=file.indexOf('async function restore(',start);
 const backend={surfaceStack:[],surfaceStyles:new Map,dirtyConfirmed:new Set,overlayDirty:new Map,previews:new Map};
 const sent=[],keys=new Set(['0,0']);
 const context={renderer:{backend,previewStates:new Map,document:{jobs:[]}},coherentForPatch:()=>true,
  unified:true,directGroups:false,pendingTiles:new Set,publishing:false,lastSent:1,acknowledged:1,
  visibilityEpoch:2,stamp:null,formalGate:null,waiting:new Set,readyTickets:new Set,inkCandidate:null,
  sink:{layers:new Map,retired:new Set,changed:new Set},latestView:null,serial:1,metrics:{publications:0},
  setTimeout(){},checkReceipt(){},stats(){},postToHost:m=>sent.push(m)};
 runInNewContext(file.slice(start,end),context);
 for(const mode of ['wrong stroke','new epoch','correct']){
  context.pendingTiles.clear();
  context.inkEdge={keys,token:'8',undo:false,stack:backend.surfaceStack,styles:backend.surfaceStyles,displaySequence:1};
  const submit=context.historyComposite([{id:mode==='wrong stroke'?9:8,direction:'undo'}],keys);
  context.pendingTiles.add('0,0');
  if(mode==='new epoch')context.visibilityEpoch++;
  submit();
  assert.equal(sent.length,mode==='correct'?1:0);
 }
 assert.equal(sent[0].pages[0].swap,true);assert.equal(context.pendingTiles.size,0);
});

test('patch reuse only borrows the same indexed slot and resends from the intact journal on a miss',async()=>{
 const {DrawingSessionPort}=await import('../dist/rt/drawing-host.mjs');
 const payloads=[];
 const session=new DrawingSessionPort({call:async(method,args)=>{
   assert.equal(method,'restore');
   payloads.push(structuredClone(args.entries));
   if(args.entries[0]?.reuse)return {resend:true};
   return {session:{id:1},info:{}};
 },update(){}});
 const record={seed:[1,2],preset:{},commands:[[1,2]],raw:[{}],geometry:[{}],engine:'test'};
 const entry={record,surfaceKey:'paint',keys:['0,0'],cached:true};
 await session.restore([entry],null,true);
 await session.restore([{...entry,keys:['1,0']}],null,true,{surfaceId:'paint',tiles:[]});
 assert.equal(payloads[1][0].reuse,true);
 assert.equal(payloads[1][0].record,undefined);
 assert.deepEqual(payloads[2][0].record,{seed:[1,2],preset:{},commands:[[1,2]],engine:'test'});
 assert.equal(session.recordsByToken.get('restored:0'),record);
 assert.equal(record.raw.length,1);
});
