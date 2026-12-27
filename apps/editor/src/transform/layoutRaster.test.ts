import {expect,it} from 'vitest';
import {CoreDocument} from '@illustro/core';
import {alphaBounds} from './quadrilateral';
import {initialTransform,transformRaster} from './geometry';
import {captureLayoutRasters,resolvedLayoutBounds,localLayoutTransform,resolvedLayoutTransform} from './layoutRaster';
import {resolvedLayerRegion} from '../selection/tileCapture';
import type {BrushSurface} from '../brushSurface';

it('reads exact layout bounds by revision and replaces the full layer from small outputs',async()=>{
  const width=537,height=293,doc=new CoreDocument({width,height}),id=doc.defaultRasterLayerId;
  const b=doc.addRasterLayerAbove(id).layerId;
  const seed=new Uint8Array(width*height*4);
  for(let y=217;y<height;y++)for(let x=446;x<width;x++)
    seed.set([x%251,y%255,x%128,(x*81+y*19)%256],(y*width+x)*4);
  seed.set([64,11,17,0]);
  const tx=doc.begin('input');
  tx.replaceLayerRaster(id,seed);tx.commit();
  const before=doc.head,outline=resolvedLayoutBounds(doc,id,before)!;
  expect(outline).toEqual(alphaBounds(seed,width,height));
  const capture=await captureLayoutRasters(doc,before,{} as BrushSurface,new Set([id,b]));
  expect(capture.bounds.get(b)).toBeNull();
  expect(capture.bounds.get(id)).toEqual(outline);
  const crop=await resolvedLayerRegion(doc,id,outline,()=>true);
  const compact=new Uint8Array(crop!.buffer);
  for(const [angle,dx,dy,sx,sy] of [
    [0,-55,0,1,1],[0,-253.75,-210.5,1,1],[0,-561,0,1,1],
    [90,-30,-10,1,1],[23.5,-151,-200,-.91,1.255],[11,6,.25,1.4,1.4]
  ] as const){
    const t={...initialTransform,angle,dx,dy,sx,sy,cx:449,cy:248.5};
    const expected=transformRaster(seed,width,height,t);
    const region=localLayoutTransform(compact,width,height,outline,t)!;
    expect(region).toBeDefined();
    const move=doc.begin('compact placement');
    move.placeRasterLayers([{id,pixels:region,editable:null,mask:null}]);move.commit();
    expect(doc.readBaseRasterPixels(id).every((v,i)=>v===expected[i])).toBe(true);
    expect(resolvedLayoutBounds(doc,id,doc.head)).toEqual(alphaBounds(new Uint8Array(expected.buffer),width,height));
    doc.undo();expect(doc.head).toBe(before);
    expect(doc.readPixel(id,0,0)).toEqual([64,11,17,0]);
  }
  const group=doc.begin('compact group');
  const settings={...initialTransform,dx:-257,dy:-128};
  const region=localLayoutTransform(compact,width,height,outline,settings)!;
  group.replaceLayerDeformationsBatch([id,b].map(layer=>({id:layer,pixels:region,deformation:{
    version:1,sourceRevision:before,sourceLayerId:id,mode:'affine',bounds:outline,
    affine:{dx:-257,dy:-128,sx:1,sy:1,cx:0,cy:0,angle:0,shear:0},
    interpolation:'bilinear',selection:null,linkedMask:false
  }})));
  group.commit();
  const snapshot=doc.capturePersistenceSnapshot();
  const reopened=CoreDocument.restore({snapshot,blockPayloads:doc.persistenceBlockPayloads(snapshot)});
  const moved=transformRaster(seed,width,height,settings);
  for(const key of [id,b])expect(reopened.readBaseRasterPixels(key).every((v,i)=>v===moved[i])).toBe(true);
  reopened.undo();expect(reopened.readPixel(id,0,0)).toEqual([64,11,17,0]);
  expect(reopened.readPixel(b,0,0)).toEqual([0,0,0,0]);
});

