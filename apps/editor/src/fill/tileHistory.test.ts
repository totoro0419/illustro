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
