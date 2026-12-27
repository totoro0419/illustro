import {describe,it,expect,vi} from 'vitest';
import {CoreDocument} from '@illustro/core';
import {readRasterRegion,resolvedLayerRegion,captureSelectedLayerTiles,captureLayerRegion,tileHasPixelData,type InspectableDrawingRenderer} from './tileCapture';

function fakeRenderer(tiles:readonly [string,string,number][]=[],bad=false){
 const inventory=new Map(tiles.map(([surfaceKey,key])=>[surfaceKey+'\\0'+key,{surfaceKey,key}]));
 const readTiles=vi.fn(async (requests:readonly {surfaceId:string;key:string}[])=>
  requests.map(request=>{
   const pixels=new Uint8Array(128*128*4);
   const found=tiles.find(([surface,key])=>surface===request.surfaceId&&key===request.key);
   if(found)pixels[0]=found[2];
   return {...request,pixels};
  }));
 const renderer={
  drain:vi.fn(async()=>{}),
  inspect:vi.fn(async()=>{}),
  backend:{tiles:inventory,readTiles}
 };
 return {renderer:renderer as InspectableDrawingRenderer,readTiles};
}
describe('C06-002 bounded GPU inventory capture',()=>{
 it('collects only actual nonzero layer tiles and never allocates a full-frame buffer',async()=>{
  const {renderer,readTiles}=fakeRenderer([['L','0,0',255],['OTHER','1,2',110],['L','2,1',0]]);
  const result=await captureSelectedLayerTiles(renderer,'L',4000,4000,()=>true);
  expect(result.map(t=>t.key)).toEqual(['0,0']);
  expect(result[0]?.pixels.length).toBe(128*128*4);
  expect(readTiles).toHaveBeenCalledTimes(1);
  expect(readTiles.mock.calls[0]?.[0]?.length).toBe(2);
  expect(renderer.inspect).toHaveBeenCalledTimes(1);
 });
 it('uses the worker drain inventory rather than a stale UI list or a second reply',async()=>{
  const {renderer}=fakeRenderer([['L','2,3',70]]);
  renderer.remote=true;
  const inventory=renderer.backend.tiles;
  renderer.backend.tiles=new Map();
  renderer.drain=vi.fn(async()=>{renderer.backend.tiles=inventory;});
  const tiles=await captureSelectedLayerTiles(renderer,'L',3000,3000,()=>true);
  expect(renderer.drain).toHaveBeenCalledWith(false);
  expect(renderer.inspect).not.toHaveBeenCalled();
  expect(tiles[0]?.pixels[0]).toBe(70);
 });
 it('detects transparent RGB and unaligned tile buffers without changing pixel data',()=>{
  const empty=new Uint8Array(128*128*4);
  expect(tileHasPixelData(empty)).toBe(false);
  empty[3]=0;empty[2]=7;
  expect(tileHasPixelData(empty)).toBe(true);
  expect(empty[2]).toBe(7);
  const unaligned=new Uint8Array(new ArrayBuffer(empty.length+1),1,empty.length);
  expect(tileHasPixelData(unaligned)).toBe(false);
  unaligned[unaligned.length-1]=1;
  expect(tileHasPixelData(unaligned)).toBe(true);
 });
 it('stops without reading if the document changes after inventory refresh',async()=>{
  const {renderer,readTiles}=fakeRenderer([['L','0,0',255]]);
  let valid=true;renderer.inspect=vi.fn(async()=>{valid=false;});
  await expect(captureSelectedLayerTiles(renderer,'L',4000,4000,()=>valid)).rejects.toThrow(/切り替わりました/);
  expect(readTiles).not.toHaveBeenCalled();
 });
 it('keeps 4K captures in 1 MiB batches while preserving occupied tiles',async()=>{
  const tiles:Array<[string,string,number]>=Array.from({length:80},(_,i)=>
   ['L',(i%32)+','+Math.floor(i/32),i%3===0?255:0]);
  const {renderer,readTiles}=fakeRenderer(tiles);
  const result=await captureSelectedLayerTiles(renderer,'L',4000,4000,()=>true);
  expect(readTiles).toHaveBeenCalledTimes(5);
  expect(readTiles.mock.calls.every(([requests])=>requests.length<=16)).toBe(true);
  expect(result.map(tile=>tile.key)).toEqual(
   tiles.filter(([, ,value])=>value!==0).map(([,key])=>key));
 });
 it('copies a tiny selected rectangle without reading unrelated 4K tiles',async()=>{
  const {renderer,readTiles}=fakeRenderer([
   ['L','0,0',75],['L','1,1',180],['L','31,31',255]]);
  const pixels=await captureLayerRegion(renderer,'L',4000,4000,
   {x:128,y:128,width:3,height:2},()=>true);
  expect(pixels).toHaveLength(3*2*4);
  expect(pixels[0]).toBe(180);
  expect(pixels.subarray(1).every(value=>value===0)).toBe(true);
  expect(readTiles).toHaveBeenCalledTimes(1);
  expect(readTiles.mock.calls[0]?.[0]).toEqual([{surfaceId:'L',key:'1,1'}]);
 });
 it('assembles a large clipboard selection across read batches with transparent RGB intact',async()=>{
  const {renderer,readTiles}=fakeRenderer(Array.from({length:23},(_,i)=>['L',i+',0',i+1]));
  const area={x:11,y:0,width:22*128,height:93};
  const pixels=await captureLayerRegion(renderer,'L',3000,3000,area,()=>true);
  expect(readTiles).toHaveBeenCalledTimes(2);
  expect(pixels).toHaveLength(area.width*area.height*4);
  for(let i=1;i<=22;i++){
   const p=4*(128*i-area.x);
   expect([...pixels.subarray(p,p+4)]).toEqual([i+1,0,0,0]);
  }
 });
 it('rejects out-of-canvas region requests before GPU access',async()=>{
  const {renderer,readTiles}=fakeRenderer([['L','0,0',255]]);
  await expect(captureLayerRegion(renderer,'L',4000,4000,
   {x:3999,y:3999,width:2,height:2},()=>true)).rejects.toThrow('範囲');
  expect(renderer.drain).not.toHaveBeenCalled();
  expect(readTiles).not.toHaveBeenCalled();
 });
 it('rejects invalid dimensions before touching the renderer',async()=>{
  const {renderer,readTiles}=fakeRenderer([['L','0,0',255]]);
  await expect(captureSelectedLayerTiles(renderer,'L',NaN,4000,()=>true)).rejects.toThrow('サイズ');
  expect(renderer.drain).not.toHaveBeenCalled();
  expect(readTiles).not.toHaveBeenCalled();
 });
 it('rejects noncanonical coordinates rather than accepting duplicate physical tiles',async()=>{
  const {renderer,readTiles}=fakeRenderer([['L','00,0',255]]);
  await expect(captureSelectedLayerTiles(renderer,'L',4000,4000,()=>true)).rejects.toThrow(/一覧が壊れています/);
  expect(readTiles).not.toHaveBeenCalled();
 });
 it('safely rejects a broken tile inventory',async()=>{
  const {renderer}=fakeRenderer([['L','32,0',255]]);
  await expect(captureSelectedLayerTiles(renderer,'L',4000,4000,()=>true)).rejects.toThrow(/作品の外/);
 });
});

