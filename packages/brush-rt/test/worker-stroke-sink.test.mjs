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

test('a stalled picture owns retirements while newer live updates coalesce independently',()=>{
 const sink=new WorkerStrokeSink(()=>{});
 function mark(id,value){
  const layer=sink.forStroke(id);
  if(!layer.plan)layer.configure({scale:1,screenWidth:512,screenHeight:512});
  layer.reproject([1]);
  layer.draw(layer.plan,[],[],[{key:'1,2',image:{data:new Uint8ClampedArray(4096).fill(value)}}]);
 }
 mark(1,7);
 const first=sink.takeInk();
 sink.retireStroke(1);
 const held=sink.takeRetired();
 mark(10,1);
 const flight=sink.takeInk();
 structuredClone(flight,{transfer:[flight[0].bytes.buffer]});
 for(let i=2;i<100;i++)mark(10,i);
 mark(19,8);
 assert.equal(sink.pixels,2048);
 assert.deepEqual(sink.takeInk().map(l=>[l.id,l.bytes[0]]),[[10,99],[19,8]]);
 assert.equal(first[0].bytes[0],7);
 assert.deepEqual(held,[1]);
 sink.retireStroke(10);
 sink.resend();
 assert.deepEqual(sink.takeInk().map(l=>l.id),[19]);
 assert.deepEqual(sink.takeRetired(),[10]);
});
