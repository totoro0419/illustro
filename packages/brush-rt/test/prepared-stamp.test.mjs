import test from 'node:test';
import assert from 'node:assert/strict';

test('staged fill waits for approval and preserves prior groups across failure and undo',async t=>{
 const events=[],closed=[];
 let fail=false;
 const globals={self:{},postMessage:m=>events.push(m),
  OffscreenCanvas:class {
   pixels=[];
   getContext(){return {drawImage:canvas=>{this.pixels=[...canvas.pixels];},
      fillRect:x=>this.pixels.push(x)};}
  },
  createImageBitmap:async canvas=>{
   if(fail){fail=false;throw Error('snapshot failed');}
   const pixels=[...canvas.pixels];
   return {pixels,close(){closed.push(pixels);}};
  }};
 for(const [key,value] of Object.entries(globals)){
   const previous=globalThis[key];globalThis[key]=value;
   t.after(()=>{if(previous===undefined)delete globalThis[key];else globalThis[key]=previous;});
 }
 await import('../dist/rt/presentation.worker.mjs');
 const send=async data=>{
   const n=events.length;
   self.onmessage({data});await new Promise(resolve=>setImmediate(resolve));
   assert.notEqual(events[n]?.type,'fault',events[n]?.error);
   return events[n];
 };
 const overlay=x=>({rgb:[0,0,0],runs:[x,1,2,2,255]});
 const prepare=(stage,version)=>send({method:'prepareStamp',keys:['0,0'],epoch:0,stage,version,overlay:overlay(stage)});
 const commit=(x,version,stage)=>send({method:'tiles',stage,version,epoch:0,retain:true,
   pages:[{tiles:[{x:0,y:0}],overlay:overlay(x)}]});
 await send({method:'init',retainedOnly:true,documentWidth:512,documentHeight:512});
 await commit(1,1);
 assert.equal(await prepare(2,1),undefined);
 const approved=await commit(2,2,2);
 assert.equal(approved.prepared,true);
 assert.deepEqual(approved.tiles[0].bitmap.pixels,[1,2]);
 assert.ok((await send({method:'tiles',version:3,epoch:0,pages:[{swap:true}]})).swap);
 await prepare(4,3);
 assert.deepEqual((await commit(5,4)).tiles[0].bitmap.pixels,[1,5]);
 assert.deepEqual(closed,[[1,4]]);
 await prepare(6,3);
 assert.equal((await commit(6,5,6)).prepared,undefined);
 fail=true;await prepare(7,5);
 const recovered=await commit(7,6,7);
 assert.equal(recovered.prepared,undefined);
 assert.deepEqual(recovered.tiles[0].bitmap.pixels,[1,5,6,7]);
});
