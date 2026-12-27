import {afterEach,expect,it,vi} from 'vitest';
import {CoreDocument} from '@illustro/core';
import type {ArtworkAccess} from '../artworkAccess';
import type {SelectionWorkbench} from '../selection/panel';
import {deferredPose,restoreAffinePose} from './history';
import {transformSources} from './sources';
import type {TransformJob} from './worker';

afterEach(()=>{vi.unstubAllGlobals();vi.resetModules();});

it('replays a duplicate outline from the original without feathering copied pixels twice',async()=>{
  // Deliver the small jobs to the actual worker, including its mask handling.
  const scope={onmessage:null as ((event:{data:TransformJob})=>void)|null,postMessage:(_data:unknown)=>{}};
  vi.stubGlobal('self',scope);
  await import('./worker');
  vi.stubGlobal('Worker',class{
    onmessage!: (event:{data:unknown})=>void;
    postMessage(data:TransformJob){
      scope.postMessage=result=>this.onmessage({data:result});
      scope.onmessage!({data});
    }
    terminate(){}
  });
  const width=8,height=8,doc=new CoreDocument({width,height}),id=doc.defaultRasterLayerId;
  const state=transformSources(doc),drawing={} as NonNullable<ArtworkAccess['drawing']>;
  const access:ArtworkAccess={controller:{document:doc} as ArtworkAccess['controller'],drawing,
    run:async action=>{await action(drawing);}};
  const mask=(dx:number)=>{
    const alpha=new Uint8Array(width*height);
    alpha[1+dx]=143;
    // Part of the selection covers transparent pixels and leaves the canvas.
    if(5+dx<width)alpha[5+dx]=221;
    return {width,height,alpha};
  };
  const pixels=(dx:number)=>{
    const raster=new Uint8Array(width*height*4);raster.set([54,12,96,89],(1+dx)*4);
    return raster;
  };
  const seed=doc.begin('copy');seed.replaceLayerRaster(id,pixels(0));seed.commit();
  const sourceRevision=doc.head,original=mask(0),before=mask(1),end=mask(4);
  const step=(dx:number)=>({dx,dy:0,sx:1,sy:1,angle:0,shear:0,cx:4,cy:4,interpolation:'nearest' as const});
  const deformation=(dx:number)=>({version:1 as const,mode:'affine' as const,sourceRevision,
    bounds:{x:1,y:0,width:1,height:1},affine:step(dx),selection:null,linkedMask:false,interpolation:'nearest' as const});
  const first=doc.begin('move');first.replaceLayerDeformation(id,pixels(1),deformation(1));first.commit();
  state.moved(doc.head,original,before);
  const burst=doc.begin('move');burst.replaceLayerDeformation(id,pixels(4),deformation(4));
  burst.setAffineRun({steps:[step(2),step(3)]});burst.commit();
  state.moved(doc.head,before,end,original);
  expect(state.copyOutline(doc.head)).not.toBe(original);
  expect(state.copyOutline(doc.head)?.alpha).toBe(original.alpha);
  let active:ReturnType<SelectionWorkbench['active']>=end;
  const selection={active:()=>active,replaceActive:m=>{active=m;}} as SelectionWorkbench;
  const check=(dx:number)=>{
    expect(active).toEqual(mask(dx));
    expect(doc.readBaseRasterPixels(id)).toEqual(pixels(dx));
    expect(doc.root.getLayer(id).deformation?.selection).toBeNull();
  };
  for(const dx of [3,2]){
    const prior=doc.head;
    await restoreAffinePose(deferredPose(doc)!,access,selection,()=>{});
    check(dx);
    expect(state.copyOutline(prior)).toBeUndefined();
  }
  expect(state.copyOutline(doc.head)).toBeUndefined();
  state.restore(doc.head,true,selection);doc.undo();check(1);
  for(const dx of [2,3,4]){doc.redo();state.restore(doc.head,false,selection);check(dx);}
});
