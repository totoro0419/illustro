import test from 'node:test';
import assert from 'node:assert/strict';
import {DrawingSessionPort} from '../dist/rt/drawing-host.mjs';

test('C06-001: drawing port forwards selected-stroke preview suppression to the drawing worker',()=>{
  const sent=[],host={backend:{viewTransform:null},send:(method,args)=>sent.push({method,args})};
  const session=new DrawingSessionPort(host);
  session.begin({id:'brush'},0,{},'selected-layer',false);
  assert.equal(sent.length,1);
  assert.equal(sent[0].method,'begin');
  assert.equal(sent[0].args.showPreview,false);
});
test('ordinary strokes retain preview by default',()=>{
  const sent=[],host={backend:{viewTransform:null},send:(method,args)=>sent.push({method,args})};
  const session=new DrawingSessionPort(host);
  session.begin({id:'brush'},0,{},'ordinary-layer');
  assert.equal(sent[0].args.showPreview,true);
});

test('C06-001: a selection is uploaded once per immutable alpha reference',()=>{
 const sent=[],host={backend:{viewTransform:null},send:(method,args)=>sent.push({method,args})};
 const session=new DrawingSessionPort(host);
 const selection={width:4,height:4,alpha:new Uint8Array(16).fill(128)};
 session.begin({id:'brush'},0,{},'layer',true,selection);
 session.active=null;
 session.begin({id:'brush'},0,{},'layer',true,selection);
 assert.equal(sent[0].args.selection.alpha,selection.alpha);
 assert.equal(sent[1].args.selection.alpha,undefined);
 assert.equal(sent[0].args.selection.id,sent[1].args.selection.id);
 assert.equal(sent[1].args.showPreview,true);
});

test('a snapshot cannot overwrite the next stroke or double subtract pending samples',async()=>{
 const {DrawingHost}=await import('../dist/rt/drawing-host.mjs');
 const pending=[];
 const host=Object.assign(Object.create(DrawingHost.prototype),{
  backend:{viewTransform:null},document:{jobs:{}},localFaults:[],proxy:{pending:{},finalizations:{},footprints:{}},
  send(){},call(){return new Promise(ok=>pending.push(ok));}
 });
 const s=host.session=new DrawingSessionPort(host);
 function stroke(n){s.begin({});for(let i=0;i<n;i++)s.accept({x:i});return s.end();}
 const first=stroke(3),second=stroke(5);
 host.update({document:{jobs:0},proxy:{},session:{id:9,pendingRawCount:5,rawAccepted:3,browserPredictions:0}});
 assert.equal(s.pendingRawCount,8);
 pending.shift()({});await first;
 assert.equal(s.pendingRawCount,5);
 assert.equal(s.rawAccepted,8);
 pending.shift()({});await second;
 assert.equal(s.pendingRawCount,0);
});

test('rejected pictures remove only their own coverage and do not confirm a newer picture',async()=>{
 const {DrawingHost}=await import('../dist/rt/drawing-host.mjs');
 const sent=[];
 const host=Object.assign(Object.create(DrawingHost.prototype),{
  pendingCoverage:new Map([[1,{}],[2,{}]]),pendingRetirements:new Map([[21,1],[22,2]]),
  send(method,receipt){sent.push([method,receipt]);}
 });
 host.acknowledgePicture({sequence:2,accepted:true});
 host.acknowledgePicture({sequence:1,accepted:false});
 assert.equal(sent.length,2);
 assert.deepEqual([...host.pendingCoverage.keys()],[2]);
 assert.deepEqual([...host.pendingRetirements.keys()],[22]);
 assert.deepEqual(host.lastPictureAck,{sequence:2,accepted:true});
});

test('unified moves send completed point groups early, keeping real samples and release order',async()=>{
 const sent=[],host={unified:true,backend:{viewTransform:null},frame(){},
  send(method,args){if(method==='samples')sent.push(args);},
  async call(method){sent.push(method);return null;}};
 const s=new DrawingSessionPort(host);
 s.begin({});s.accept({x:0});s.predictions([]);
 assert.equal(sent.length,1);
 const group=(a,b)=>{for(let x=a;x<=b;x++)s.accept({x});s.predictions([{x:b+.5}]);};
 group(1,3);assert.equal(sent.length,2);
 group(4,5);group(6,7);assert.equal(sent.length,2);
 s.frame();assert.equal(sent.length,3);
 group(8,9);assert.equal(sent.length,3);
 s.frame();s.frame();group(10,11);assert.equal(sent.length,5);
 group(12,13);s.predictions([]);await s.end();
 assert.equal(sent.pop(),'end');
 assert.deepEqual(sent.map(p=>p.predictions[0]?.x),[undefined,3.5,7.5,9.5,11.5,undefined]);
 assert.deepEqual(sent.flatMap(p=>p.samples.map(a=>a.x)),Array.from({length:14},(_,i)=>i));
 assert.equal(s.rawAccepted,14);
});
