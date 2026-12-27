import {expect,it} from 'vitest';
import {CoreDocument} from './coreDocument';
import {createDeterministicIdFactory} from './ids';
import {mergeCoreRecovery,type CoreRecoveryPacketV1} from './persistence';
import {MutationTile} from './raster/surface';

const open=()=>new CoreDocument({width:512,height:256,ids:createDeterministicIdFactory()});
function stroke(doc:CoreDocument,workUnits=1){
  const tx=doc.begin('stroke');
  const key=tx.recordRasterOperation(doc.defaultRasterLayerId,{kind:'brush.stroke',schemaVersion:1,parameters:{}},
    [{tileX:0,tileY:0,bounds:{x0:1,y0:1,x1:2,y1:2},commandIndices:[0],workUnits}]);
  return {key,receipt:tx.commit()};
}
const reopen=(snapshot:unknown)=>CoreDocument.restore({snapshot:JSON.parse(JSON.stringify(snapshot)),blockPayloads:new Map()});

it('shares sealed pages across 4097 appends, undo/redo and a branch, including save and replay',()=>{
  const doc=open(),layer=doc.defaultRasterLayerId;
  let copies=0;
  for(let i=0;i<4096;i++){
    stroke(doc);
    const tile=doc.getTileValue(layer,0,0) as MutationTile;
    copies+=tile.tail.length-1;
  }
  expect(copies).toBe(30_720);
  const before=doc.getTileValue(layer,0,0),last=stroke(doc);
  const after=doc.getTileValue(layer,0,0) as MutationTile;
  expect(after.prefix).toBe(before);
  expect(after.mutations).toHaveLength(4097);
  expect(after.mutations.at(-1)?.operationKey).toEqual(last.key);
  doc.undo();expect(doc.getTileValue(layer,0,0)).toBe(before);
  doc.redo();expect(doc.getTileValue(layer,0,0)).toBe(after);
  doc.undo();
  const branch=stroke(doc);
  expect(doc.canRedo).toBe(false);
  const snapshot=doc.capturePersistenceSnapshot(),raw=JSON.stringify(snapshot);
  expect(snapshot.mutationPages?.length).toBeGreaterThan(1);
  expect(raw.length).toBeLessThan(24_000_000);
  const restored=CoreDocument.restore({snapshot:JSON.parse(raw),blockPayloads:new Map()});
  expect(restored.rasterReplayPlan().operations.at(-1)?.key).toEqual(branch.key);
  expect(restored.getTileValue(layer,0,0)?.mutations.at(-1)?.operationKey).toEqual(branch.key);
  expect(restored.revision(last.receipt.revision.id).root.getLayer(layer).surface.getValue(0,0)?.mutations.at(-1)?.operationKey).toEqual(last.key);
  restored.undo();expect(restored.getTileValue(layer,0,0)?.mutations).toHaveLength(4096);
  restored.redo();expect(restored.head).toBe(doc.head);
});

it('seals work at the budget and verifies references through recovery without weakening single-input limits',()=>{
  const doc=open(),layer=doc.defaultRasterLayerId;
  stroke(doc,8_000_000);
  const before=doc.head,first=doc.getTileValue(layer,0,0);
  expect(()=>stroke(doc,8_000_001)).toThrow(/admission/);
  expect(doc.head).toBe(before);
  const next=stroke(doc,4_000_000);
  expect((doc.getTileValue(layer,0,0) as MutationTile).prefix).toBe(first);
  const snapshot=doc.capturePersistenceSnapshot(),packets:CoreRecoveryPacketV1[]=[];
  const resumed=reopen(snapshot),extra=stroke(resumed,4_000_001);
  packets.push(resumed.captureRecoveryPacket(extra.receipt.persistence));
  for(let i=0;i<20;i++)packets.push(resumed.captureRecoveryPacket(stroke(resumed).receipt.persistence));
  const merged=mergeCoreRecovery(snapshot,packets),restored=reopen(merged);
  const list=restored.getTileValue(layer,0,0)!.mutations;
  expect(list).toHaveLength(23);
  expect(list[1]?.operationKey).toEqual(next.key);
  expect(list[2]?.operationKey).toEqual(extra.key);
  expect(reopen(restored.capturePersistenceSnapshot()).head).toBe(resumed.head);
  const broken=JSON.parse(JSON.stringify(merged));
  broken.mutationPages[1].value.mutations.prefix=1;
  expect(()=>reopen(broken)).toThrow(/prefix/);
  broken.mutationPages[1].value.mutations.prefix=0;
  broken.mutationPages[0].key='1,0';
  expect(()=>reopen(broken)).toThrow(/prefix/);
});

it('keeps short snapshots flat, and page boundaries preserve live ink after an adjacent block is patched',()=>{
  const doc=open(),layer=doc.defaultRasterLayerId;
  for(let i=0;i<20;i++)stroke(doc);
  const small=doc.capturePersistenceSnapshot();
  expect(small.mutationPages).toBeUndefined();
  const old=reopen(small);
  expect(old.getTileValue(layer,0,0)?.mutations).toHaveLength(20);
  stroke(old,8_000_000);
  const tx=old.begin('patch elsewhere');
  tx.patchLayerRasterTiles(layer,['1,0'],['2,0','3,0','2,1','3,1'].map(key=>({key,pixels:new Uint8Array(128*128*4)})));
  tx.commit();
  expect(old.rasterReplayPlan().operations.filter(operation=>operation.kind==='brush.stroke')).toHaveLength(21);
});

it('shares unchanged tile values across recovered edits and retains branches in the operation cache',()=>{
  const doc=open(),layer=doc.defaultRasterLayerId,base=doc.capturePersistenceSnapshot();
  const first=stroke(doc),a=doc.operationsTo();
  const draw=()=>{
    const tx=doc.begin('other');
    tx.recordRasterOperation(layer,{kind:'brush.stroke',schemaVersion:1,parameters:{}},
      [{tileX:1,tileY:0,bounds:{x0:1,y0:1,x1:2,y1:2},commandIndices:[0],workUnits:1}]);
    return tx.commit();
  };
  const second=draw(),b=doc.operationsTo();
  expect(b).toHaveLength(2);expect(Object.isFrozen(b)).toBe(true);
  doc.undo();expect(doc.operationsTo()).toBe(a);
  const third=draw();expect(doc.operationsTo()[1]!.key).not.toEqual(b[1]!.key);
  expect(doc.operationsTo(second.revision.id)).toEqual(b);
  const packets=[first.receipt,second,third].map(receipt=>doc.captureRecoveryPacket(receipt.persistence));
  const merged=mergeCoreRecovery(base,packets);
  const loaded=CoreDocument.restore({snapshot:merged,blockPayloads:new Map()});
  const value=loaded.getTileValue(layer,0,0);
  loaded.undo();expect(loaded.getTileValue(layer,0,0)).toBe(value);
  loaded.redo();expect(loaded.head).toBe(third.revision.id);
  expect(loaded.revision(second.revision.id).root.getLayer(layer).surface.getValue(0,0)).toBe(value);
});
