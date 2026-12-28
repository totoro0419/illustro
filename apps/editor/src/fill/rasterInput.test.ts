import {readRasterRegion} from '../selection/tileCapture';
import {expect,it,vi} from 'vitest';
import {CoreDocument,type LayerId} from '@illustro/core';
import {paintRuns} from './paintRuns';
import {fillRasterReader} from './rasterInput';
import type {TileReadRequest} from '../gpuReadback';

function ink(doc:CoreDocument,id:LayerId,tileX:number,tileY:number,x0:number,y0:number){
 const edit=doc.begin('ink');
 edit.recordRasterOperation(id,{kind:'brush.stroke',schemaVersion:1,parameters:{}},[
  {tileX,tileY,bounds:{x0,y0,x1:x0+1,y1:y0+1},workUnits:1,commandIndices:[0]}
 ]);
 edit.commit();
}
it('reads two brush layers together and keeps the other children of a painted block',async()=>{
 const width=391,height=273,doc=new CoreDocument({width,height}),id=doc.defaultRasterLayerId;
 const seed=doc.begin('seed'),base=new Uint8Array(width*height*4);
 base[3]=128;
 seed.replaceLayerRaster(id,base);seed.commit();
 const add=doc.begin('blank'),second=add.addRasterLayerAbove(id);add.commit();
 ink(doc,id,0,0,130,4);ink(doc,id,0,0,131,5);ink(doc,second,1,1,134,16);
 const batch=vi.fn(async(req:readonly TileReadRequest[])=>req.map(tile=>({...tile,
   pixels:new Uint8Array(128*128*4).fill(tile.key==='1,0'?110:75)})));
 const fallback=vi.fn(async()=>null);
 const read=fillRasterReader(doc,[id,second],id,false,fallback,batch);
 const a=await read(id),b=await read(second);
 expect(batch).toHaveBeenCalledTimes(1);expect(fallback).not.toHaveBeenCalled();
 expect(batch.mock.calls[0]![0].map(t=>t.key)).toEqual(['1,0','3,2']);
 expect(a![3]).toBe(128);expect(a![(width*4+130)*4+3]).toBe(110);
 expect(b!.at(-1)).toBe(75);expect(b![4*(256*width+383)]).toBe(0);
});
it('avoids renderer round trips for resolved tiles and never treats a pending stroke as resolved',async()=>{
 const doc=new CoreDocument({width:640,height:512}),id=doc.defaultRasterLayerId;
 const fallback=vi.fn(async()=>Uint8Array.of(1)),batch=vi.fn(async()=>null);
 const read=()=>fillRasterReader(doc,[id],id,true,fallback,batch)(id);
 expect((await read())?.length).toBe(640*512*4);
 expect(batch).not.toHaveBeenCalled();expect(fallback).not.toHaveBeenCalled();
 ink(doc,id,0,0,2,2);
 expect(await read()).toEqual(Uint8Array.of(1));
 expect(batch).toHaveBeenCalledTimes(1);expect(fallback).toHaveBeenCalledTimes(1);
 const stale=fillRasterReader(doc,[id],id,true,fallback,batch);
 doc.undo();
 await expect(stale(id)).rejects.toThrow('参照する絵が変わりました');
});
it('retains the dense layer path above the single batch budget',async()=>{
 const doc=new CoreDocument({width:641,height:641}),id=doc.defaultRasterLayerId;
 for(let y=0;y<5;y++)for(let x=0;x<4;x++)ink(doc,id,x>>1,y>>1,(x&1)*128,(y&1)*128);
 const batch=vi.fn(async()=>null);
 const read=fillRasterReader(doc,[id],id,true,async()=>Uint8Array.of(47),batch);
 expect(await read(id)).toEqual(Uint8Array.of(47));expect(batch).not.toHaveBeenCalled();
});


