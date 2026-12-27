import {afterEach,expect,it,vi} from 'vitest';
import {CoreDocument} from '@illustro/core';
import type {TileReadRequest} from '../gpuReadback';
import {prepareTransformStage} from './previewStage';

afterEach(()=>vi.unstubAllGlobals());

it('reuses only detached unchanged neighbours and reads pending brush tiles from the renderer',async()=>{
  const painted:number[]=[];
  class Element {
    dataset={};style={};isConnected=false;parentElement:Element|null=null;
    addEventListener(){}
    append(child:Element){child.parentElement=this;}
    remove(){this.parentElement=null;}
    getContext(){return {putImageData:(image:ImageData)=>painted.push(image.data[3]!)};}
  }
  vi.stubGlobal('document',{createElement:()=>new Element()});
  vi.stubGlobal('ImageData',class {constructor(readonly data:Uint8ClampedArray){}});
  const doc=new CoreDocument({width:128,height:128}),bottom=doc.defaultRasterLayerId;
  const active=doc.addRasterLayerAbove(bottom).layerId,top=doc.addRasterLayerAbove(active).layerId;
  const base=doc.begin('base');
  base.setPixel(bottom,0,0,[10,20,30,201]);base.commit();
  const ink=doc.begin('ink');
  ink.recordRasterOperation(top,{kind:'brush.stroke',schemaVersion:1,parameters:{}},[
    {tileX:0,tileY:0,bounds:{x0:0,y0:0,x1:1,y1:1},workUnits:1,commandIndices:[0]}
  ]);
  ink.commit();
  const surface=(id:typeof active)=>doc.root.getLayer(id).surface.descriptor.surfaceId;
  const tiles=new Map([bottom,top].map(id=>[id,{surfaceKey:surface(id),key:'0,0'}]));
  const readTiles=vi.fn(async(batch:readonly TileReadRequest[])=>batch.map(item=>({...item,pixels:new Uint8Array(128*128*4).fill(20)})));
  const host={remote:true,backend:{tiles,readTiles},drain:vi.fn(async()=>{}),inspect:vi.fn(async()=>{})};
  const prepare=()=>prepareTransformStage(doc,active,undefined,host,()=>true);
  (await prepare()).release();
  expect(painted).toEqual([201,20]);
  expect(readTiles).toHaveBeenCalledWith([{surfaceId:surface(top),key:'0,0'}],false);
  expect(host.inspect).not.toHaveBeenCalled();
  const moved=doc.begin('move');moved.setPixel(active,20,50,[15,40,35,255]);moved.commit();
  (await prepare()).release();
  expect(host.drain).toHaveBeenCalledTimes(1);
  const altered=doc.begin('edit');altered.setLayerOpacity(bottom,.5);altered.commit();
  (await prepare()).release();
  expect(painted).toEqual([201,20,101]);
  expect(readTiles).toHaveBeenCalledTimes(1);
  await expect(prepareTransformStage(doc,active,undefined,host,()=>false)).rejects.toThrow(/対象/);
});

it('preserves native resolution and the document origin of a sparse upper plane',async()=>{
  const sheets:Element[]=[],points:number[][]=[];
  class Element {
    width=0;height=0;dataset={};style={};isConnected=false;parentElement:Element|null=null;
    addEventListener(){}
    append(child:Element){child.parentElement=this;}
    remove(){this.parentElement=null;}
    getContext(){return {putImageData:(_:ImageData,x:number,y:number)=>points.push([x,y])};}
  }
  vi.stubGlobal('document',{createElement:(tag:string)=>{
    const el=new Element();if(tag==='canvas')sheets.push(el);return el;
  }});
  vi.stubGlobal('ImageData',class {constructor(readonly data:Uint8ClampedArray){}});
  const doc=new CoreDocument({width:3000,height:3000}),edit=doc.defaultRasterLayerId;
  const upper=doc.addRasterLayerAbove(edit).layerId;
  const tx=doc.begin('one dot');tx.setPixel(upper,1041,822,[20,25,170,255]);tx.commit();
  const host={remote:true,backend:{tiles:new Map(),readTiles:vi.fn()},drain:vi.fn(),inspect:vi.fn()};
  const stage=await prepareTransformStage(doc,edit,undefined,host,()=>true);
  expect(sheets[0]?.width).toBe(260);
  expect(sheets[0]?.height).toBe(260);
  expect(sheets[0]?.style).toMatchObject({left:'1022px',top:'766px',width:'260px',height:'260px'});
  expect(points).toContainEqual([2,2]);
  expect(host.drain).not.toHaveBeenCalled();
  stage.release();
});

