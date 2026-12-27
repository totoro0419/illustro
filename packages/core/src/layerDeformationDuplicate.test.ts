import {expect,it} from 'vitest';
import {mergeCoreRecovery} from './persistence';
import {CoreDocument} from './coreDocument';
import {createDeterministicIdFactory} from './ids';
import type {LayerDeformation} from './layerDeformation';

it('C03-001: duplicates a transformed layer with a stable original, independent edits and save/undo/redo',()=>{
  const doc=new CoreDocument({width:8,height:8,ids:createDeterministicIdFactory()});
  const original=doc.defaultRasterLayerId;
  const start=doc.begin('draw original');
  start.setPixel(original,0,0,[10,20,30,255]);start.commit();
  const sourceRevision=doc.head;
  const parameters:LayerDeformation={
    version:1,sourceRevision,mode:'affine',bounds:{x:0,y:0,width:8,height:8},
    affine:{dx:1,dy:0,sx:1,sy:1,angle:0,shear:0,cx:4,cy:4},
    selection:null,linkedMask:false,interpolation:'nearest',
  };
  const transformed=new Uint8Array(8*8*4);
  transformed.set([10,20,30,255],4);
  const tx=doc.begin('transform original');
  tx.replaceLayerDeformation(original,transformed,parameters);tx.commit();
  const duplicate=doc.begin('duplicate transformed layer');
  const clone=duplicate.addRasterSnapshotAbove(original,transformed,'複製',true);
  duplicate.commit();
  const copied=doc.root.getLayer(clone).deformation;
  expect(copied).toMatchObject({sourceRevision,sourceLayerId:original,mode:'affine'});
  expect(doc.root.getLayer(original).deformation).toEqual(parameters);
  expect(doc.readBaseRasterPixels(clone).slice(4,8)).toEqual(Uint8Array.of(10,20,30,255));
  const saved=doc.capturePersistenceSnapshot();
  const restored=CoreDocument.restore({snapshot:JSON.parse(JSON.stringify(saved)),blockPayloads:doc.persistenceBlockPayloads(saved)});
  expect(restored.root.getLayer(clone).deformation).toEqual(copied);
  expect(restored.readBaseRasterPixels(original,sourceRevision).slice(0,4)).toEqual(Uint8Array.of(10,20,30,255));
  const edited=restored.begin('adjust duplicated transform');
  edited.replaceLayerDeformation(clone,transformed,{
    ...copied!,mode:'affine',affine:{...parameters.affine,dx:3},
  } as LayerDeformation);
  edited.commit();
  expect(restored.root.getLayer(clone).deformation?.mode).toBe('affine');
  expect(restored.root.getLayer(original).deformation).toEqual(parameters);
  const snapshot=restored.capturePersistenceSnapshot();
  const reopened=CoreDocument.restore({snapshot:JSON.parse(JSON.stringify(snapshot)),blockPayloads:restored.persistenceBlockPayloads(snapshot)});
  expect(reopened.root.getLayer(clone).deformation).toMatchObject({sourceRevision,sourceLayerId:original});
  expect(reopened.root.getLayer(original).deformation).toEqual(parameters);
  reopened.undo();
  expect(reopened.root.getLayer(clone).deformation).toEqual(copied);
  reopened.redo();
  expect((reopened.root.getLayer(clone).deformation as LayerDeformation&{affine:{dx:number}}).affine.dx).toBe(3);
});

it('shares immutable duplicate blocks across recovery while keeping edits and replay independent',()=>{
  let doc=new CoreDocument({width:261,height:130});
  const source=doc.defaultRasterLayerId;
  const other=doc.addRasterLayerAbove(source).layerId;
  const pixels=new Uint8Array(261*130*4);
  pixels.set([123,95,81,0]); // Keep hidden RGB as well as an odd edge.
  pixels.set([12,67,49,88],pixels.length-4);
  const seed=doc.begin('source');seed.replaceLayerRaster(source,pixels);seed.commit();
  const ink=doc.begin('on a different layer');
  ink.recordRasterOperation(other,{kind:'brush.stroke',schemaVersion:1,parameters:{}},[
    {tileX:0,tileY:0,bounds:{x0:0,y0:0,x1:2,y1:2},commandIndices:[0],workUnits:1}
  ]);
  ink.commit();
  const base=doc.capturePersistenceSnapshot(),from=doc.head,size=doc.canonicalRasterBytes;
  doc=CoreDocument.restore({snapshot:base,blockPayloads:doc.persistenceBlockPayloads(base)});
  const tx=doc.begin('share'),copy=tx.duplicateResolvedLayer(source,'複製');
  const receipt=tx.commit(),to=doc.head;
  expect(receipt.changedBlockIds).toEqual([]);
  expect(doc.canonicalRasterBytes).toBe(size);
  expect(doc.root.getLayer(copy).surface.descriptor.surfaceId).not.toBe(doc.root.getLayer(source).surface.descriptor.surfaceId);
  expect(doc.rasterTransition(from,to)).toBeUndefined();
  const patch=doc.rasterTransition(from,to,[],true)!;
  expect(patch.surfaceId).toBe(doc.root.getLayer(copy).surface.descriptor.surfaceId);
  expect([...patch.tiles.find(tile=>tile.key==='0,0')!.pixels.subarray(0,4)]).toEqual([123,95,81,0]);
  expect([...patch.tiles.find(tile=>tile.key==='2,1')!.pixels.subarray(528,532)]).toEqual([12,67,49,88]);
  expect(doc.rasterTransition(to,from,[],true)).toBeUndefined();
  const merged=mergeCoreRecovery(base,[doc.captureRecoveryPacket(receipt.persistence)],to);
  const restored=CoreDocument.restore({snapshot:merged,blockPayloads:doc.persistenceBlockPayloads(base)});
  expect(restored.readBaseRasterPixels(copy).every((v,i)=>v===pixels[i])).toBe(true);
  const edit=restored.begin('independent copy');edit.setPixel(copy,0,0,[1,2,3,4]);edit.commit();
  expect(restored.readPixel(source,0,0)).toEqual([123,95,81,0]);
  restored.undo();restored.undo();
  expect(restored.root.hasLayer(copy)).toBe(false);
  expect(restored.rasterReplayPlan().operations.filter(op=>op.kind==='brush.stroke').map(op=>op.targetEntityIds[0])).toEqual([other]);
  restored.redo();
  expect(restored.readPixel(copy,0,0)).toEqual([123,95,81,0]);
  expect(restored.rasterReplayPlan().operations.filter(op=>op.kind==='brush.stroke').map(op=>op.targetEntityIds[0])).toEqual([other]);
  const stale=restored.begin('must capture live strokes');
  expect(()=>stale.duplicateResolvedLayer(other,'不可')).toThrow();
  stale.cancel();
});