it('matches every byte of flat and mixed tile fills, keeps frozen targets for adjustment and refuses unbaked ink',()=>{
 const width=531,height=293,doc=new CoreDocument({width,height}),id=doc.defaultRasterLayerId;
 const input=new Uint8Array(width*height*4),lines=new Uint8Array(input.length);
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  const i=(y*width+x)*4;
  if(x<256)input.set([18,36,54,255],i);
  if(x===303){input.set([71,20,13,255],i);lines.set([34,59,16,112],i);}
  if(x===530)input.set([49,25,18,0],i);
 }
 const edit=doc.begin('seed');edit.replaceLayerRaster(id,input);edit.commit();
 const read=doc.resolvedRasterReader(id)!;
 expect(typeof read(0,0)).toBe('number');
 expect(()=>read(-1,0)).toThrow('invalid raster tile');
 const settings={method:'line' as const,underpaint:true,tolerance:15,gap:0,opacity:1,color:'#123065',erase:false,contiguous:true,closedOnly:false};
 const raw=doc.readBaseRasterPixels(id);
 for(const runs of [Uint32Array.of(0,0,width,height,255),Uint32Array.of(288,4,63,80,156),Uint32Array.of(512,256,18,37,255)]){
  const expected=paintRuns(raw,width,height,runs,settings,false,lines)!;
  const actual=paintRuns(read,width,height,runs,settings,false,lines)!;
  expect(actual.changed).toEqual(expected.changed);
  expect(actual.blocks).toEqual(expected.blocks);
  for(const side of ['previous','next'] as const){
   expect(actual[side].length).toBe(expected[side].length);
   actual[side].forEach((tile,i)=>{
    const other=expected[side][i]!;
    expect([tile.key,tile.solid]).toEqual([other.key,other.solid]);
    expect(tile.pixels.every((v,i)=>v===other.pixels[i])).toBe(true);
   });
  }
  const tx=doc.begin('paint');tx.patchLayerRasterTiles(id,actual.blocks,actual.next);tx.commit();
  const redo=doc.readBaseRasterPixels(id);
  doc.undo();expect(doc.readBaseRasterPixels(id).every((v,i)=>v===raw[i])).toBe(true);
  doc.redo();expect(doc.readBaseRasterPixels(id).every((v,i)=>v===redo[i])).toBe(true);
  doc.undo();
 }
 ink(doc,id,0,0,0,0);
 expect(doc.resolvedRasterReader(id)).toBeUndefined();
 expect(typeof read(0,0)).toBe('number');
});

it('preserves invisible RGB and padded edge pixels while sharing empty tiles in a full underpaint',async()=>{
 const width=655,height=531,doc=new CoreDocument({width,height}),id=doc.defaultRasterLayerId;
 const input=new Uint8Array(width*height*4);
 input.set([20,51,35,0],(width*148+210)*4);
 input.set([18,22,66,127],(width*148+211)*4);
 const edit=doc.begin('seed');edit.replaceLayerRaster(id,input);edit.commit();
 const source=(await fillRasterReader(doc,[id],id,true,async()=>null,async()=>null)(id))!;
 const plain=source.slice(),runs=Uint32Array.of(0,0,width,height,255);
 const s={method:'line' as const,underpaint:true,tolerance:15,gap:0,opacity:1,color:'#193368',erase:false,contiguous:true,closedOnly:false};
 const actual=paintRuns(source,width,height,runs,s,false,source)!;
 const expected=paintRuns(plain,width,height,runs,s,false,plain)!;
 expect(actual.blocks).toEqual(expected.blocks);
 const {rememberInk,originalInk}=await import('./ink');
 const state=rememberInk(source,width,height,actual);
 expect(state).toEqual(rememberInk(plain,width,height,expected));
 for(const side of ['previous','next'] as const){
  expect(actual[side].map(t=>t.key)).toEqual(expected[side].map(t=>t.key));
  actual[side].forEach((tile,i)=>{
   const bytes=expected[side][i]!.pixels;
   expect(tile.pixels.every((v,j)=>v===bytes[j])).toBe(true);
  });
 }
 const find=(key:string)=>actual.next.find(tile=>tile.key===key)!.pixels;
 expect(find('5,0')).toBe(find('5,1'));
 const tx=doc.begin('fill');tx.patchLayerRasterTiles(id,actual.blocks,actual.next);tx.setFillInk(id,state);tx.commit();
 const result=doc.readBaseRasterPixels(id);
 expect(originalInk(result,width,height,state).every((v,j)=>v===input[j])).toBe(true);
 expect(paintRuns(doc.resolvedRasterReader(id)!,width,height,runs,s,false,source)).toBeUndefined();
 doc.undo();expect(doc.readBaseRasterPixels(id).every((v,j)=>v===input[j])).toBe(true);
 doc.redo();expect(doc.readBaseRasterPixels(id).every((v,j)=>v===result[j])).toBe(true);
});