it('keeps clipped siblings above a moving layer without repainting their shared base',async()=>{
  const painted:number[][]=[];
  class Element {
    dataset={};style={};isConnected=false;parentElement:Element|null=null;
    addEventListener(){}
    append(child:Element){child.parentElement=this;}
    remove(){this.parentElement=null;}
    getContext(){return {putImageData:(image:ImageData)=>painted.push([...image.data.subarray(0,12)])};}
  }
  vi.stubGlobal('document',{createElement:()=>new Element()});
  vi.stubGlobal('ImageData',class {constructor(readonly data:Uint8ClampedArray){}});
  const doc=new CoreDocument({width:128,height:128}),base=doc.defaultRasterLayerId;
  const edit=doc.addRasterLayerAbove(base).layerId,upper=doc.addRasterLayerAbove(edit).layerId;
  const seed=doc.begin('base and sibling');
  seed.setPixel(base,0,0,[220,0,0,128]);
  seed.setPixel(base,1,0,[220,0,0,255]);
  seed.setPixel(upper,0,0,[0,172,80,255]);
  seed.setPixel(upper,2,0,[0,192,80,255]);
  seed.setLayerClipping(edit,true);seed.commit();
  const clip=doc.begin('same clip source');clip.setLayerClipping(upper,true);clip.commit();
  expect(doc.root.clippingSource(upper)?.id).toBe(base);
  const host={remote:true,backend:{tiles:new Map(),readTiles:vi.fn()},drain:vi.fn(),inspect:vi.fn()};
  const prepare=()=>prepareTransformStage(doc,edit,undefined,host,()=>true);
  (await prepare()).release();
  expect(painted).toHaveLength(3); // lower plane, moving clip, stationary upper plane
  expect(painted.at(-1)).toEqual([0,172,80,128,0,0,0,0,0,0,0,0]);
  (await prepare()).release();
  expect(painted).toHaveLength(3);
  const faded=doc.begin('lower source changed');faded.setLayerOpacity(base,.5);faded.commit();
  (await prepare()).release();
  expect(painted.at(-1)).toEqual([0,172,80,64,0,0,0,0,0,0,0,0]);
  const hidden=doc.begin('hide source');hidden.setLayerVisibility(base,false);hidden.commit();
  (await prepare()).release();
  expect(painted.at(-1)).toEqual(Array(12).fill(0));
  expect(host.drain).not.toHaveBeenCalled();
});