describe('C06-002 empty selected eraser capture safeguards',()=>{
 it('returns no occupied tiles and does not read GPU pixels for an empty layer',async()=>{
  const {renderer,readTiles}=fakeRenderer([]);
  expect(await captureSelectedLayerTiles(renderer,'L',4000,4000,()=>true)).toEqual([]);
  expect(renderer.inspect).toHaveBeenCalledTimes(1);
  expect(readTiles).not.toHaveBeenCalled();
 });
 it('preserves a hidden nonzero RGB channel as an occupied tile',async()=>{
  const {renderer}=fakeRenderer([['L','0,0',175]]);
  const tiles=await captureSelectedLayerTiles(renderer,'L',4000,4000,()=>true);
  expect(tiles).toHaveLength(1);
  expect(tiles[0]!.pixels[0]).toBe(175);
  expect(tiles[0]!.pixels[3]).toBe(0);
 });
});

describe('C06-002 selected eraser GPU no-op preflight',()=>{
 it('skips every GPU read when selection is disjoint from allocated layer tiles',async()=>{
  const {renderer,readTiles}=fakeRenderer([['L','0,0',255],['L','1,1',190],['OTHER','30,30',240]]);
  const alpha=new Uint8Array(4000*4000);
  alpha[3900*4000+3900]=255;
  const result=await captureSelectedLayerTiles(renderer,'L',4000,4000,()=>true,
    undefined,{width:4000,height:4000,alpha});
  expect(result).toEqual([]);
  expect(renderer.inspect).toHaveBeenCalledTimes(1);
  expect(readTiles).not.toHaveBeenCalled();
 });
 it('preserves the full occupied snapshot when any allocated tile touches the selection',async()=>{
  const {renderer,readTiles}=fakeRenderer([['L','0,0',255],['L','1,1',190]]);
  const alpha=new Uint8Array(4000*4000);
  alpha[128*4000+128]=128;
  const result=await captureSelectedLayerTiles(renderer,'L',4000,4000,()=>true,
    undefined,{width:4000,height:4000,alpha});
  expect(result.map(tile=>tile.key)).toEqual(['0,0','1,1']);
  expect(readTiles).toHaveBeenCalledTimes(2);
  expect(readTiles.mock.calls[0]?.[0]).toEqual([{surfaceId:'L',key:'1,1'}]);
  expect(readTiles.mock.calls[1]?.[0]).toEqual([{surfaceId:'L',key:'0,0'}]);
 });
 it('does not read unrelated tiles when selected pixels are empty inside an occupied tile',async()=>{
  const {renderer,readTiles}=fakeRenderer([['L','0,0',255],['L','1,1',190]]);
  const alpha=new Uint8Array(4000*4000);
  alpha[1*4000+1]=255; // Tile 0,0 contains paint at (0,0), not (1,1).
  const result=await captureSelectedLayerTiles(renderer,'L',4000,4000,()=>true,
    undefined,{width:4000,height:4000,alpha});
  expect(result).toEqual([]);
  expect(readTiles).toHaveBeenCalledTimes(1);
  expect(readTiles.mock.calls[0]?.[0]).toEqual([{surfaceId:'L',key:'0,0'}]);
 });
 it('retains transparent RGB in selected pixels and reads other tiles once',async()=>{
  const {renderer,readTiles}=fakeRenderer([['L','0,0',175],['L','1,1',190]]);
  const alpha=new Uint8Array(4000*4000);
  alpha[0]=128;
  const result=await captureSelectedLayerTiles(renderer,'L',4000,4000,()=>true,
    undefined,{width:4000,height:4000,alpha});
  expect(result.map(tile=>tile.key)).toEqual(['0,0','1,1']);
  expect(readTiles).toHaveBeenCalledTimes(2);
  expect(result[0]!.pixels[0]).toBe(175);
 });
 it('rejects invalid eraser masks before inspecting or reading GPU data',async()=>{
  const {renderer,readTiles}=fakeRenderer([['L','0,0',255]]);
  await expect(captureSelectedLayerTiles(renderer,'L',300,300,()=>true,
    undefined,{width:300,height:300,alpha:new Uint8Array(3)}))
    .rejects.toThrow(/選択マスク/);
  expect(renderer.drain).not.toHaveBeenCalled();
  expect(readTiles).not.toHaveBeenCalled();
 });
});

