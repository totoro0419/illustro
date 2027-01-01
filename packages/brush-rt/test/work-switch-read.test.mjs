import test from 'node:test';
import assert from 'node:assert/strict';
import {readHistoryImages,readLayerImages,readLayerGroup,HISTORY_BYTES} from '../dist/rt/history-io.mjs';

test('an abandoned preview releases its fence and staging buffer, normal history still reads pixels',async()=>{
 let fences=0,buffers=0,copies=0;
 const gl={
  createBuffer(){buffers++;return {};},fenceSync(){fences++;return {};},
  bindFramebuffer(){},bindBuffer(){},bufferData(){},readPixels(){},flush(){},
  deleteSync(){fences--;},deleteBuffer(){buffers--;},
  ALREADY_SIGNALED:1,clientWaitSync(){return this.ALREADY_SIGNALED;},
  getBufferSubData(_target,_offset,bytes){copies++;bytes[0]=45;}
 };
 let started=false;
 await assert.rejects(readHistoryImages({gl},[{f:{}}],()=>{if(started)return true;started=true;return false;}),/stale/);
 assert.deepEqual([copies,fences,buffers],[0,0,0]);
 const [image]=await readHistoryImages({gl},[{f:{}}]);
 assert.equal(image[0],45);
 assert.deepEqual([copies,fences,buffers],[1,0,0]);
});
test('GPU readers share only immutable versions and transfer independent arrays',async()=>{
 let reads=0,downloads=0;
 const first={},second={},history={attached:new WeakMap([[first,{id:1}],[second,{id:2}]]),metrics:{}};
 const b={imageHistory:history,gl:{
  createBuffer(){return {};},fenceSync(){return {};},
  bindFramebuffer(){},bindBuffer(){},bufferData(){},readPixels(){reads++;},flush(){},
  deleteSync(){},deleteBuffer(){},ALREADY_SIGNALED:1,clientWaitSync(){return 1;},
  getBufferSubData(_target,_offset,bytes){
   ++downloads;
   for(let i=0;i<bytes.length;i+=HISTORY_BYTES)bytes.fill(downloads*10+i/HISTORY_BYTES,i,i+HISTORY_BYTES);
  }
 }};
 const a=await readLayerImages(b,[first,second]);
 assert.equal(reads,2);assert.equal(downloads,1);
 assert.equal(a[0].at(-1),10);assert.equal(a[1][0],11);
 structuredClone(a,{transfer:a.map(t=>t.buffer)});
 const reused=await readLayerImages(b,[second,first,second]);
 assert.deepEqual(reused.map(t=>t[100]),[11,10,11]);
 assert.notEqual(reused[0].buffer,reused[2].buffer);
 assert.equal(reads,2);
 history.attached.set(first,{id:3});
 const next=await readLayerImages(b,[first,second]);
 assert.deepEqual(next.map(t=>t[100]),[20,11]);
 history.attached.delete(first);
 for(let i=3;i<5;i++)assert.equal((await readLayerImages(b,[first]))[0].at(-1),i*10);
 await assert.rejects(readLayerImages(b,[second],()=>true),/stale/);
});

function readbackFixture(count=8){
 const images=Array.from({length:count},(_,i)=>({f:{value:i+1}}));
 const attached=new WeakMap(images.map((image,id)=>[image,{id}]));
 const calls={reads:0,fences:0,downloads:0,released:0};
 let pbo,frame;
 const gl={
  createBuffer(){return {};},bindBuffer(_,buffer){pbo=buffer;},bufferData(_,size){pbo.bytes=new Uint8Array(size);},
  bindFramebuffer(_,f){frame=f;},readPixels(_x,_y,_w,_h,_format,_type,offset){
   calls.reads++;pbo.bytes.fill(frame.value,offset,offset+HISTORY_BYTES);
  },
  fenceSync(){calls.fences++;return {};},flush(){},deleteSync(){},deleteBuffer(){calls.released++;},
  ALREADY_SIGNALED:1,WAIT_FAILED:2,clientWaitSync(){return this.fail?this.WAIT_FAILED:this.ALREADY_SIGNALED;},
  getBufferSubData(_target,_offset,bytes){calls.downloads++;bytes.set(pbo.bytes);}
 };
 return {images,attached,calls,b:{gl,imageHistory:{attached,metrics:{}}}};
}
test('a 1 MiB layer request captures both groups atomically and drains both on a failure',async()=>{
 const {images,b,calls}=readbackFixture(16);
 const first=readLayerGroup(b,images);
 assert.equal(calls.reads,16);
 images[15].f.value=200;
 const result=await first;
 assert.deepEqual(result.map(p=>p[0]),Array.from({length:16},(_,i)=>i+1));
 assert.equal(calls.released,2);
 const next=readbackFixture(16);
 let n=0;
 next.b.gl.clientWaitSync=()=>++n===1?next.b.gl.WAIT_FAILED:n===2?0:next.b.gl.ALREADY_SIGNALED;
 await assert.rejects(readLayerGroup(next.b,next.images),/fence failed/);
 assert.equal(next.calls.released,2);
 await assert.rejects(readLayerGroup(b,[...images,images[0]]),/1 MiB/);
});

