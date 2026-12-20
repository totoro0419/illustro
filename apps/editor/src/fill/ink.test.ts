import {expect,it} from 'vitest';
import {CoreDocument} from '@illustro/core';
import {LineIndex} from './lineIndex';
import {coverage} from './coverage';
import {originalInk,rememberInk} from './ink';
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
