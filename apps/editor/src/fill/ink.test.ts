import {indexInput} from './footprint';
import {expect,it} from 'vitest';
import {CoreDocument} from '@illustro/core';
import {LineIndex} from './lineIndex';
import {coverage} from './coverage';
import {originalInk,rememberInk,underInk} from './ink';
import {paintRuns} from './paintRuns';
import {imageKind,removePaper} from './imageInk';

it('keeps translucent ink across adjacent fills, recolouring and a saved snapshot',()=>{
 const w=128,h=128,ink=new Uint8Array(w*h*4);
 for(let y=0;y<h;y++)for(let x=60;x<68;x++)ink[(y*w+x)*4+3]=76;
 const index=new LineIndex(w,h);index.update(ink,15,0);
 const doc=new CoreDocument({width:w,height:h}),id=doc.defaultRasterLayerId;
 const seed=doc.begin('ink');seed.replaceLayerRaster(id,ink);seed.commit();
 let pixels:Uint8Array=ink;
 for(const [x,color] of [[15,'#ff0000'],[112,'#0000ff'],[15,'#00ff00']] as const){
  const s={method:'line' as const,underpaint:true,tolerance:15,gap:0,opacity:1,color,erase:false,contiguous:true,closedOnly:false};
  const runs=coverage(index,index.select(s,[{x,y:10}]),s,null,pixels);
  const state=doc.root.getLayer(id).fillInk;
  const lines=originalInk(pixels,w,h,state);
  const patch=paintRuns(pixels,w,h,runs,s,false,lines)!;
  const tx=doc.begin('fill');tx.patchLayerRasterTiles(id,patch.blocks,patch.next);
  tx.setFillInk(id,rememberInk(lines,w,h,patch,state));tx.commit();
  pixels=patch.next[0]!.pixels;
 }
 expect([...pixels.slice(63*4,65*4)]).toEqual([0,179,0,255,0,0,179,255]);
 const snapshot=doc.capturePersistenceSnapshot();
 const after=CoreDocument.restore({snapshot:structuredClone(snapshot),blockPayloads:doc.persistenceBlockPayloads(snapshot)});
 const loaded=after.readBaseRasterPixels(id,after.head);
 expect(originalInk(loaded,w,h,after.root.getLayer(id).fillInk).every((v,i)=>v===ink[i])).toBe(true);
});
it('extracts black ink on white paper into a copy',()=>{
 const paper=new Uint8ClampedArray([255,255,255,255,180,180,180,255]);
 expect(imageKind(paper)).toBe('paper');
 expect([...removePaper(new Uint8Array(paper))]).toEqual([0,0,0,0,0,0,0,75]);
});

it('matches scalar underpainting and preserves transparent RGB, clipped edges and repeated fills',()=>{
 const w=398,h=257,ink=new Uint8Array(w*h*4);
 for(let y=0;y<h;y++){
  ink.set([27,31,35,y%256],4*(w*y+129));ink.set([1,2,3,0],4*(w*y+390));
 }
 const runs=Uint32Array.of(0,0,w,h,255);
 let target:Uint8Array=ink;
 for(const [color,rgb] of [['#34baf6',[52,186,246]],['#aa4422',[170,68,34]]] as const){
  const s={method:'line' as const,tolerance:15,gap:8,color,opacity:1,erase:false,contiguous:true,closedOnly:false};
  const patch=paintRuns(target,w,h,runs,s,false,ink)!;
  const expected=new Uint8ClampedArray(target);
  for(let p=0;p<ink.length;p+=4)underInk(expected,p,ink,p,rgb,1);
  const state=rememberInk(ink,w,h,patch);
  expect(state.tiles['0,0']!.length).toBe(4);
  const result=target.slice();
  for(const tile of patch.next){
   const [x=0,y=0]=tile.key.split(',').map(k=>Number(k)*128);
   for(let j=0;j<128&&y+j<h;j++)
    result.set(tile.pixels.subarray(j*512,j*512+Math.min(w-x,128)*4),((j+y)*w+x)*4);
  }
  expect(result.every((v,i)=>v===expected[i])).toBe(true);
  expect(originalInk(result,w,h,state).every((v,i)=>v===ink[i])).toBe(true);
  expect(paintRuns(result,w,h,runs,s,false,ink)).toBeUndefined();
  target=result;
 }
});

it('covers all selected islands with their walls but still applies selection and exclusions',()=>{
 const w=409,h=317,ink=new Uint8Array(w*h*4);
 for(let j=0;j<h;j++)ink[(j*w+210)*4+3]=255;
 const index=new LineIndex(w,h);index.update(ink,15,0);
 const s={method:'line' as const,underpaint:true,tolerance:15,gap:0,opacity:1,color:'#562c0d',
  erase:false,contiguous:true,closedOnly:false,antialias:true};
 const selected=new Set(index.regions);
 expect(selected.size).toBe(2);
 const choice={selected,partial:undefined};
 expect([...coverage(index,choice,s,null,ink)]).toEqual([0,0,w,h,255]);
 const alpha=new Uint8Array(w*h);alpha[w+210]=134;
 expect([...coverage(index,choice,s,{width:w,height:h,alpha},ink)]).toEqual([210,1,1,1,134]);
 const one=coverage(index,index.select(s,[{x:100,y:15}]),s,null,ink);
 for(let i=0;i<one.length;i+=5)if(one[i]!+one[i+2]!>212)throw Error('crossed a wall');
});
it('deduplicates both padded swatches and blank history, with lossless hidden ink',()=>{
 const w=659,h=531,ink=new Uint8Array(w*h*4);
 ink.set([30,14,54,0],0);ink.set([35,65,7,129],4);
 indexInput(ink,w,h,new Set([0]));
 const s={method:'line' as const,tolerance:15,gap:0,color:'#312b76',opacity:1,erase:false,contiguous:true,closedOnly:false};
 const patch=paintRuns(ink,w,h,Uint32Array.of(0,0,w,h,255),s,false,ink)!;
 expect(new Set(patch.next.map(t=>t.pixels.buffer)).size).toBe(5);
 const doc=new CoreDocument({width:w,height:h}),id=doc.defaultRasterLayerId;
 const tx=doc.begin('coloured');tx.patchLayerRasterTiles(id,patch.blocks,patch.next);tx.commit();
 const shown=doc.readBaseRasterPixels(id);
 const state=rememberInk(ink,w,h,patch);
 expect(originalInk(shown,w,h,state).every((x,p)=>ink[p]===x)).toBe(true);
 expect(state.tiles['1,0']).toBe(state.tiles['2,0']);
 const corner=patch.next.find(t=>t.key==='5,4')!;
 expect(corner.pixels[19*4+3]).toBe(0);
 expect(corner.pixels[18*4+3]).toBe(255);
});
