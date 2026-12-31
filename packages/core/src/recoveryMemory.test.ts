import {expect,it} from 'vitest';
import {CoreDocument} from './coreDocument';
import {RevisionHistory} from './history';
import {createDeterministicIdFactory} from './ids';
import {createCoreRecoveryMerger,mergeCoreRecovery} from './persistence';

const open=()=>new CoreDocument({width:512,height:256,ids:createDeterministicIdFactory()});
function stroke(doc:CoreDocument,tileX=0){
  const tx=doc.begin('stroke');
  tx.recordRasterOperation(doc.defaultRasterLayerId,{kind:'brush.stroke',schemaVersion:1,parameters:{}},
    [{tileX,tileY:0,bounds:{x0:1,y0:1,x1:2,y1:2},commandIndices:[0],workUnits:1}]);
  return doc.captureRecoveryPacket(tx.commit().persistence);
}

it('checks long unordered histories without recursive stack growth and still rejects cycles',()=>{
  const ids=createDeterministicIdFactory();
  const chain=Array.from({length:20000},()=>ids.revision());
  const revisions=chain.map((id,i)=>({id,parentIds:chain.slice(i+1,i+2),root:0,transactionId:null,command:null,commitStamp:null,committedAt:0}));
  const state={revisions,head:chain[0]!,redoIds:[]};
  expect(RevisionHistory.hydrate(state,ids).count).toBe(chain.length);
  revisions.at(-1)!.parentIds.push(chain[0]!);
  expect(()=>RevisionHistory.hydrate(state,ids)).toThrow(/cycle/);
});

it('transfers isolated worker blocks on request, after validation, without changing normal restores',()=>{
  const doc=open(),layer=doc.defaultRasterLayerId,tx=doc.begin('pixels');
  tx.setPixel(layer,0,0,[1,2,3,4]);tx.setPixel(layer,257,8,[99,88,77,0]);tx.commit();
  const snapshot=doc.capturePersistenceSnapshot(),blockPayloads=doc.persistenceBlockPayloads(snapshot);
  const options={snapshot,blockPayloads,consumeBlocks:true};
  const inputs=[...blockPayloads.values()];
  const copy=CoreDocument.restore({snapshot,blockPayloads});
  expect(()=>CoreDocument.restore({...options,snapshot:{...snapshot,revisions:[...snapshot.revisions,snapshot.revisions[0]]}})).toThrow();
  expect(inputs.every(bytes=>bytes.byteLength>0)).toBe(true);
  const restored=CoreDocument.restore(options);
  expect(inputs.every(bytes=>bytes.byteLength===0)).toBe(true);
  expect(restored.readPixel(layer,0,0)).toEqual([1,2,3,4]);
  expect(restored.readPixel(layer,257,8)).toEqual([99,88,77,0]);
  expect(copy.readPixel(layer,257,8)).toEqual([99,88,77,0]);
  restored.undo();expect(restored.readPixel(layer,0,0)).toEqual([0,0,0,0]);
  restored.redo();expect(restored.readPixel(layer,0,0)).toEqual([1,2,3,4]);
});

it('shares unchanged JSON tiles and operation records without trusting a matching key alone',()=>{
  const doc=open(),layer=doc.defaultRasterLayerId;
  stroke(doc);stroke(doc,1);stroke(doc);
  const raw=JSON.parse(JSON.stringify(doc.capturePersistenceSnapshot()));
  const loaded=CoreDocument.restore({snapshot:raw,blockPayloads:new Map()});
  const third=loaded.getTileValue(layer,0,0)!;
  loaded.undo();const second=loaded.getTileValue(layer,0,0)!;
  loaded.undo();expect(loaded.getTileValue(layer,0,0)).toBe(second);
  expect(third.mutations[0]).toBe(second.mutations[0]);
  const m=raw.revisions[2].root.layers[0].surface.tiles[0].value.mutations[0];
  m.commandIndices=[-1];
  expect(()=>CoreDocument.restore({snapshot:raw,blockPayloads:new Map()})).toThrow(/command index/);
  m.commandIndices=[5];
  const changed=CoreDocument.restore({snapshot:raw,blockPayloads:new Map()});
  changed.undo();expect(changed.getTileValue(layer,0,0)?.mutations[0]!.commandIndices).toEqual([5]);
  changed.undo();expect(changed.getTileValue(layer,0,0)?.mutations[0]!.commandIndices).toEqual([0]);
});