it('reuses only the previous revision’s immutable fill tiles and keeps later brush data independent',async()=>{
 const {reuseFillTiles,retainInk}=await import('./trajectory');
 const width=391,height=267,doc=new CoreDocument({width,height}),id=doc.defaultRasterLayerId;
 const source=(await fillRasterReader(doc,[id],id,true,async()=>null,async()=>null)(id))!;
 const s={method:'line' as const,underpaint:true,tolerance:15,gap:0,opacity:1,color:'#223344',erase:false,contiguous:true,closedOnly:false};
 const runs=Uint32Array.of(0,0,width,height,255);
 const patch=paintRuns(source,width,height,runs,s,false,source)!;
 expect(patch.overlay?.runs).toEqual(runs);
 const tx=doc.begin('fill');tx.patchLayerRasterTiles(id,patch.blocks,patch.next);tx.commit();
 const layer=doc.root.getLayer(id);
 retainInk(layer,source,patch);
 const load=vi.fn(doc.resolvedRasterReader(id)!);
 const read=reuseFillTiles(layer,load)!;
 const second=paintRuns(read,width,height,runs,{...s,color:'#abcdef'},false,source)!;
 expect(load).not.toHaveBeenCalled();
 expect(second.previous.every((tile,i)=>tile===patch.next[i])).toBe(true);
 const direct=paintRuns(doc.resolvedRasterReader(id)!,width,height,runs,{...s,color:'#abcdef'},false,source)!;
 for(const [i,tile] of second.next.entries())expect(tile.pixels.every((v,j)=>v===direct.next[i]!.pixels[j])).toBe(true);
 ink(doc,id,0,0,9,5);
 expect(reuseFillTiles(doc.root.getLayer(id),doc.resolvedRasterReader(id))).toBeUndefined();
 doc.undo();
 const edit=doc.begin('new pixels');edit.setPixel(id,7,3,[22,33,44,55]);edit.commit();
 const newer=reuseFillTiles(doc.root.getLayer(id),doc.resolvedRasterReader(id))!;
 const following=paintRuns(newer,width,height,Uint32Array.of(7,3,1,1,255),s,false)!;
 expect(following.previous[0]!.pixels.slice((3*128+7)*4,(3*128+8)*4)).toEqual(Uint8Array.of(22,33,44,55));
});

it('reuses only exact readback keys of the current revision after a warm preview',async()=>{
 const width=513,height=257,doc=new CoreDocument({width,height}),first=doc.defaultRasterLayerId;
 const add=doc.begin('layer'),second=add.addRasterLayerAbove(first);add.commit();
 ink(doc,first,0,0,8,2);ink(doc,second,1,0,8,4);
 const batch=vi.fn(async(req:readonly TileReadRequest[])=>req.map(t=>({...t,pixels:new Uint8Array(128*128*4).fill(t.key==='0,0'?71:98)})));
 const fallback=vi.fn(async()=>null);
 const read=(ids:LayerId[])=>fillRasterReader(doc,ids,first,false,fallback,batch);
 const a=await read([first])(first);
 a![0]=12;
 const merged=read([first,second]);
 expect((await merged(first))![0]).toBe(71);
 expect((await merged(second))![256*4+3]).toBe(98);
 expect((await read([first,second])(second))![256*4+3]).toBe(98);
 expect(batch.mock.calls.map(([r])=>r.map(t=>t.key))).toEqual([['0,0'],['2,0']]);
 ink(doc,first,0,0,8,6);
 await read([first])(first);
 expect(batch).toHaveBeenCalledTimes(3);
 expect(fallback).not.toHaveBeenCalled();
});

