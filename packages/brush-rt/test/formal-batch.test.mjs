import test from 'node:test';import assert from 'node:assert/strict';
import {packFormalBatch,pack,parameters} from '../dist/rt/renderer.mjs';
import {referenceBrushes,CanonicalBuilder,continuous} from '../dist/rt/index.mjs';
function jobs(){return referenceBrushes.flatMap((preset,index)=>{const b=new CanonicalBuilder(preset);for(let n=0;n<8;n++)b.accept({x:300+n*3,y:400+n,t:100+n*8,pressure:.2+n*.1,pointerType:'pen'});b.finish();const r=b.record();return [{id:index,key:'2,3',preset:r.preset,commands:r.commands.slice(0,16),commit:false},{id:index,key:'2,3',preset:r.preset,commands:[],commit:true}];});}
test('mixed Foundation jobs retain byte-identical shader inputs in aligned disjoint ranges',()=>{const input=jobs(),before=JSON.stringify(input),b=packFormalBatch(input),used=[];for(let i=0;i<input.length;i++){const j=input[i],offset=b.offsets[i],size=b.sizes[i];assert.equal(offset%256,0);assert.ok(offset+size<=b.commands.byteLength);const count=j.commands.length*24;assert.deepEqual(b.commands.subarray(offset/4,offset/4+count),pack(j.commands));if(count){for(const [start,end]of used)assert.ok(offset>=end||offset+size<=start);used.push([offset,offset+size]);}else{assert.equal(offset,0);assert.ok(b.commands.subarray(0,24).every(v=>v===0));}const p=continuous(j.preset)&&!j.commit?parameters(j.preset,256,384,j.commands.length,2,128,128,128,128):parameters(j.preset,256,384,j.commands.length,j.commit?1:0);assert.deepEqual(b.params.subarray(i*64,(i+1)*64),p);}assert.equal(JSON.stringify(input),before);});
test('skipped jobs consume no command range and empty batches keep the zero binding valid',()=>{const input=jobs().map(j=>({...j,skip:true})),b=packFormalBatch(input);assert.equal(b.commands.byteLength,256);assert.ok(b.params.every(v=>v===0));assert.ok(b.offsets.every(v=>v===0));const empty=packFormalBatch([]);assert.equal(empty.params.length,0);assert.equal(empty.commands.byteLength,256);});

test('ordered submissions include complete small strokes but never start half of a following one',async()=>{
 const {publicationBatch}=await import('../dist/rt/renderer.mjs');
 const jobs=[1,2,3,4,5].flatMap(id=>[false,true].flatMap(commit=>['0,0','1,0'].map(key=>({id,key,commit}))));
 const ended=new Set([1,2,3,4,5]);
 for(const n of [2,4,7,8,11,16,20]){
  const batch=publicationBatch(jobs.slice(0,n),jobs,ended,4);
  assert.deepEqual(batch,jobs.slice(0,n<4?n:Math.min(16,n-n%4)));
 }
 assert.deepEqual(publicationBatch(jobs,jobs,ended,1),jobs.slice(0,4));
 assert.deepEqual(publicationBatch(jobs,jobs,new Set([1,2]),4),jobs.slice(0,8));
});
test('pending pressure discounts only grouped, outstanding commits; presentation remains tracked',async()=>{
 const {strokePressure}=await import('../dist/rt/drawing-host.mjs');
 const requests=new Map(Array.from({length:80},(_,i)=>[i,{method:'commit',batch:i>>2}]));
 assert.deepEqual(strokePressure(requests),{pictures:0,shared:60});
 requests.delete(0);requests.get(1).painted=true;
 requests.set(81,{method:'read'});
 assert.deepEqual(strokePressure(requests),{pictures:1,shared:58});
 for(const item of requests.values())delete item.batch;
 assert.deepEqual(strokePressure(requests),{pictures:1,shared:0});
});

test('only the final full tile boundary of one independently covered stroke composes inline',async()=>{
 const {canComposeFinalInk}=await import('../dist/rt/renderer.mjs');
 const held=new Set([7]),queue=[false,true].flatMap(commit=>['0,0','1,0'].map(key=>({id:7,key,commit})));
 const b={gl:{},unified:true,windowedComposite:true,overlayHoldIds:held,independentPreviewIds:held,
   overlayDirty:new Map,dirtyConfirmed:new Set,previews:new Map};
 const ok=(jobs=queue,changes={},ended=held,states=[])=>canComposeFinalInk({...b,...changes},jobs,queue,ended,states);
 assert.equal(ok(),true);
 assert.equal(ok(queue.slice(-1)),true);
 const carry={overlayDirty:new Map([[7,new Set(['0,0'])]])};
 assert.equal(ok(queue.slice(-1),carry),true);
 assert.equal(ok(queue.slice(0,3),carry),false);
 assert.equal(ok(queue.slice(-1),{overlayDirty:new Map([[7,new Set(Array.from({length:16},(_,i)=>i+',0'))]])}),false);
 for(let i=0;i<queue.length;i++)assert.equal(ok(queue.slice(0,i)),false);
 assert.equal(ok([{id:5,key:'0,0',commit:true},...queue]),false);
 assert.equal(ok(queue,{},new Set([7,8])),false);
 assert.equal(ok(queue,{},held,[{id:8}]),false);
 for(const changes of [{presentationHeld:true},{previewGpuPending:true},{previewPressure:true},{unified:false},
   {overlayHoldIds:new Set([8])},{independentPreviewIds:new Set()},{windowedComposite:false},
   {previews:new Map([[9,{}]])},{paintTiles:new Map([['0,0',{}]])},{dirtyConfirmed:new Set(['1,0'])},
   {overlayDirty:new Map([[8,new Set(['0,0'])]])},{pendingHistory:[1]},{deferredHistoryDirty:new Set()}])
   assert.equal(ok(queue,changes),false);
});

test('ordinary completion does not enqueue a seamless retirement frame',async()=>{
 const {GpuRenderer}=await import('../dist/rt/renderer.mjs');
 const retired=[],r=new GpuRenderer({retirePreview:id=>retired.push(id)},512,384);
 r.needsFrame=false;r.clearSeamlessPreviews(1);
 assert.equal(r.needsFrame,false);
 r.wrapPreviews.set(3,[4,5]);r.clearSeamlessPreviews(3);
 assert.equal(r.needsFrame,true);assert.deepEqual(retired,[4,5]);
});
