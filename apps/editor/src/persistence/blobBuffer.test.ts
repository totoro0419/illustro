import {describe,it,expect} from 'vitest';
import {exactBlobBuffer,writeNativeChunks} from './blobBuffer';

describe('C03-009 native file Blob input',()=>{
  it('reuses a full dedicated ArrayBuffer instead of duplicating it',async()=>{
    const original=Uint8Array.from([1,2,3,4,5]);
    const bytes=exactBlobBuffer(original);
    expect(bytes).toBe(original.buffer);
    expect(new Uint8Array(await new Blob([bytes]).arrayBuffer())).toEqual(original);
  });
  it('copies only the selected view when the Uint8Array is a subarray',async()=>{
    const base=Uint8Array.from([9,9,1,2,3,9,9]);
    const sub=base.subarray(2,5);
    const bytes=exactBlobBuffer(sub);
    expect(bytes).not.toBe(base.buffer);
    expect(new Uint8Array(await new Blob([bytes]).arrayBuffer())).toEqual(Uint8Array.from([1,2,3]));
  });
});

it('writes bounded sequential chunks from a subview and stops on write failure',async()=>{
  const limit=8*1024*1024,bytes=new Uint8Array(limit*2+6).subarray(2,-1);
  bytes[0]=1;bytes[limit-1]=2;bytes[limit]=3;bytes[limit*2+2]=4;
  const parts:Blob[]=[];
  await writeNativeChunks(bytes,{async write(part){parts.push(part);}});
  expect(parts.map(p=>p.size)).toEqual([limit,limit,3]);
  const result=new Uint8Array(await new Blob(parts).arrayBuffer());
  expect(result.every((v,i)=>bytes[i]===v)).toBe(true);
  let calls=0;
  await expect(writeNativeChunks(bytes,{async write(){if(++calls===2)throw Error('full');}})).rejects.toThrow('full');
  expect(calls).toBe(2);
});