it('retains visible clipping order and reuses each detached sheet within a bounded fallback budget',async()=>{
  const painted:number[]=[];
  class Element {
    dataset={};style={};isConnected=false;parentElement:Element|null=null;
    addEventListener(){}
    append(child:Element){child.parentElement=this;}
    remove(){this.parentElement=null;}
    getContext(){return {putImageData:(image:ImageData)=>{if(image.data[3])painted.push(image.data[3]);},drawImage(){}};}
  }
  vi.stubGlobal('document',{createElement:()=>new Element()});
  vi.stubGlobal('ImageData',class {constructor(readonly data:Uint8ClampedArray){}});
  const doc=new CoreDocument({width:3001,height:3003}),id=doc.defaultRasterLayerId;
  const parent=doc.begin('parent opacity');parent.setLayerOpacity(id,.63);parent.commit();
  let prev=id;
  for(let k=0;k<7;k++){
    const next=doc.addRasterLayerAbove(prev).layerId;
    const ink=doc.begin('follower '+k);
    ink.setPixel(next,0,0,[60,80,100,50+k]);
    if(k===2)ink.setLayerVisibility(next,false);
    if(k===4)ink.setLayerOpacity(next,0);
    ink.setLayerClipping(next,true);
    ink.commit();prev=next;
  }
  const host={remote:true,backend:{tiles:new Map(),readTiles:vi.fn()},drain:vi.fn(),inspect:vi.fn()};
  const prepare=()=>prepareTransformStage(doc,id,undefined,host,()=>true);
  const first=await prepare();
  const {followers,opacity,steps}=first.motion;
  expect(opacity).toBe(.63);
  expect(painted).toEqual([50,51,53,55,56]);
  expect(followers).toHaveLength(5);
  expect(followers.reduce((bytes,canvas)=>bytes+canvas.width*canvas.height*4,0)).toBeLessThanOrEqual(32*1024*1024);
  expect(steps[1]).toBe(2);
  first.release();
  const second=await prepare();
  expect(second.motion.followers[0]).toBe(followers[0]);
  expect(painted).toHaveLength(5);
  second.release();
  const edit=doc.begin('changed child');
  edit.setPixel(prev,0,0,[80,90,100,127]);edit.commit();
  (await prepare()).release();
  expect(painted).toEqual([50,51,53,55,56,127]);
});

it('installs a stationary GPU plane once and closes it when a different operation overtakes the capture',async()=>{
  const transferred=vi.fn(),close=vi.fn();
  class Element{
    dataset={};style={};isConnected=false;parentElement:Element|null=null;
    addEventListener(){}
    append(child:Element){child.parentElement=this;}
    remove(){this.parentElement=null;}
    getContext(type:string){
      if(type!=='bitmaprenderer')throw Error('unexpected raster copy');
      return {transferFromImageBitmap:transferred};
    }
  }
  vi.stubGlobal('document',{createElement:()=>new Element()});
  const doc=new CoreDocument({width:3000,height:3000}),active=doc.defaultRasterLayerId;
  const top=doc.addRasterLayerAbove(active).layerId;
  const ink=doc.begin('ink');
  ink.recordRasterOperation(top,{kind:'brush.stroke',schemaVersion:1,parameters:{}},[
    {tileX:2,tileY:2,bounds:{x0:0,y0:0,x1:1,y1:1},workUnits:1,commandIndices:[0]}
  ]);
  ink.commit();
  const surfaceKey=doc.root.getLayer(top).surface.descriptor.surfaceId;
  const tiles=new Map(['4,4','5,4','4,5','5,5'].map(key=>[key,{surfaceKey,key}]));
  let valid=true;
  const snap={bitmap:{width:260,height:260,close},x:510,y:510};
  const captureStack=vi.fn(async()=>snap);
  const host={captureStack,remote:true,backend:{tiles,readTiles:vi.fn()},drain:vi.fn(),inspect:vi.fn()};
  const prepare=()=>prepareTransformStage(doc,active,undefined,host,()=>valid);
  captureStack.mockImplementationOnce(async()=>{valid=false;return snap;});
  await expect(prepare()).rejects.toThrow(/対象/);
  expect(close).toHaveBeenCalledTimes(1);
  expect(transferred).not.toHaveBeenCalled();
  valid=true;
  (await prepare()).release();
  (await prepare()).release();
  expect(captureStack).toHaveBeenCalledTimes(2);
  expect(host.drain).not.toHaveBeenCalled();
  expect(transferred).toHaveBeenCalledTimes(1);
  expect(close).toHaveBeenCalledTimes(2);
  expect(host.backend.readTiles).not.toHaveBeenCalled();
});