describe('C06-015 clipboard sub-tile occupancy',()=>{
 it('ignores paint outside the copied rectangle even within the same GPU tile',async()=>{
  const {renderer}=fakeRenderer([['L','0,0',255]]);
  const tiles=await captureSelectedLayerTiles(renderer,'L',4000,4000,()=>true,
    {x:127,y:127,width:1,height:1});
  expect(tiles).toEqual([]);
  const pixels=await captureLayerRegion(renderer,'L',4000,4000,
    {x:127,y:127,width:1,height:1},()=>true);
  expect(Array.from(pixels)).toEqual([0,0,0,0]);
 });
 it('retains selected nonzero RGB even when the alpha channel is transparent',async()=>{
  const {renderer}=fakeRenderer([['L','1,1',42]]);
  const pixels=await captureLayerRegion(renderer,'L',4000,4000,
    {x:128,y:128,width:1,height:1},()=>true);
  expect(Array.from(pixels)).toEqual([42,0,0,0]);
 });
});

describe('C06-002 stroke-bounded selected eraser readback',()=>{
 it('reads the affected selected tile first and retains every other painted tile on change',async()=>{
  const {renderer,readTiles}=fakeRenderer([['L','0,0',90],['L','1,1',180]]);
  const alpha=new Uint8Array(4000*4000);
  alpha[0]=255;alpha[128*4000+128]=255;
  const result=await captureSelectedLayerTiles(renderer,'L',4000,4000,()=>true,
    undefined,{width:4000,height:4000,alpha},{x:128,y:128,width:12,height:12});
  expect(result.map(t=>t.key)).toEqual(['0,0','1,1']);
  expect(readTiles.mock.calls.map(([requests])=>requests.map(r=>r.key)))
   .toEqual([['1,1'],['0,0']]);
 });
 it('does not read distant selected paint when the eraser footprint is empty',async()=>{
  const {renderer,readTiles}=fakeRenderer([['L','0,0',90],['L','1,1',180]]);
  const alpha=new Uint8Array(4000*4000);
  alpha[0]=255;alpha[129*4000+129]=255;
  const result=await captureSelectedLayerTiles(renderer,'L',4000,4000,()=>true,
    undefined,{width:4000,height:4000,alpha},{x:129,y:129,width:1,height:1});
  expect(result).toEqual([]);
  expect(readTiles.mock.calls.map(([requests])=>requests.map(r=>r.key)))
   .toEqual([['1,1']]);
 });
 it('rejects an invalid probe area before any GPU access',async()=>{
  const {renderer,readTiles}=fakeRenderer([['L','0,0',90]]);
  const alpha=new Uint8Array(4000*4000);
  await expect(captureSelectedLayerTiles(renderer,'L',4000,4000,()=>true,
    undefined,{width:4000,height:4000,alpha},{x:3999,y:3999,width:2,height:2}))
   .rejects.toThrow('範囲');
  expect(readTiles).not.toHaveBeenCalled();
 });
});