test('an in-flight optional checkpoint can be shared by a thumbnail and a required fill',async()=>{
 const {images,b,calls}=readbackFixture();
 let obsolete=false;
 const checkpoint=readLayerImages(b,images,()=>obsolete);
 const thumbnail=readLayerImages(b,[...images].reverse(),()=>false);
 const fill=readLayerImages(b,images);
 obsolete=true;
 const [,preview,pixels]=await Promise.all([assert.rejects(checkpoint,/stale/),thumbnail,fill]);
 assert.deepEqual(calls,{reads:8,fences:1,downloads:1,released:1});
 assert.deepEqual(preview.map(p=>p[0]),[8,7,6,5,4,3,2,1]);
 structuredClone(preview,{transfer:preview.map(p=>p.buffer)});
 assert.deepEqual(pixels.map(p=>p.at(-1)),[1,2,3,4,5,6,7,8]);
 structuredClone(pixels,{transfer:pixels.map(p=>p.buffer)});
 assert.equal((await readLayerImages(b,images))[0][0],1);
 assert.equal(calls.reads,8);
});
test('overlapping batches preserve order and capture mutable and replaced slots immediately',async()=>{
 const {images:[a,c,d,e],b,calls,attached}=readbackFixture();
 const mutable={f:{value:5}};
 const first=readLayerImages(b,[a,c,mutable]);
 mutable.f.value=6;
 const second=readLayerImages(b,[d,c,a,d,mutable]);
 mutable.f.value=7;
 a.f.value=8;
 attached.set(a,{id:0});
 const third=readLayerImages(b,[d,e,c,a,mutable]);
 assert.equal(calls.reads,8);
 const result=await Promise.all([first,second,third]);
 assert.deepEqual(result.map(batch=>batch.map(p=>p[0])),[[1,2,5],[3,2,1,3,6],[3,4,2,8,7]]);
 assert.equal(new Set(result.flat().map(p=>p.buffer)).size,13);
 assert.equal((await readLayerImages(b,[a]))[0][0],8);
 assert.deepEqual(calls,{reads:8,fences:3,downloads:3,released:3});
});
test('cancelled and failed shared fences release all slots and allow retries',async()=>{
 const {images,b,calls}=readbackFixture();
 let obsolete=false;
 const pending=[readLayerImages(b,images,()=>obsolete),readLayerImages(b,images,()=>obsolete)];
 obsolete=true;
 await Promise.all(pending.map(read=>assert.rejects(read,/stale/)));
 assert.deepEqual(calls,{reads:8,fences:1,downloads:0,released:1});
 b.gl.fail=true;
 const failed=[readLayerImages(b,images),readLayerImages(b,images)];
 await Promise.all(failed.map(read=>assert.rejects(read,/fence failed/)));
 b.gl.fail=false;
 obsolete=false;
 const temporary=readLayerImages(b,images,()=>obsolete);
 const required=readLayerImages(b,images);
 obsolete=true;
 const [,pixels]=await Promise.all([assert.rejects(temporary,/stale/),required]);
 assert.equal(pixels[0][0],1);
 assert.deepEqual(calls,{reads:24,fences:3,downloads:1,released:3});
});
test('one failed fence cannot leave a second buffer outstanding at work switch',async()=>{
 const {images:[a,c],b,calls}=readbackFixture();
 let polls=0;
 b.gl.clientWaitSync=()=>++polls===1?b.gl.WAIT_FAILED:polls===2?0:b.gl.ALREADY_SIGNALED;
 const reads=[readLayerImages(b,[a]),readLayerImages(b,[a,c])];
 await Promise.all(reads.map(read=>assert.rejects(read,/fence failed/)));
 assert.deepEqual(calls,{reads:2,fences:2,downloads:1,released:2});
 assert.deepEqual((await readLayerImages(b,[c,a])).map(p=>p[0]),[2,1]);
 assert.equal(calls.reads,3);
});

test('superseded optional work cannot start or copy a mapped WebGPU buffer',async()=>{
 const usage=globalThis.GPUBufferUsage,mode=globalThis.GPUMapMode;
 let maps=0,disposed=0,copied=0;
 const device={
  createBuffer(){return {async mapAsync(){maps++;},getMappedRange(){copied++;return new ArrayBuffer(65536);},destroy(){disposed++;}};},
  createCommandEncoder(){return {copyTextureToBuffer(){},finish(){}};},queue:{submit(){}}
 };
 try{
  globalThis.GPUBufferUsage={MAP_READ:1,COPY_DST:2};globalThis.GPUMapMode={READ:1};
  await assert.rejects(readHistoryImages({device},[{}],()=>true),/stale/);
  assert.deepEqual([maps,disposed,copied],[0,0,0]);
  await assert.rejects(readHistoryImages({device},[{}],()=>maps!==0),/stale/);
  assert.deepEqual([maps,disposed,copied],[1,1,0]);
  await readHistoryImages({device},[{}]);
  assert.deepEqual([maps,disposed,copied],[2,2,1]);
 }finally{
  if(usage)globalThis.GPUBufferUsage=usage;else delete globalThis.GPUBufferUsage;
  if(mode)globalThis.GPUMapMode=mode;else delete globalThis.GPUMapMode;
 }
});
