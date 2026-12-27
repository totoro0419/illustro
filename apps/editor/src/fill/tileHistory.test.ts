import {it,expect} from 'vitest';
import {fillTiles} from './tileHistory';
import {buildRegions} from './pixels';

it('retains all four siblings including empty pixels and pads clipped edge blocks',()=>{
 const w=515,h=259,a=new Uint8Array(w*h*4);
 a[0]=6;a[1]=7;a[3]=8;
 const b=new Uint8ClampedArray(a);
 b.fill(0,0,4);b[b.length-1]=255;
 const d=fillTiles(a,b,w,h)!;
 expect(d.changed).toEqual(['0,0','4,2']);
 expect(d.previous[1]).toBe(d.next[1]);
 expect(d.next[0]?.pixels).toBe(d.previous[1]?.pixels);
 expect(d.blocks).toEqual(['0,0','2,1']);
 expect(d.previous.map(t=>t.key)).toEqual(['0,0','1,0','0,1','1,1','4,2']);
 expect(d.previous[0]?.pixels[0]).toBe(6);
 expect(d.next[0]?.pixels[0]).toBe(0);
 expect(d.next[4]?.pixels[(2*128+2)*4+3]).toBe(255);
 expect(fillTiles(a,b,w,h,1024)).toBeUndefined();
 expect(fillTiles(a,new Uint8ClampedArray(a),w,h)).toBeUndefined();
});
it('counts and shares clipped swatches by visible dimensions, preserving hidden RGB',()=>{
 const w=519,h=397,prior=Uint8Array.of(39,161,72,0),next=Uint8Array.of(21,82,212,106);
 const a=new Uint8Array(w*h*4),b=new Uint8ClampedArray(w*h*4);
 new Uint32Array(a.buffer).fill(new Uint32Array(prior.buffer)[0]!);
 new Uint32Array(b.buffer).fill(new Uint32Array(next.buffer)[0]!);
 const budget=8*128*128*4;
 expect(fillTiles(a,b,w,h,budget-1)).toBeUndefined();
 const patch=fillTiles(a,b,w,h,budget)!;
 for(const [tiles,word] of [[patch.previous,prior],[patch.next,next]] as const){
  expect(new Set(tiles.map(t=>t.pixels.buffer)).size).toBe(4);
  const edge=tiles.find(t=>t.key==='4,1')!,corner=tiles.find(t=>t.key==='4,3')!;
  expect(edge.pixels).toBe(tiles.find(t=>t.key==='4,2')!.pixels);
  expect(edge.solid).toBeUndefined();
  expect(edge.clippedSolid).toBe(new Uint32Array(word.buffer)[0]);
  expect(corner.pixels.slice(4*(12*128+6),4*(12*128+7))).toEqual(word);
  expect(corner.pixels.slice(4*(12*128+7)).some(Boolean)).toBe(false);
 }
 b[(w*128+518)*4+1]=44;
 expect(fillTiles(a,b,w,h,budget)).toBeUndefined();
 const mixed=fillTiles(a,b,w,h,budget+128*128*4)!;
 const changed=mixed.next.find(t=>t.key==='4,1')!;
 expect(changed.clippedSolid).toBeUndefined();
 expect(changed.pixels[6*4+1]).toBe(44);
});
it('promotes compact labels without wrapping densely separated islands',()=>{
 for(const n of [16,48,520]){
  const rgba=new Uint8Array(n*n*4);
  for(let i=0;i<n*n;i++)if(i%2||Math.floor(i/n)%2)rgba[i*4+3]=230;
  const compact=buildRegions(rgba,n,n,15,0,[],true);
  const full=buildRegions(rgba,n,n,15,0,[]);
  expect(compact.count).toBe(n*n/4);
  expect(compact.labels.BYTES_PER_ELEMENT).toBe(n===16?1:n===48?2:4);
  expect(compact.labels.every((label,i)=>label===full.labels[i])).toBe(true);
 }
});