it('marks only the exact mutation children when no parent raster exists',async()=>{
 const {emptyTiles}=await import('./snapshotTiles');
 const w=513,h=275,doc=new CoreDocument({width:w,height:h}),id=doc.defaultRasterLayerId;
 ink(doc,id,0,0,151,7);ink(doc,id,2,1,0,12);
 const batch=async(req:readonly TileReadRequest[])=>req.map(t=>{
  const pixels=new Uint8Array(128*128*4);
  pixels.set([8,32,64,0]);return {...t,pixels};
 });
 const pixels=(await fillRasterReader(doc,[id],id,true,async()=>null,batch)(id))!;
 const blank=emptyTiles(pixels,w,h)!;
 for(let y=0;y<h;y+=128)for(let x=0;x<w;x+=128)
  expect(blank(x,y)).toBe(!(x===128&&y===0||x===512&&y===256));
 expect(pixels[512*4+256*w*4]).toBe(8);
 const s={method:'line' as const,underpaint:true,tolerance:15,gap:0,opacity:1,color:'#4163a5',erase:false,contiguous:true,closedOnly:false};
 const runs=Uint32Array.of(0,0,w,h,255),delta=paintRuns(pixels,w,h,runs,s,false,pixels)!;
 const expected=paintRuns(pixels.slice(),w,h,runs,s,false,pixels.slice())!;
 for(const side of ['previous','next'] as const)delta[side].forEach((t,i)=>{
  expect(t.pixels.every((v,j)=>v===expected[side][i]!.pixels[j])).toBe(true);
 });
});

it('shares immutable blank fill spans by visible shape and preserves ink after reopening',async()=>{
 const {rememberInk,originalInk}=await import('./ink');
 const width=397,height=263,doc=new CoreDocument({width,height}),id=doc.defaultRasterLayerId;
 const pixels=(await fillRasterReader(doc,[id],id,true,async()=>null,async()=>null)(id))!;
 const settings={method:'line' as const,underpaint:true,tolerance:15,gap:0,opacity:1,color:'#124356',erase:false,contiguous:true,closedOnly:false};
 const delta=paintRuns(pixels,width,height,Uint32Array.of(0,0,width,height,255),settings,false,pixels)!;
 const state=rememberInk(pixels,width,height,delta);
 expect(new Set(Object.values(state.tiles)).size).toBe(4);
 expect(Object.isFrozen(state.tiles['3,1'])).toBe(true);
 expect(state.tiles['3,0']).toBe(state.tiles['3,1']);
 const tx=doc.begin('fill');tx.patchLayerRasterTiles(id,delta.blocks,delta.next);tx.setFillInk(id,state);tx.commit();
 const snapshot=doc.capturePersistenceSnapshot();
 const restored=CoreDocument.restore({snapshot:structuredClone(snapshot),blockPayloads:doc.persistenceBlockPayloads(snapshot)});
 const painted=restored.readBaseRasterPixels(id);
 expect(originalInk(painted,width,height,restored.root.getLayer(id).fillInk).every(v=>!v)).toBe(true);
 restored.undo();expect(restored.readBaseRasterPixels(id).every(v=>!v)).toBe(true);
 restored.redo();expect(restored.readBaseRasterPixels(id).every((v,i)=>v===painted[i])).toBe(true);
});

