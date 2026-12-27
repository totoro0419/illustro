import {readHistoryImages} from '../dist/rt/history-io.mjs';
// Immutable swatches share storage, never identity or a writable target.
import {strict as assert} from 'node:assert';
import {test} from 'node:test';
import {solidSlot,retainSolidResource,spareLayer} from '../dist/rt/tile-history.mjs';

function device(){
 let count=0,clears=0;
 const live=new Set();
 const gl={bindFramebuffer(){},disable(){},clearColor(){},clear(){clears++;}};
 const attached=new WeakMap();
 const b={gl,width:3000,height:3000,bulkTiles:true,imageHistory:{attached,detachSlot(tile,i){
   if(attached.delete(tile.layer[i]))tile.layer[i]=null;
 }},surface(){
   const id=++count;live.add(id);
   return {f:id,t:id};
 },release(image){
   if(!retainSolidResource(b,image))assert.ok(live.delete(image.t));
 }};
 return {b,live,clears:()=>clears};
}
test('paint, history and work switches have separate lifetimes for a shared GL swatch',()=>{
 const {b,live,clears}=device();
 const color=Uint8Array.of(31,72,201,255);
 const owners=Array.from({length:576},()=>solidSlot(b,{x:0,y:0},color));
 assert.equal(clears(),1);assert.equal(live.size,1);
 assert.equal(new Set(owners).size,576);
 assert.equal(new Set(owners.map(o=>o.f)).size,1);
 const first={layer:[{},owners.pop()],l:0};
 const write=spareLayer(b,first);
 assert.notEqual(write.f,owners[0].f);
 b.release(write);
 const last={layer:[null,owners.pop()],l:0};
 const snapshot=last.layer[1];
 b.imageHistory.attached.set(snapshot,{});
 const second=spareLayer(b,last);
 assert.notEqual(snapshot.f,second.f);
 for(const owner of owners)b.release(owner);
 assert.equal(live.size,2);
 b.release(snapshot);b.release(second);
 assert.equal(live.size,0);assert.equal(b.solidSlots.size,0);
});
test('share partial edge tiles only after proving both the colour and every padding byte',()=>{
 const {b}=device(),pixels=new Uint8Array(128*128*4);
 const tile={x:2944,y:2944};
 for(let y=0;y<56;y++)pixels.fill(208,y*512,y*512+56*4);
 const one=solidSlot(b,tile,pixels),two=solidSlot(b,tile,pixels);
 assert.equal(one.f,two.f);
 pixels[56*4]=1;
 assert.equal(solidSlot(b,tile,pixels),null);
 pixels[56*4]=0;pixels[55*512+55*4+3]=207;
 assert.equal(solidSlot(b,tile,pixels),null);
 const other=solidSlot(b,tile,pixels.subarray(0,4));
 assert.notEqual(one.f,other.f);
 b.release(one);b.release(two);b.release(other);
 assert.equal(b.solidSlots.size,0);
});

test('history and readback receive private bytes and need no GPU fence for padded swatches',async()=>{
 const {b}=device();
 const tile={x:2944,y:2944},pixels=new Uint8Array(128*128*4);
 for(let j=0;j<56;j++)for(let i=0;i<56;i++)pixels.set([5,27,14,0],j*512+4*i);
 const one=solidSlot(b,tile,pixels),two=solidSlot(b,tile,pixels);
 const [a,c]=await readHistoryImages(b,[one,two]);
 assert.deepEqual(a,pixels);a.fill(0);assert.deepEqual(c,pixels);
 await assert.rejects(()=>readHistoryImages(b,[two],()=>true),/stale/);
 b.release(one);b.release(two);
});

test('readback caches immutable versions, not handles; neither transferred nor stale bytes can leak',async()=>{
 let value=27,calls=0;
 const attached=new WeakMap(),slot={f:2},b={imageHistory:{attached},gl:{
  ALREADY_SIGNALED:1,createBuffer:()=>({}),bindBuffer(){},bufferData(){},bindFramebuffer(){},
  readPixels(){calls++;},fenceSync:()=>({}),flush(){},clientWaitSync:()=>1,
  getBufferSubData(_,offset,bytes){
   for(let i=0;i<bytes.length;i+=65536){bytes[i+4]=value;bytes[i+513]=253;}
  },deleteSync(){},deleteBuffer(){}
 }};
 attached.set(slot,{});
 const [first]=await readHistoryImages(b,[slot]);
 assert.equal(first[4],27);first.fill(0);
 const [again]=await readHistoryImages(b,[slot]);
 assert.equal(again[4],27);assert.equal(again[513],253);assert.equal(calls,1);
 assert.ok(b.imageHistory.readback.bytes<512);
 value=19;attached.set(slot,{});
 const [later]=await readHistoryImages(b,[slot]);
 assert.equal(later[4],19);assert.equal(calls,2);
 attached.delete(slot);value=8;
 assert.equal((await readHistoryImages(b,[slot]))[0][4],8);assert.equal(calls,3);
});
