import {it,expect} from 'vitest';
import {transformTile} from './transformTile';

it('round trips legacy and new tile streams including a view inside a packed buffer',async()=>{
 const pixels=Uint8Array.from({length:65536+67},(_,i)=>i*37).subarray(42,65536+42);
 const before=new Uint8Array(await new Response(new Blob([pixels]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
 const raw=await transformTile(new DecompressionStream('gzip'),before,pixels.length);
 expect(raw.every((x,i)=>x===pixels[i])).toBe(true);
 const encoded=await transformTile(new CompressionStream('gzip'),pixels,pixels.length+1024);
 const decoded=new Uint8Array(await new Response(new Blob([encoded]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
 expect(decoded.length).toEqual(pixels.length);expect(decoded.every((x,i)=>x===pixels[i])).toBe(true);
 await expect(transformTile(new DecompressionStream('gzip'),encoded,64)).rejects.toBeDefined();
 await expect(transformTile(new DecompressionStream('gzip'),encoded.subarray(0,encoded.length-3),65536)).rejects.toBeDefined();
});
