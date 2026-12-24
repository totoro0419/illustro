import test from 'node:test';
import assert from 'node:assert/strict';
import {WorkerStrokeSink} from '../dist/rt/worker-stroke-sink.mjs';

test('a growing diagonal sends only new cells and survives transfer, resend and retirement',async()=>{
 const sink=new WorkerStrokeSink(()=>{}),s=sink.forStroke(1);
 const plan={scale:1,screenWidth:4096,screenHeight:4096};
 const draw=(key,value)=>s.draw(plan,[],[],[{key,image:{data:new Uint8ClampedArray(4096).fill(value)}}]);
 s.reproject([1]);
 for(let i=0;i<128;i++){
  s.configure(plan);
  draw(i+','+i,0);draw(i+','+i,i);
  const {layers:[packet]}=await sink.snapshot();
  assert.equal(packet.reset,i===0);
  assert.equal(packet.bytes.byteLength,4096);
  assert.equal(packet.bytes[0],i);
  structuredClone(packet,{transfer:[packet.bytes.buffer]});
 }
 assert.equal(sink.pixels,128*1024);
 sink.resend();
 const {layers:[full]}=await sink.snapshot();
 assert.ok(full.reset);
 for(let i=0;i<128;i++)assert.equal(full.bytes[i*4096],i);
 draw('0,0',255);
 sink.retireStroke(1);
 assert.deepEqual(await sink.snapshot(),{layers:[],retired:[1]});
 assert.equal(sink.pixels,0);
});