it('shares a flat colour beneath matching ink and restores all ink when the colour changes',async()=>{
 const {rememberInk,originalInk}=await import('./ink');
 const width=389,height=267,doc=new CoreDocument({width,height}),id=doc.defaultRasterLayerId;
 const pixels=new Uint8Array(width*height*4);
 for(let x=0;x<width;x++)pixels.set([52,119,84,x&255],(x+width*266)*4);
 pixels.set([91,74,23,0],(width*3+1)*4);
 const seed=doc.begin('seed');seed.replaceLayerRaster(id,pixels);seed.commit();
 const lines=(await fillRasterReader(doc,[id],id,true,async()=>null,async()=>null)(id))!;
 const s={method:'line' as const,underpaint:true,tolerance:15,gap:0,opacity:1,erase:false,contiguous:true,closedOnly:false};
 const runs=Uint32Array.of(0,0,width,height,255);
 for(const color of ['#347754','#83dda5']){
  const base=doc.readBaseRasterPixels(id);
  const delta=paintRuns(doc.resolvedRasterReader(id)!,width,height,runs,{...s,color},false,lines)!;
  const ref=paintRuns(base,width,height,runs,{...s,color},false,pixels)!;
  const saved=doc.root.getLayer(id).fillInk;
  const memory=rememberInk(lines,width,height,delta,saved);
  expect(memory).toEqual(rememberInk(pixels,width,height,ref,saved));
  for(const side of ['previous','next'] as const)for(const [i,t] of delta[side].entries()){
   expect(t.key).toBe(ref[side][i]!.key);
   expect(t.pixels.every((v,j)=>v===ref[side][i]!.pixels[j])).toBe(true);
  }
  expect(delta.next.every(t=>t.solid!==undefined||t.clippedSolid!==undefined)).toBe(color==='#347754');
  const tx=doc.begin('paint');tx.patchLayerRasterTiles(id,delta.blocks,delta.next);tx.setFillInk(id,memory);tx.commit();
  const shown=doc.readBaseRasterPixels(id);
  expect(originalInk(shown,width,height,memory).every((v,i)=>v===pixels[i])).toBe(true);
  doc.undo();expect(doc.readBaseRasterPixels(id).every((v,i)=>v===base[i])).toBe(true);
  doc.redo();expect(doc.readBaseRasterPixels(id).every((v,i)=>v===shown[i])).toBe(true);
 }
});

it('composes sparse references without expanding a whole layer, including overwritten base and clipped children',async()=>{
 const {boundaries}=await import('./boundaries');
 const width=1025,height=769,doc=new CoreDocument({width,height}),id=doc.defaultRasterLayerId;
 const seed=doc.begin('seed');
 seed.setPixel(id,5,8,[20,30,40,255]);
 seed.setPixel(id,309,112,[20,30,40,1]);
 const top=seed.addRasterLayerAbove(id);seed.commit();
 ink(doc,id,0,0,5,8);
 ink(doc,id,4,3,0,0);
 const batch=vi.fn(async(requests:readonly TileReadRequest[])=>requests.map(t=>{
  const pixels=new Uint8Array(128*128*4);
  if(t.key==='8,6')pixels.fill(255);
  return {...t,pixels};
 }));
 const raw=vi.spyOn(doc,'readBaseRasterPixels');
 const read=fillRasterReader(doc,[id,top],top,false,async()=>null,batch);
 const merged=await boundaries(doc,[id,top],top,null,read,false);
 expect(raw).not.toHaveBeenCalled();
 expect(merged[4*(8*width+5)+3]).toBe(0);
 expect(merged[4*(112*width+309)+3]).toBe(255);
 expect(merged.at(-1)).toBe(255);
 const dense=await boundaries(doc,[id,top],top,null,key=>read(key),true);
 expect(raw).toHaveBeenCalledTimes(1);
 expect(batch).toHaveBeenCalledTimes(1);
 expect(merged.every((v,i)=>v===dense[i])).toBe(true);
});

it('keeps the normal reference classifier for three opaque corners and the replay path for excluded strokes',async()=>{
 const width=1025,height=769,doc=new CoreDocument({width,height}),id=doc.defaultRasterLayerId;
 const read=()=>fillRasterReader(doc,[id],null,true,async()=>null,
  async requests=>requests.map(t=>({...t,pixels:new Uint8Array(128*128*4)})));
 const seed=doc.begin('corners');
 for(const [x,y] of [[0,0],[1024,0],[0,768]] as const)seed.setPixel(id,x,y,[20,30,40,245]);
 seed.commit();
 expect(await read().boundaryTiles!(id)).toBeUndefined();
 doc.undo();
 const stroke=doc.begin('ignored');
 stroke.recordRasterOperation(id,{kind:'brush.stroke',schemaVersion:1,parameters:{fillBoundary:false}},[
  {tileX:0,tileY:0,bounds:{x0:3,y0:4,x1:5,y1:7},workUnits:1,commandIndices:[0]}
 ]);
 stroke.commit();
 expect(await read().boundaryTiles!(id)).toBeUndefined();
});