it('reads live sparse strokes from the renderer, ignoring out-of-document tile padding',async()=>{
  const doc=new CoreDocument({width:1027,height:1027}),id=doc.defaultRasterLayerId;
  const tx=doc.begin('stroke');tx.recordRasterOperation(id,{kind:'brush.stroke',schemaVersion:1,parameters:{}},[
    {tileX:4,tileY:4,bounds:{x0:0,y0:0,x1:3,y1:3},commandIndices:[0],workUnits:1}
  ]);
  tx.commit();
  expect(()=>resolvedLayoutBounds(doc,id,doc.head)).toThrow();
  const pixels=new Uint8Array(128*128*4);pixels.set([1,2,3,17],(2*128+2)*4);pixels[pixels.length-1]=255;
  const view={captureDocumentLayerTiles:async()=>new Map([[id,{x:0,y:0,width:1027,height:1027,tileSize:128,tiles:[{key:'8,8',pixels}]}]])};
  const captured=await captureLayoutRasters(doc,doc.head,view as unknown as BrushSurface,new Set([id]));
  expect(captured.bounds.get(id)).toEqual({x:1026,y:1026,width:1,height:1});
  expect((await captured.pixels(id)).slice(-4)).toEqual(Uint8Array.of(1,2,3,17));
});

it('skips covered live snap tiles, respects erased edges, and overlays exact live bytes on demand',async()=>{
  const width=519,height=387,doc=new CoreDocument({width,height});
  const a=doc.defaultRasterLayerId,base=doc.begin('base'),b=base.addRasterLayerAbove(a);
  base.setPixel(a,0,0,[11,12,13,255]);
  base.setPixel(a,129,64,[7,8,9,147]);
  base.setPixel(a,255,50,[17,18,19,0]);
  base.setPixel(b,0,0,[0,0,0,255]);
  base.setPixel(b,518,386,[5,6,7,99]);base.commit();
  const stroke=doc.begin('strokes');
  const params={kind:'brush.stroke',schemaVersion:1,parameters:{}} as const;
  const hint=(tileX:number,tileY:number,x0:number,y0:number)=>({
    tileX,tileY,bounds:{x0,y0,x1:x0+1,y1:y0+1},commandIndices:[0],workUnits:1
  });
  stroke.recordRasterOperation(a,params,[hint(0,0,0,0),hint(2,1,6,130)]);
  stroke.recordRasterOperation(b,params,[hint(1,0,4,128)]);
  stroke.commit();
  const first=doc.root.getLayer(a).surface.descriptor.surfaceId;
  const calls:string[][]=[];
  const view={readFillTiles:async(req:{surfaceId:string;key:string}[])=>{
    calls.push(req.map(r=>r.key));
    return req.map(r=>{
      expect(r.surfaceId).toBe(first);
      const pixels=new Uint8Array(128*128*4);
      if(r.key==='4,3'){
        pixels.set([14,15,16,128],(128*2+6)*4);
        pixels.fill(255,128*3*4);
      }
      return {...r,pixels};
    });
  }} as unknown as BrushSurface;
  const result=await captureLayoutRasters(doc,doc.head,view,new Set([a,b]),new Set([a]));
  expect(calls).toEqual([['0,0','4,3']]);
  expect(result.bounds.get(a)).toEqual({x:129,y:64,width:390,height:323});
  expect(result.bounds.get(b)).toEqual({x:0,y:0,width,height});
  await expect(result.pixels(b)).rejects.toThrow();
  const expected=doc.readBaseRasterPixels(a);
  expected.fill(0,0,4);expected.set([14,15,16,128],expected.length-4);
  expect((await result.pixels(a)).every((v,i)=>v===expected[i])).toBe(true);
  const snap=await captureLayoutRasters(doc,doc.head,view,new Set([a,b]),null);
  expect(snap.bounds).toEqual(result.bounds);
  expect(calls).toHaveLength(2);
});

it('batches changed tiles across layers within the 1 MiB port limit',async()=>{
  const width=305,height=233,doc=new CoreDocument({width,height}),seed=doc.begin('layers');
  const ids=Array.from({length:17},()=>seed.addRasterLayerAbove(doc.defaultRasterLayerId));
  seed.commit();
  const tx=doc.begin('concurrent edits');
  for(const id of ids)tx.recordRasterOperation(id,{kind:'brush.stroke',schemaVersion:1,parameters:{}},[
    {tileX:0,tileY:0,bounds:{x0:1,y0:1,x1:19,y1:2},commandIndices:[0],workUnits:1}
  ]);
  tx.commit();
  const calls:number[]=[];
  const layers=ids.map(id=>doc.root.getLayer(id).surface.descriptor.surfaceId);
  const view={readFillTiles:async(req:{surfaceId:string;key:string}[])=>{
    calls.push(req.length);
    return req.map(r=>{
      const pixels=new Uint8Array(128*128*4);
      const i=layers.findIndex(id=>id===r.surfaceId)+1;
      pixels.set([i,0,1,99],(128+i)*4);return {...r,pixels};
    });
  }} as unknown as BrushSurface;
  const result=await captureLayoutRasters(doc,doc.head,view,new Set(ids));
  expect(calls).toEqual([16,1]);
  for(const [i,id] of ids.entries()){
    expect(result.bounds.get(id)).toEqual({x:i+1,y:1,width:1,height:1});
    expect((await result.pixels(id))[(width+i+1)*4]).toBe(i+1);
  }
});