describe('C06-002 lossless baseline reuse',()=>{
 it('reduces a 4K capture from 1024 tiles to one changed tile with identical RGBA',{timeout:30000},async()=>{
  const inventory:Array<[string,string,number]>=Array.from({length:1024},(_,i)=>
   ['L',`${i%32},${Math.floor(i/32)}`,i%254+1]);
  const before=fakeRenderer(inventory),after=fakeRenderer(inventory);
  const expected=await captureSelectedLayerTiles(before.renderer,'L',4000,4000,()=>true);
  // The caller excludes the old brush footprint: tile 1,0 is not reusable.
  const baseline=expected.filter(tile=>tile.key!=='1,0').map(tile=>
   ({key:tile.key,pixels:tile.pixels.slice()}));
  const result=await captureSelectedLayerTiles(after.renderer,'L',4000,4000,()=>true,
   undefined,undefined,undefined,baseline);
  expect(result.map(tile=>tile.key)).toEqual(expected.map(tile=>tile.key));
  expect(result.every((tile,i)=>tile.pixels.every((byte,j)=>byte===expected[i]!.pixels[j]))).toBe(true);
  expect(before.readTiles.mock.calls.flatMap(([items])=>items)).toHaveLength(1024);
  expect(after.readTiles.mock.calls.flatMap(([items])=>items)).toEqual([{surfaceId:'L',key:'1,0'}]);
 });
 it('uses reusable bytes for selected eraser preflight and preserves distant paint',async()=>{
  const {renderer,readTiles}=fakeRenderer([['L','0,0',70],['L','1,1',80]]);
  const alpha=new Uint8Array(4000*4000);alpha[0]=128;
  const pixels=new Uint8Array(128*128*4);pixels[0]=70;
  const result=await captureSelectedLayerTiles(renderer,'L',4000,4000,()=>true,
   undefined,{width:4000,height:4000,alpha},undefined,[{key:'0,0',pixels}]);
  expect(result.map(tile=>tile.key)).toEqual(['0,0','1,1']);
  expect(readTiles.mock.calls.flatMap(([items])=>items)).toEqual([{surfaceId:'L',key:'1,1'}]);
 });
 it('rejects stale reusable-only captures even when there is no asynchronous readback',async()=>{
  const {renderer}=fakeRenderer([['L','0,0',70]]);
  let calls=0;
  const pixels=new Uint8Array(128*128*4);pixels[0]=70;
  await expect(captureSelectedLayerTiles(renderer,'L',4000,4000,()=>++calls<4,
   undefined,undefined,undefined,[{key:'0,0',pixels}])).rejects.toThrow('切り替わりました');
 });
 it('rejects corrupt baseline buffers before touching the renderer',async()=>{
  const {renderer}=fakeRenderer([['L','0,0',70]]);
  await expect(captureSelectedLayerTiles(renderer,'L',4000,4000,()=>true,
   undefined,undefined,undefined,[{key:'0,0',pixels:new Uint8Array(3)}])).rejects.toThrow();
  expect(renderer.drain).not.toHaveBeenCalled();
 });
});

