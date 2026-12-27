import {expect,it} from 'vitest';
import {CoreDocument} from '@illustro/core';
import {alphaBounds} from './quadrilateral';
import {initialTransform,transformRaster} from './geometry';
import {captureLayoutRasters,resolvedLayoutBounds,localLayoutTransform} from './layoutRaster';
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
  expect(captured.pixels(id).slice(-4)).toEqual(Uint8Array.of(1,2,3,17));
});
