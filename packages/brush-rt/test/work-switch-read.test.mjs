import test from 'node:test';
import assert from 'node:assert/strict';
import {readHistoryImages} from '../dist/rt/history-io.mjs';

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