it('falls back on unsupported tile reads and refuses a revision change during capture',async()=>{
  const width=233,height=178,doc=new CoreDocument({width,height}),id=doc.defaultRasterLayerId;
  const tx=doc.begin('draw');
  tx.recordRasterOperation(id,{kind:'brush.stroke',schemaVersion:1,parameters:{}},[
    {tileX:0,tileY:0,bounds:{x0:0,y0:0,x1:1,y1:1},commandIndices:[0],workUnits:1}
  ]);
  tx.commit();
  const rgba=new Uint8Array(width*height*4);rgba[3]=255;
  const view={readFillTiles:async()=>null,captureDocumentLayers:async()=>new Map([[id,rgba]])};
  const result=await captureLayoutRasters(doc,doc.head,view as unknown as BrushSurface,new Set([id]));
  expect(result.bounds.get(id)).toEqual({x:0,y:0,width:1,height:1});
  expect(await result.pixels(id)).toBe(rgba);
  const stale={...view,readFillTiles:async()=>{doc.undo();return null;}};
  await expect(captureLayoutRasters(doc,doc.head,stale as unknown as BrushSurface,new Set([id]))).rejects.toThrow('変更');
});

it('moves resolved blocks and resamples medium originals exactly, including clipping and hidden RGB',async()=>{
  const width=709,height=641,doc=new CoreDocument({width,height}),id=doc.defaultRasterLayerId;
  const raw=new Uint8Array(width*height*4);
  for(let y=264;y<555;y++)for(let x=315;x<603;x++){
    raw.set([x%251,y%255,x%128,(x*51+y*57)%256],(y*width+x)*4);
  }
  raw.set([75,12,11,0],(width-1)*4);
  const tx=doc.begin('source');tx.replaceLayerRaster(id,raw);tx.commit();
  const source=doc.head,bounds=resolvedLayoutBounds(doc,id,source)!;
  for(const [interpolation,dx,dy,angle] of [
    ['nearest',-10,5,0],['area',97,79,0],['bilinear',-377,-279,0],['bilinear',-693,2,0],
    ['bilinear',-5.5,-151.25,0],['bilinear',-37.25,-102.75,4.5]
  ] as const){
    const settings={...initialTransform,interpolation,dx,dy,angle,cx:457,cy:408.5};
    const expected=transformRaster(raw,width,height,settings);
    const output=await resolvedLayoutTransform(doc,id,source,source===doc.head?bounds:undefined,settings,()=>{});
    expect(output).toBeDefined();
    if(interpolation!=='bilinear')expect('blocks' in output!).toBe(true);
    const commit=doc.begin('replace from original');
    commit.placeRasterLayers([{id,pixels:output!,editable:null,mask:null}]);commit.commit();
    expect(doc.readBaseRasterPixels(id).every((v,i)=>v===expected[i])).toBe(true);
  }
});

it('avoids re-sampling only an apparent visible portion of a previously clipped source',async()=>{
  const width=749,height=289,doc=new CoreDocument({width,height}),id=doc.defaultRasterLayerId;
  const init=doc.begin('source');
  init.setPixel(id,9,8,[220,213,114,203]);
  init.setPixel(id,735,270,[8,19,202,251]);init.commit();
  const source=doc.head,t={...initialTransform,dx:76,dy:-2};
  const first=await resolvedLayoutTransform(doc,id,source,undefined,t,()=>{});
  const commit=doc.begin('clip');
  commit.placeRasterLayers([{id,pixels:first!,editable:null,mask:null}]);commit.commit();
  expect(resolvedLayoutBounds(doc,id,doc.head)).toEqual({x:85,y:6,width:1,height:1});
  const again=await resolvedLayoutTransform(doc,id,source,undefined,{...t,dx:1},()=>{});
  const second=doc.begin('recover');
  second.placeRasterLayers([{id,pixels:again!,editable:null,mask:null}]);second.commit();
  expect(doc.readPixel(id,736,268)).toEqual([8,19,202,251]);
  expect(doc.readPixel(id,10,6)).toEqual([220,213,114,203]);
});