it('streams contiguous edits and preserves the previous prefix when an edit is malformed',()=>{
  const doc=open(),base=doc.capturePersistenceSnapshot();
  const packets=Array.from({length:17},()=>stroke(doc));
  const merger=createCoreRecoveryMerger(base);
  for(const packet of packets.slice(0,-1))merger.append(packet);
  const last=packets.at(-1)!;
  // The first change seals a page. The second must not strand an orphan page.
  const invalid={...last,tileChanges:[...last.tileChanges,{...last.tileChanges[0],layerId:doc.head}]};
  expect(()=>merger.append(invalid)).toThrow(/layer missing/);
  const prefix=merger.finish();
  expect(prefix).toEqual(mergeCoreRecovery(base,packets.slice(0,-1)));
  expect(CoreDocument.restore({snapshot:prefix,blockPayloads:new Map()}).revisionCount).toBe(17);
  expect(()=>merger.append(last)).toThrow();
  const all=createCoreRecoveryMerger(base);
  expect(()=>all.append(last)).toThrow(/gap/);
  for(const packet of packets)all.append(packet);
  expect(CoreDocument.restore({snapshot:all.finish(),blockPayloads:new Map()}).head).toBe(doc.head);
});

it('links sessions at explicit boundaries and reopens a deep undo stack across a branch',()=>{
  const doc=open(),base=doc.capturePersistenceSnapshot(),layer=doc.defaultRasterLayerId;
  const first=Array.from({length:35},()=>stroke(doc));
  const detached=doc.head;
  doc.undo();
  const branch=doc.head;
  const merger=createCoreRecoveryMerger(base);
  expect(merger.hasRevision(branch)).toBe(false);
  for(const packet of first)merger.append(packet);
  expect(merger.hasRevision(branch)).toBe(true);
  const second=CoreDocument.restore({snapshot:mergeCoreRecovery(base,first,branch),blockPayloads:new Map()});
  const edits=Array.from({length:26},()=>stroke(second));
  expect(()=>merger.append(edits[0])).toThrow(/mixed/);
  merger.nextEpoch();
  expect(()=>merger.append(first[0])).toThrow(/repeated/);
  expect(()=>merger.append(edits[1])).toThrow(/gap/);
  for(const packet of edits)merger.append(packet);
  const final=second.head;
  for(let i=0;i<44;i++)second.undo();
  const redo=second.redoRevisionIds;
  expect(redo).toHaveLength(44);
  expect(Object.isFrozen(redo)).toBe(true);
  merger.nextEpoch(); // a third session has navigation only
  const snapshot=merger.finish(second.head,redo);
  expect(()=>merger.nextEpoch()).toThrow(/finished/);
  const restored=CoreDocument.restore({snapshot,blockPayloads:new Map()});
  expect(restored.head).toBe(second.head);
  expect(restored.getTileValue(layer,0,0)?.mutations).toHaveLength(16);
  expect(restored.hasRevision(detached)).toBe(true);
  for(let i=0;i<44;i++)restored.redo();
  expect(restored.head).toBe(final);
  expect(restored.getTileValue(layer,0,0)?.mutations).toHaveLength(60);
  while(restored.canUndo)restored.undo();
  expect(restored.head).toBe(base.snapshotRevisionId);
  expect(restored.getTileValue(layer,0,0)).toBeUndefined();
  restored.redo();
  stroke(restored,1);
  expect(restored.canRedo).toBe(false);
  expect(restored.revision(final).root.getLayer(layer).surface.getValue(1,0)).toBeUndefined();
  const roundtrip=CoreDocument.restore({snapshot:restored.capturePersistenceSnapshot(),blockPayloads:new Map()});
  expect(roundtrip.getTileValue(layer,0,0)?.mutations).toHaveLength(1);
  expect(roundtrip.getTileValue(layer,1,0)?.mutations).toHaveLength(1);
  expect(roundtrip.revision(final).root.getLayer(layer).surface.getValue(0,0)?.mutations).toHaveLength(60);
});

it('retains base redo only before the first edit and rejects an invalid redo path',()=>{
  const doc=open();
  stroke(doc);stroke(doc);doc.undo();
  const base=doc.capturePersistenceSnapshot();
  const idle=createCoreRecoveryMerger(base);
  idle.nextEpoch();
  expect(idle.finish().redoIds).toEqual(base.redoIds);
  expect(createCoreRecoveryMerger(base).finish(doc.head,[]).redoIds).toBeUndefined();
  const second=CoreDocument.restore({snapshot:base,blockPayloads:new Map()});
  const merger=createCoreRecoveryMerger(base);
  merger.append(stroke(second,1));
  merger.nextEpoch();
  expect(merger.finish(doc.head).redoIds).toBeUndefined();
  expect(()=>createCoreRecoveryMerger(base).finish(doc.head,['missing'])).toThrow(/redo/);
  const malformed=createCoreRecoveryMerger(base).finish(doc.head,[doc.head]);
  expect(()=>CoreDocument.restore({snapshot:malformed,blockPayloads:new Map()})).toThrow(/continuation/);
});