// A delayed earlier fence must not reorder the upper plane. Work switches
// also have to drain both reads before handing the surfaces to another work.
it('overlaps at most two remote batches and installs them strictly in surface order',async()=>{
  const painted:number[]=[];
  class Element{
    dataset={};style={};isConnected=false;
    addEventListener(){}
    append(){}
    remove(){}
    getContext(){return {putImageData:(_image:ImageData,x:number)=>painted.push(x)};}
  }
  vi.stubGlobal('document',{createElement:()=>new Element()});
  vi.stubGlobal('ImageData',class{constructor(readonly data:Uint8ClampedArray){}});
  const doc=new CoreDocument({width:1152,height:640}),active=doc.defaultRasterLayerId;
  const top=doc.addRasterLayerAbove(active).layerId;
  const ink=doc.begin('ink');
  ink.recordRasterOperation(top,{kind:'brush.stroke',schemaVersion:1,parameters:{}},[
    {tileX:0,tileY:0,bounds:{x0:0,y0:0,x1:1,y1:1},workUnits:1,commandIndices:[0]}
  ]);
  ink.commit();
  const surfaceKey=doc.root.getLayer(top).surface.descriptor.surfaceId;
  const tiles=new Map(Array.from({length:35},(_,i)=>[String(i),{surfaceKey,key:(i%9)+','+Math.floor(i/9)}] as const));
  const gates:(()=>void)[]=[];
  const readTiles=vi.fn(async(batch:readonly TileReadRequest[])=>{
    if(batch.length>16)throw Error('Unbounded read');
    await new Promise<void>(resolve=>gates.push(resolve));
    return batch.map(item=>({...item,pixels:new Uint8Array(128*128*4)}));
  });
  const host={remote:true,backend:{tiles,readTiles},drain:vi.fn(async()=>{}),inspect:vi.fn(async()=>{})};
  const stage=prepareTransformStage(doc,active,undefined,host,()=>true);
  await vi.waitFor(()=>expect(gates.length).toBe(2));
  gates[1]!();
  await Promise.resolve();
  expect(painted).toEqual([]);
  gates[0]!();
  await vi.waitFor(()=>expect(gates.length).toBe(3));
  gates[2]!();
  (await stage).release();
  expect(painted).toEqual(Array.from({length:35},(_,i)=>i%9*128));
});

it('skips a hidden remote tile but reads it for one translucent pixel or reduced opacity',async()=>{
  const painted:number[]=[];
  class Element{
    style={};dataset={};isConnected=false;
    addEventListener(){}
    append(){}
    remove(){}
    getContext(){return {putImageData:(image:ImageData)=>painted.push(image.data.at(-1)!)};}
  }
  vi.stubGlobal('document',{createElement:()=>new Element()});
  vi.stubGlobal('ImageData',class{constructor(readonly data:Uint8ClampedArray){}});
  const doc=new CoreDocument({width:128,height:128}),ink=doc.defaultRasterLayerId;
  const cover=doc.addRasterLayerAbove(ink).layerId,moving=doc.addRasterLayerAbove(cover).layerId;
  const stroke=doc.begin('under');
  stroke.recordRasterOperation(ink,{kind:'brush.stroke',schemaVersion:1,parameters:{}},[
    {tileX:0,tileY:0,bounds:{x0:0,y0:0,x1:128,y1:128},workUnits:1,commandIndices:[0]}
  ]);
  stroke.commit();
  const overlay=new Uint8Array(128*128*4).fill(255);
  overlay[152]=134;
  const edit=(alpha:number)=>{
    overlay[overlay.length-1]=alpha;
    const tx=doc.begin('cover');tx.replaceLayerRaster(cover,overlay);tx.commit();
  };
  const surfaceKey=doc.root.getLayer(ink).surface.descriptor.surfaceId;
  const tiles=new Map([['ink',{surfaceKey,key:'0,0'}]]);
  const readTiles=vi.fn(async(batch:readonly TileReadRequest[])=>batch.map(t=>({...t,pixels:new Uint8Array(128*128*4)})));
  const host={remote:true,backend:{tiles,readTiles},drain:vi.fn(async()=>{}),inspect:vi.fn(async()=>{})};
  const run=async()=>{(await prepareTransformStage(doc,moving,undefined,host,()=>true)).release();};
  edit(255);await run();expect(readTiles).not.toHaveBeenCalled();
  edit(254);await run();expect(readTiles).toHaveBeenCalledTimes(1);
  edit(255);
  const faded=doc.begin('faded');faded.setLayerOpacity(cover,.5);faded.commit();
  await run();expect(readTiles).toHaveBeenCalledTimes(2);
  expect(painted).toEqual([255,254,128]);
});
