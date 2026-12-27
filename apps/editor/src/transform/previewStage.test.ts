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