it('checks replaced and reordered tiles even on a non-current branch',()=>{
  const doc=open(),base=doc.capturePersistenceSnapshot();
  const packets=[stroke(doc),stroke(doc,1),stroke(doc),stroke(doc,1)];
  const original=mergeCoreRecovery(base,packets,packets[0]!.revision.id);
  const corrupt=JSON.parse(JSON.stringify(original));
  const tiles=corrupt.revisions[3].root.layers[0].surface.tiles;
  tiles.reverse();
  const reopened=CoreDocument.restore({snapshot:corrupt,blockPayloads:new Map()});
  const old=reopened.revision(packets[2]!.revision.id as typeof doc.head).root;
  expect(old.getLayer(doc.defaultRasterLayerId).surface.getValue(0,0)?.mutations).toHaveLength(2);
  tiles.reverse();
  const mutation=tiles[0].value.mutations[1];
  mutation.operationKey.transactionId=doc.head;
  expect(()=>CoreDocument.restore({snapshot:corrupt,blockPayloads:new Map()})).toThrow(/mutation operation missing/);
  tiles[0]=tiles[1];
  expect(()=>CoreDocument.restore({snapshot:corrupt,blockPayloads:new Map()})).toThrow(/duplicate tile/);
});

it('allows the first edit of a restored layer table without changing old or neighbouring layers',()=>{
  const doc=open(),first=doc.defaultRasterLayerId;
  const others=Array.from({length:75},()=>doc.addRasterLayerAbove(first).layerId);
  const original=doc.capturePersistenceSnapshot();
  const restored=CoreDocument.restore({snapshot:original,blockPayloads:new Map()});
  const prior=restored.root,edit=restored.begin('first edit');
  edit.setLayerVisibility(first,false);
  edit.setLayerOpacity(others[0]!,0.4);
  edit.commit();
  expect(restored.root.layers.size).toBe(76);
  for(const id of others.slice(1))expect(restored.root.getLayer(id)).toBe(prior.getLayer(id));
  expect(prior.getLayer(first).visible).toBe(true);
  expect(prior.getLayer(others[0]!).opacity).toBe(1);
  restored.undo();
  expect(restored.root).toBe(prior);
  restored.redo();
  expect(restored.root.getLayer(first).visible).toBe(false);
  expect(restored.root.getLayer(others[0]!).opacity).toBe(0.4);
});

it('consumes repeated buffers once and keeps non-owning views independent',()=>{
  const doc=open(),layer=doc.defaultRasterLayerId,tx=doc.begin('identical tiles');
  tx.setPixel(layer,0,0,[1,2,3,4]);tx.setPixel(layer,256,0,[1,2,3,4]);tx.commit();
  const snapshot=doc.capturePersistenceSnapshot(),blocks=doc.persistenceBlockPayloads(snapshot);
  expect(blocks.size).toBe(2);
  const bytes=[...blocks.values()][0]!;
  const arena=new Uint8Array(bytes.length+4);arena.set(bytes,4);
  const shared=new Map([...blocks.keys()].map(id=>[id,new Uint8Array(bytes.buffer)]));
  const sliced=new Map([...blocks.keys()].map(id=>[id,arena.subarray(4)]));
  const a=CoreDocument.restore({snapshot,blockPayloads:shared,consumeBlocks:true});
  const b=CoreDocument.restore({snapshot,blockPayloads:sliced,consumeBlocks:true});
  expect(bytes.length).toBe(0);
  arena.fill(0);
  for(const copy of [a,b]){
    expect(copy.readPixel(layer,0,0)).toEqual([1,2,3,4]);
    expect(copy.readPixel(layer,256,0)).toEqual([1,2,3,4]);
    const edit=copy.begin('first only');edit.setPixel(layer,0,0,[8,7,6,5]);edit.commit();
    expect(copy.readPixel(layer,256,0)).toEqual([1,2,3,4]);
  }
});

it('retains only changed tiles and stroke records across a legacy multi-tile JSON history',()=>{
  const doc=new CoreDocument({width:8192,height:256,ids:createDeterministicIdFactory()});
  for(let i=0;i<256;i++)stroke(doc,i%32);
  doc.undo();doc.undo();
  const restored=CoreDocument.restore({snapshot:JSON.parse(JSON.stringify(doc.capturePersistenceSnapshot())),blockPayloads:new Map()});
  const tiles=new Set<object>(),mutations=new Set<object>();
  for(const {id} of restored.historyEntries()){
    restored.revision(id).root.getLayer(doc.defaultRasterLayerId).surface.tiles.forEachValue(value=>{
      tiles.add(value);
      for(const mutation of value.mutations)mutations.add(mutation);
    });
  }
  expect(tiles.size).toBe(256);
  expect(mutations.size).toBe(256);
  restored.redo();restored.redo();
  expect(restored.getTileValue(doc.defaultRasterLayerId,31,0)?.mutations).toHaveLength(8);
});