it('reads a resolved crop directly across empty, uniform and irregular edge tiles, never through pending strokes',async()=>{
 const width=537,height=389,doc=new CoreDocument({width,height}),id=doc.defaultRasterLayerId;
 const input=new Uint8Array(width*height*4);
 for(let row=0;row<256;row++)input.fill(77,row*width*4,(row*width+256)*4);
 input.set([51,22,17,0],(width*height-1)*4);
 const tx=doc.begin('seed');tx.replaceLayerRaster(id,input);tx.commit();
 const area={x:87,y:120,width:450,height:269};
 const pixels=await resolvedLayerRegion(doc,id,area,()=>true);
 expect(pixels?.length).toBe(area.width*area.height*4);
 expect(pixels?.every((v,i)=>v===input[(Math.floor(i/(area.width*4))+area.y)*width*4+area.x*4+i%(area.width*4)])).toBe(true);
 await expect(resolvedLayerRegion(doc,id,area,()=>false)).rejects.toThrow('コピー中');
 await expect(resolvedLayerRegion(doc,id,{...area,x:88},()=>true)).rejects.toThrow('範囲');
 const stroke=doc.begin('pending');
 stroke.recordRasterOperation(id,{kind:'brush.stroke',schemaVersion:1,parameters:{}},[
  {tileX:0,tileY:0,bounds:{x0:98,y0:122,x1:99,y1:123},workUnits:1,commandIndices:[0]}
 ]);
 stroke.commit();
 expect(await resolvedLayerRegion(doc,id,area,()=>true)).toBeNull();
});

