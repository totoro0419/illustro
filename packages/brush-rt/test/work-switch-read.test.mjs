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
 await assert.rejects(readHistoryImages({gl},[{f:{}}],()=>true),/stale/);
 assert.deepEqual([copies,fences,buffers],[0,0,0]);
 const [image]=await readHistoryImages({gl},[{f:{}}]);
 assert.equal(image[0],45);
 assert.deepEqual([copies,fences,buffers],[1,0,0]);
});
