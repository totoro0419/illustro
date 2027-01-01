import {readHistoryImages,readLayerImages} from '../dist/rt/history-io.mjs';
import {GpuRenderer} from '../dist/rt/renderer.mjs';
import {spareLayer} from '../dist/rt/tile-history.mjs';
import {strict as assert} from 'node:assert';
import {test} from 'node:test';

async function device(){
 const live=new Set();
 const gl=new Proxy({
  getError:()=>0,checkFramebufferStatus:()=> 'FRAMEBUFFER_COMPLETE',getProgramParameter:()=>true,
  createTexture(){const value={};live.add(value);return value;},
  deleteTexture(value){assert.ok(live.delete(value));},
  readPixels(){assert.fail('immutable swatches must not fence');}
 },{get:(obj,key)=>obj[key]??(key.toUpperCase()===key?key:()=>({}))});
 const b=await GpuRenderer.prepareBackend({getContext:()=>gl,addEventListener(){}},
  3000,3000,'webgl2',{tiledPresentation:true});
 const attached=new WeakMap();
 b.imageHistory={attached,detachSlot(tile,i){
  if(attached.delete(tile.layer[i]))tile.layer[i]=null;
 }};
 return {b,count:()=>live.size,base:live.size};
}
test('solid slots have separate paint and history lifetimes without extra backing stores',async()=>{
 const {b,count,base}=await device();
 const owners=Array.from({length:576},()=>b.solidImage([31,72,201,255]));
 assert.equal(count(),base+1);assert.equal(new Set(owners).size,576);
 assert.equal(new Set(owners.map(o=>o.f)).size,1);
 const first={layer:[{},owners.pop()],l:0};
 const write=spareLayer(b,first);
 assert.notEqual(write.f,owners[0].f);b.release(write);
 const last={layer:[null,owners.pop()],l:0};
 const snapshot=last.layer[1];
 b.imageHistory.attached.set(snapshot,{});
 const second=spareLayer(b,last);
 assert.notEqual(snapshot.f,second.f);
 for(const owner of owners)b.release(owner);
 assert.equal(count(),base+2);
 b.release(snapshot);b.release(second);
 assert.equal(count(),base);assert.equal(b.swatches.size,0);
});
test('readback returns private padded swatches including hidden RGB without a GPU fence',async()=>{
 const {b}=await device();
 const pixels=new Uint8Array(128*128*4),color=[5,27,14,0];
 for(let j=0;j<56;j++)for(let i=0;i<56;i++)pixels.set(color,j*512+4*i);
 const one=b.solidImage(color,56,56),two=b.solidImage(color,56,56),whole=b.solidImage(color);
 assert.equal(one.f,two.f);assert.notEqual(whole.f,one.f);
 const [a,c]=await readHistoryImages(b,[one,two]);
 assert.deepEqual(a,pixels);a.fill(0);assert.deepEqual(c,pixels);
 await assert.rejects(()=>readHistoryImages(b,[two],()=>true),/stale/);
 b.release(one);b.release(two);b.release(whole);
});

test('readback caches immutable versions, not handles; neither transferred nor stale bytes can leak',async()=>{
 let value=27,calls=0;
 const attached=new WeakMap(),slot={f:2},b={imageHistory:{attached,metrics:{}},gl:{
  ALREADY_SIGNALED:1,createBuffer:()=>({}),bindBuffer(){},bufferData(){},bindFramebuffer(){},
  readPixels(){calls++;},fenceSync:()=>({}),flush(){},clientWaitSync:()=>1,
  getBufferSubData(_,offset,bytes){
   for(let i=0;i<bytes.length;i+=65536){bytes[i+4]=value;bytes[i+513]=253;}
  },deleteSync(){},deleteBuffer(){}
 }};
 attached.set(slot,{});
 const [first]=await readLayerImages(b,[slot]);
 assert.equal(first[4],27);first.fill(0);
 const [again]=await readLayerImages(b,[slot]);
 assert.equal(again[4],27);assert.equal(again[513],253);assert.equal(calls,1);
 assert.ok(b.imageHistory.metrics.readbackCacheBytes<512);
 value=19;attached.set(slot,{});
 const [later]=await readLayerImages(b,[slot]);
 assert.equal(later[4],19);assert.equal(calls,2);
 attached.delete(slot);value=8;
 assert.equal((await readLayerImages(b,[slot]))[0][4],8);assert.equal(calls,3);
});