it('copies a mixed selection directly, ignoring exactly the base pixels replaced by pending tiles',async()=>{
 const width=531,height=294,doc=new CoreDocument({width,height}),id=doc.defaultRasterLayerId;
 const pixels=new Uint8Array(width*height*4).fill(73);
 pixels.set([91,2,3,0],pixels.length-4);
 const tx=doc.begin('seed');
 tx.replaceLayerRaster(id,pixels);tx.commit();
 const stroke=doc.begin('stroke');
 stroke.recordRasterOperation(id,{kind:'brush.stroke',schemaVersion:1,parameters:{}},[
   {tileX:0,tileY:0,bounds:{x0:0,y0:0,x1:256,y1:256},workUnits:1,commandIndices:[0]},
   {tileX:1,tileY:0,bounds:{x0:10,y0:1,x1:11,y1:2},workUnits:1,commandIndices:[0]}
 ]);
 stroke.commit();
 const area={x:23,y:1,width:508,height:293};
 const plan=doc.rasterRegion(id,area)!;
 expect(new Set(plan.missing)).toEqual(new Set(['0,0','1,0','0,1','1,1','2,0']));
 const before=plan.readBase();
 expect(before[0]).toBe(73);
 const {renderer,readTiles}=fakeRenderer([[plan.surfaceId,'1,1',41]]);
 const result=await readRasterRegion(renderer,plan,area,()=>true);
 expect(readTiles).toHaveBeenCalledOnce();
 const expected=before.slice();
 for(let y=0;y<area.height;y++)for(let x=0;x<area.width;x++){
   const dx=x+area.x,dy=y+area.y;
   if(dx<256&&dy<256||dx<384&&dy<128)expected.fill(0,(y*area.width+x)*4,(y*area.width+x+1)*4);
 }
 // One of four children in the second parent came from the GPU.
 // Its base pixels must never be copied and immediately overwritten.
 const steps=plan.readUnchanged();
 let part=steps.next();
 while(!part.done)part=steps.next();
 expect(part.value.every((v,i)=>v===expected[i])).toBe(true);
 expected[((128-area.y)*area.width+128-area.x)*4]=41;
 expect(result.every((v,i)=>v===expected[i])).toBe(true);
 expect(before[0]).toBe(73);
 expect(result.slice(-4)).toEqual(new Uint8Array([91,2,3,0]));
});

it('stops a multi-block selection read when the document changes between slices',async()=>{
 const size=1280,doc=new CoreDocument({width:size,height:size}),id=doc.defaultRasterLayerId;
 const tx=doc.begin('page');
 tx.replaceLayerRaster(id,new Uint8Array(size*size*4).fill(42));tx.commit();
 const area={x:0,y:0,width:size,height:size};
 let checks=0,time=0;
 const clock=vi.spyOn(performance,'now').mockImplementation(()=>time+=10);
 try{
  await expect(resolvedLayerRegion(doc,id,area,()=>++checks===1)).rejects.toThrow('コピー中');
 }finally{clock.mockRestore();}
});

it('overlaps at most two remote reads with a sliced copy and drains both before rejecting a stale image',async()=>{
 const area={x:0,y:0,width:128*33,height:1};
 const {renderer,readTiles}=fakeRenderer();
 renderer.remote=true;
 let valid=true,time=0;
 const events:string[]=[];
 renderer.drain=async()=>{events.push('ready');};
 renderer.backend.readTiles=async requests=>{
  events.push('read');
  return readTiles(requests);
 };
 const doc=new CoreDocument({width:area.width,height:area.height});
 const plan={
  ...doc.rasterRegion(doc.defaultRasterLayerId,area)!,
  missing:Array.from({length:33},(_,i)=>i+',0'),
  readBase:()=>{throw Error('unnecessary read');},
  *readUnchanged(){
   yield;
   events.push('stale');
   valid=false;
   return new Uint8Array(area.width*4);
  }
 };
 const clock=vi.spyOn(performance,'now').mockImplementation(()=>time+=4);
 try{
  await expect(readRasterRegion(renderer,plan,area,()=>valid)).rejects.toThrow('コピー中');
  expect(events).toEqual(['ready','read','read','stale']);
  expect(readTiles.mock.calls.map(([batch])=>batch.length)).toEqual([16,16]);
 }finally{clock.mockRestore();}
});