it('rebuilds a crop from frozen base blocks and just the children with overlapping ink',async()=>{
 const width=531,height=379,doc=new CoreDocument({width,height}),id=doc.defaultRasterLayerId;
 const seed=doc.begin('pattern'),base=new Uint8Array(width*height*4);
 for(let p=0;p<base.length;p+=4)base.set([p%249,15,51,p%7===0?0:255],p);
 seed.replaceLayerRaster(id,base);seed.commit();
 ink(doc,id,1,1,32,10);
 ink(doc,id,0,0,1,1);
 const area={x:118,y:155,width:413,height:209};
 const plan=doc.rasterRegion(id,area)!;
 expect(plan.missing).toEqual(['2,2']);
 const pending=new Uint8Array(128*128*4);
 for(let y=256;y<height;y++)
  pending.set(base.subarray((y*width+256)*4,(y*width+384)*4),(y-256)*512);
 pending.set([101,203,1,0],(10*128+32)*4);
 const request=vi.fn(async(rows:readonly TileReadRequest[])=>rows.map(row=>({...row,pixels:pending})));
 const host={remote:true,backend:{tiles:new Map(),readTiles:request},drain:vi.fn(async()=>{}),inspect:vi.fn(async()=>{})};
 const cropped=await readRasterRegion(host,plan,area,()=>true);
 expect(request).toHaveBeenCalledTimes(1);
 expect(host.drain).toHaveBeenCalledWith(false);
 base.set([101,203,1,0],(266*width+288)*4);
 for(let y=0;y<area.height;y++){
  const start=((y+area.y)*width+area.x)*4;
  expect(cropped.subarray(y*area.width*4,(y+1)*area.width*4).every((v,i)=>v===base[start+i])).toBe(true);
 }
 const corner={x:513,y:233,width:18,height:141};
 await readRasterRegion(host,doc.rasterRegion(id,corner)!,corner,()=>true);
 expect(request).toHaveBeenCalledTimes(1);expect(host.drain).toHaveBeenCalledTimes(1);
 await expect(readRasterRegion(host,plan,area,()=>false)).rejects.toThrow(/変更/);
 expect(()=>doc.rasterRegion(id,{...area,width:area.width+1})).toThrow();
});

it('streams merged sparse layers past the first 16 dirty children without full layer reads',async()=>{
 const width=1103,height=801,doc=new CoreDocument({width,height}),ids=[doc.defaultRasterLayerId];
 for(let i=1;i<20;i++){
  const add=doc.begin('layer');ids.push(add.addRasterLayerAbove(ids[i-1]!));add.commit();
 }
 for(const id of ids)ink(doc,id,1,1,0,0);
 const stamps=new Map<string,number>(ids.map((id,i)=>[doc.root.getLayer(id).surface.descriptor.surfaceId,i+1]));
 const batch=vi.fn(async(req:readonly TileReadRequest[])=>req.map(tile=>{
  const pixels=new Uint8Array(128*128*4);
  pixels[3]=stamps.get(tile.surfaceId)!;
  return {...tile,pixels};
 }));
 const fallback=vi.fn(async()=>null);
 const read=fillRasterReader(doc,ids,ids[19]!,false,fallback,batch);
 const active=await read(ids[19]!);
 expect(active![4*(256*width+256)+3]).toBe(20);
 expect(batch).toHaveBeenCalledTimes(1);
 for(let i=0;i<19;i++){
  const ref=await read.boundaryTiles!(ids[i]!);
  expect(ref!.alpha(256*width+256)).toBe(i+1);
  expect(ref!.alpha(256*width+257)).toBe(0);
 }
 expect(batch.mock.calls.map(([group])=>group.length)).toEqual([16,4]);
 expect(fallback).not.toHaveBeenCalled();
 doc.undo();
 await expect(read.boundaryTiles!(ids[0]!)).rejects.toThrow('参照する絵が変わりました');
});
