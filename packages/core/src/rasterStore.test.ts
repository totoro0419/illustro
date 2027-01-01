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

it('rejects invalid compact edge dimensions and preserves ownership of a valid colour record',()=>{
 const store=new CanonicalTileStore(createDeterministicIdFactory());
 const descriptor={sampleEncoding:'rgba.unorm8.v1' as const,bounds:{x0:0,y0:0,x1:256,y1:256}};
 const edge={width:19,height:47,rgba:0xffffffff};
 for(const override of [{width:257},{width:0},{height:-1},{width:256,height:256},{height:.5},{rgba:2**32},{rgba:NaN}]){
  expect(()=>store.prepareBatch([{descriptor,bytes:{...edge,...override}}])).toThrow();
 }
 expect(()=>store.prepareBatch([{descriptor:{...descriptor,bounds:{...descriptor.bounds,y1:200}},bytes:edge}])).toThrow();
 const result=store.prepareBatch([{descriptor,bytes:edge}]);
 edge.width=200;edge.rgba=7;
 const [id]=store.publishPrepared(result);
 const out=store.readCopy(id!);
 expect(out.every((v,i)=>v===(Math.floor(i/1024)<47&&(i%1024)<19*4?255:0))).toBe(true);
});

it('copies only the requested rows from an offset mixed RGBA block',()=>{
 const store=new CanonicalTileStore(createDeterministicIdFactory(),{
  transferBatch:items=>items.map(input=>{
   const bytes=new Uint8Array(input.length+17).fill(198);
   bytes.set(input,5);
   return bytes.subarray(5,5+input.length);
  })
 });
 const bytes=Uint8Array.from({length:4*7*6},(_,i)=>i*19);
 bytes.set([97,65,22,0],(7*4+5)*4);
 const [id]=store.publishPrepared(store.prepareBatch([{bytes,
  descriptor:{sampleEncoding:'rgba.unorm8.v1',bounds:{x0:0,y0:0,x1:7,y1:6}}
 }]));
 const actual=new Uint8Array(140).fill(19),expected=actual.slice();
 store.copyRGBA(id!,actual.subarray(8),1,6,2*7+4,3,4);
 for(let row=0;row<4;row++){
  const first=((2+row)*7+4)*4;
  expected.set(bytes.subarray(first,first+12),8+(1+row*6)*4);
 }
 expect(actual).toEqual(expected);
 for(const src of [NaN,.25,-1,6,40])
  expect(()=>store.copyRGBA(id!,actual,0,6,src,3,2)).toThrow('invalid block copy');
 expect(actual).toEqual(expected);
});
