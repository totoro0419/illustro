import {it,expect} from 'vitest';
import {CoreDocument} from './coreDocument';
import type {AffineStep} from './history';
import {mergeCoreRecovery} from './persistence';

it('materializes skipped affine releases on Undo, preserving later edits, redo and saved history',()=>{
  const d=new CoreDocument({width:8,height:8}),base=d.head,id=d.defaultRasterLayerId;
  const snapshot=d.capturePersistenceSnapshot(),packets:unknown[]=[],blocks=new Map<string,Uint8Array>();
  const steps:AffineStep[]=[1,2,3].map(dx=>({dx,dy:0,sx:1,sy:1,angle:0,shear:0,cx:4,cy:4,interpolation:'nearest'}));
  function commit(tx:ReturnType<typeof d.begin>){
    const packet=d.captureRecoveryPacket(tx.commit().persistence);
    packets.push(JSON.parse(JSON.stringify(packet)));
    for(const [key,value] of d.recoveryBlockPayloads(packet))blocks.set(key,value);
    return d.head;
  }
  function pose(index:number,final?:typeof base){
    const tx=final?d.beginAdjustment(d.head,'move'):d.begin('move');
    const pixels=new Uint8Array(256);pixels[4*index+3]=255;
    tx.replaceLayerRaster(id,pixels,undefined,undefined,{version:1,mode:'affine',sourceRevision:base,
      bounds:{x:0,y:0,width:8,height:8},affine:steps[index]!,selection:null,linkedMask:false,interpolation:'nearest'});
    tx.setAffineRun(final?{final,index,next:d.head}:{steps:steps.slice(0,index)});
    return commit(tx);
  }
  const end=pose(2);
  const tx=d.begin('later');tx.addRasterLayerAbove(id);
  const later=commit(tx);
  expect(d.undo().id).toBe(end);
  const mid=pose(1,end),first=pose(0,end);
  expect(d.previewHistoryNavigation(['redo','redo','redo'])).toBe(later);
  const saved=d.capturePersistenceSnapshot();
  const restored=CoreDocument.restore({snapshot:JSON.parse(JSON.stringify(saved)),blockPayloads:d.persistenceBlockPayloads(saved)});
  for(const doc of [restored,d]){
    expect(doc.undo().id).toBe(base);
    for(const revision of [first,mid,end,later])expect(doc.redo().id).toBe(revision);
    for(const revision of [end,mid,first])expect(doc.undo().id).toBe(revision);
    const branch=doc.begin('branch');branch.addRasterLayerAbove(id);branch.commit();
    expect(doc.canRedo).toBe(false);
    expect(doc.undo().id).toBe(first);
    expect(doc.undo().id).toBe(base);
  }
  const merged=mergeCoreRecovery(snapshot,packets,later);
  const recovered=CoreDocument.restore({snapshot:merged,blockPayloads:blocks});
  for(const revision of [end,mid,first,base])expect(recovered.undo().id).toBe(revision);
});
