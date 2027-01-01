import {emptyTiles,markRasterSnapshot} from './snapshotTiles';
import {expect,it} from 'vitest';
import {CoreDocument} from '@illustro/core';
import {LineIndex} from './lineIndex';
import {coverage,expandMask} from './coverage';
import {originalInk,rememberInk,underInk} from './ink';
import {paintRuns,type Delta,type TileReader} from './paintRuns';
import {applyColor} from './pixels';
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

it('matches scalar translucent fills and recolours through saved history, including edge padding',()=>{
 const width=395,height=267,doc=new CoreDocument({width,height}),id=doc.defaultRasterLayerId;
 const ink=new Uint8Array(width*height*4);
 markRasterSnapshot(ink,width,height,new Uint8Array(12));
 const expected=new Uint8ClampedArray(ink.length);
 let target:Uint8Array|TileReader=ink;
 for(const [color,rgb,weight] of [['#a24567',[162,69,103],255],['#a09104',[160,145,4],172]] as const){
  const s={method:'line' as const,tolerance:15,gap:1,color,opacity:.42,erase:false,contiguous:true,closedOnly:false};
  const runs=Uint32Array.of(0,0,width,height,weight);
  const patch:Delta=paintRuns(target,width,height,runs,s,false,ink)!;
  expect(patch.overlay).toBeUndefined();
  expect(new Set(patch.next.map(t=>t.pixels.buffer)).size).toBe(4);
  const before=expected.slice();
  for(let i=0;i<expected.length;i+=4)underInk(expected,i,ink,i,rgb,weight*s.opacity/255);
  const state=rememberInk(ink,width,height,patch,doc.root.getLayer(id).fillInk);
  const tx=doc.begin('translucent');
  tx.patchLayerRasterTiles(id,patch.blocks,patch.next,{shareSolids:true});
  tx.setFillInk(id,state);tx.commit();
  const display=doc.readBaseRasterPixels(id);
  expect(display.every((v,j)=>v===expected[j])).toBe(true);
  expect(originalInk(display,width,height,state).some(Boolean)).toBe(false);
  doc.undo();
  expect(doc.readBaseRasterPixels(id).every((v,j)=>v===before[j])).toBe(true);
  doc.redo();
  expect(doc.readBaseRasterPixels(id).every((v,j)=>v===expected[j])).toBe(true);
  target=Object.assign(doc.resolvedRasterReader(id)!,{previousTiles:new WeakRef(patch.next)});
 }
});

it('keeps the original rounding for partially covered recolour, erasure and alpha lock',()=>{
 const w=260,h=130,runs=Uint32Array.of(0,0,w,h,203);
 for(const [erase,locked] of [[false,false],[true,false],[false,true]] as const){
  const s={method:'line' as const,tolerance:15,gap:0,color:'#009911',opacity:.625,erase,contiguous:true,closedOnly:false};
  const target=new Uint8Array(w*h*4),expected=Uint8ClampedArray.of(57,34,21,111);
  new Uint32Array(target.buffer).fill(new Uint32Array(expected.buffer)[0]!);
  applyColor(expected,0,[0,153,17],203*.625/255,erase,locked);
  const patch=paintRuns(target,w,h,runs,s,locked)!;
  expect(patch.next.every(t=>expected.every((v,i)=>v===t.pixels[i]))).toBe(true);
  const edge=patch.next.find(t=>t.key==='2,1')!;
  expect(edge.pixels.slice(4*132).some(Boolean)).toBe(false);
 }
});

it('restricts partially covered shapes to the same sparse targets as ordinary RGBA, including clipped edges',()=>{
 const width=395,height=267,index=new LineIndex(width,height),target=new Uint8Array(width*height*4);
 const settings={method:'line' as const,tolerance:0,gap:0,color:'#009911',opacity:.4,erase:false,contiguous:true,closedOnly:false};
 const choice={selected:new Set(index.regions),shape:true,partial:Uint32Array.of(6,25,387,241,159)};
 const occupied=new Uint8Array(12);
 for(const [x,y] of [[255,127],[256,128],[391,264]] as const){
  target.set([0,153,17,38],4*(y*width+x));
  occupied[(y>>7)*4+(x>>7)]=1;
 }
 markRasterSnapshot(target,width,height,occupied);
 const selection={width,height,alpha:new Uint8Array(width*height).fill(173)};
 for(const condition of ['transparent','color'] as const)for(const mask of [null,selection]){
  const pixels=(data:Uint8Array)=>expandMask(coverage(index,choice,{...settings,condition},mask,data),width,height).alpha;
  const expected=pixels(target.slice());
  expect(pixels(target).every((v,i)=>v===expected[i])).toBe(true);
 }
 const rect={...choice,partial:Uint32Array.of(6,25,387,241,255)};
 expect(coverage(index,rect,settings,selection,target)).toEqual(Uint32Array.of(6,25,387,241,173));
});

