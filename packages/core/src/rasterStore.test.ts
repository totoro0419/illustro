import {expect,it} from 'vitest';
import {createDeterministicIdFactory} from './ids';
import {CanonicalTileStore} from './raster/store';
it('keeps canonical block bytes immutable to callers and uses stable block ids',()=>{const s=new CanonicalTileStore(createDeterministicIdFactory()),b=new Uint8Array(4);b[0]=41;const batch=s.prepareBatch([{bytes:b,descriptor:{sampleEncoding:'rgba.unorm8.v1',bounds:{x0:0,y0:0,x1:1,y1:1}}}]);const id=s.publishPrepared(batch)[0]!;expect(b.byteLength).toBe(0);expect(typeof id).toBe('string');const copy=s.readCopy(id);copy[0]=99;expect(s.readCopy(id)[0]).toBe(41);});

it('preserves native RGBA words and partial reads without keeping uniform byte buffers',()=>{
 const store=new CanonicalTileStore(createDeterministicIdFactory());
 for(const rgba of [0,0x00ffabde,0x80402010,0xffffffff]){
  const bytes=new Uint8Array(new Uint32Array(256*256).fill(rgba).buffer),original=bytes.slice();
  const [id]=store.publishPrepared(store.prepareBatch([{bytes,descriptor:{sampleEncoding:'rgba.unorm8.v1',bounds:{x0:0,y0:0,x1:256,y1:256}}}]));
  expect(store.classifyRGBA(id!,new Uint32Array(original.buffer),0,256,256,256)).toBe(rgba?'shared':'empty');
  const out=new Uint8Array(32).fill(17);
  store.copyRGBA(id!,out,1,4,254*256+254,2,2);
  expect(out.slice(20,28)).toEqual(original.slice(0,8));
  expect(out[0]).toBe(17);
  expect(store.readCopy(id!).every((v,i)=>v===original[i])).toBe(true);
 }
 expect(store.allocatedBytes).toBe(12);
});
