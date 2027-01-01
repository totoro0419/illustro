import test from 'node:test';
import assert from 'node:assert/strict';
import {readGpuLayer} from '../dist/rt/renderer.mjs';
import {TILE} from '../dist/rt/model.mjs';

test('batched layer readback preserves sparse and clipped tiles with one bounded buffer',async()=>{
 globalThis.GPUBufferUsage={COPY_DST:1,MAP_READ:2};
 globalThis.GPUMapMode={READ:1};
 const bytes=TILE*TILE*4,width=6*TILE-5,height=6*TILE-19;
 const tiles=Array.from({length:36},(_,i)=>({x:(i%6)*TILE,y:Math.floor(i/6)*TILE,
   layer:[0,i+1],l:1})).filter(t=>t.layer[1]!==2);
 let submitted=0,created=0,freed=0;
 const device={
  createBuffer({size}){
   assert.equal(size,bytes*32);created++;
   const data=new Uint8Array(size);
   return {data,async mapAsync(){},getMappedRange(){return data.buffer;},unmap(){data.fill(0);},destroy(){freed++;}};
  },
  createCommandEncoder(){return {copyTextureToBuffer({texture},{buffer,offset,bytesPerRow}){
   assert.equal(bytesPerRow,TILE*4);
   buffer.data.fill(texture,offset,offset+bytes);
  },finish(){}};},
  queue:{submit(){submitted++;}},
 };
 const result=await readGpuLayer(device,tiles,width,height);
 assert.equal(submitted,2);assert.equal(created,1);assert.equal(freed,1);
 assert.equal(result.length,width*height*4);
 for(let i=0;i<36;i++){
  const x=(i%6)*TILE,y=Math.floor(i/6)*TILE,expected=i===1?0:i+1;
  assert.equal(result[(y*width+x)*4],expected);
  assert.equal(result[((Math.min(height,y+TILE)-1)*width+Math.min(width,x+TILE))*4-1],expected);
 }
 await assert.rejects(readGpuLayer({...device,queue:{submit(){throw Error('queue lost');}}},tiles,width,height));
 assert.equal(created,2);assert.equal(freed,2);
});