it('never stamps an unchanged cell that may be covered by upper layers',()=>{
 const w=257,h=129;
 const runs=Uint32Array.of(0,0,w,h,255);
 const s={method:'line' as const,tolerance:15,gap:0,color:'#102443',opacity:1,erase:false,contiguous:true,closedOnly:false};
 const target=new Uint8Array(w*h*4);
 expect(paintRuns(target,w,h,runs,s,false)!.overlay?.runs).toEqual(runs);
 const color=new Uint32Array(Uint8Array.of(16,36,67,255).buffer)[0]!;
 for(let y=0;y<128;y++)new Uint32Array(target.buffer).fill(color,y*w,y*w+128);
 const patch=paintRuns(target,w,h,runs,s,false)!;
 expect(patch.changed).not.toContain('0,0');
 expect(patch.overlay).toBeUndefined();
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
 const blocks=new Uint8Array(Math.ceil(w/128)*Math.ceil(h/128));blocks[0]=1;
 markRasterSnapshot(ink,w,h,blocks);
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

it('restores original ink from saved sheet blocks and honors edits after the fill',async()=>{
 const {retainedInk,reuseFillTiles}=await import('./trajectory');
 const width=659,height=531,doc=new CoreDocument({width,height}),id=doc.defaultRasterLayerId;
 const lines=new Uint8Array(width*height*4);
 lines.set([91,68,47,0],0);lines.set([43,34,72,63],4);
 lines.set([15,70,23,181],lines.length-4);
 const s={method:'line' as const,underpaint:true,tolerance:15,gap:0,color:'#412fb1',opacity:1,
  erase:false,contiguous:true,closedOnly:false};
 const runs=Uint32Array.of(0,0,width,height,255),patch=paintRuns(lines,width,height,runs,s,false,lines)!;
 const paint=doc.begin('sheet');
 paint.patchLayerRasterTiles(id,patch.blocks,patch.next,{shareSolids:true});
 paint.setFillInk(id,rememberInk(lines,width,height,patch));paint.commit();
 const change=doc.begin('changed after fill');
 change.setPixel(id,381,99,[71,36,0,192]);change.setPixel(id,width-1,128,[96,24,42,0]);change.commit();
 const snapshot=doc.capturePersistenceSnapshot();
 const open=CoreDocument.restore({snapshot:structuredClone(snapshot),blockPayloads:doc.persistenceBlockPayloads(snapshot)});
 const layer=open.root.getLayer(id),display=open.readBaseRasterPixels(id);
 const restored=retainedInk(layer,width,height,open)!;
 const expected=originalInk(display,width,height,layer.fillInk);
 expect(restored.every((value,i)=>value===expected[i])).toBe(true);
 const empty=emptyTiles(restored,width,height)!;
 expect(empty(0,0)).toBe(false);expect(empty(128,0)).toBe(true);
 expect(empty(256,0)).toBe(false);expect(empty(640,128)).toBe(false);
 const color={...s,color:'#77aa99'};
 const reader=reuseFillTiles(layer,open.resolvedRasterReader(id))!;
 const next=paintRuns(reader,width,height,runs,color,false,restored)!;
 const standard=paintRuns(display,width,height,runs,color,false,expected)!;
 for(const side of ['previous','next'] as const)next[side].forEach((tile,i)=>{
  const other=standard[side][i]!;
  expect(tile.key).toBe(other.key);
  expect(tile.pixels.every((v,j)=>v===other.pixels[j])).toBe(true);
 });
 expect(rememberInk(restored,width,height,next)).toEqual(rememberInk(expected,width,height,standard));
 const edge=(key:string)=>next.previous.find(t=>t.key===key)!;
 expect(edge('5,2').pixels).toBe(edge('5,3').pixels);
 expect(edge('5,2').clippedSolid).toBeDefined();
 const brush=open.begin('unbaked');
 brush.recordRasterOperation(id,{kind:'brush.stroke',schemaVersion:1,parameters:{}},
  [{tileX:0,tileY:0,bounds:{x0:2,y0:2,x1:5,y1:8},workUnits:1,commandIndices:[0]}]);
 brush.commit();
 expect(retainedInk(open.root.getLayer(id),width,height,open)).toBeUndefined();
});
