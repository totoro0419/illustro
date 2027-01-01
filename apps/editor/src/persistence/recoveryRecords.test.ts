import {expect,it} from 'vitest';
import {CoreDocument} from '@illustro/core';
import {needsRecords,records,recoveryParts,recoveryReader} from './recoveryRecords';

it('reopens a segmented journal base across Japanese and emoji boundaries, including branched tile history',()=>{
  const doc=new CoreDocument({width:8192,height:256,name:'夕暮れ🌅原画'}),layer=doc.defaultRasterLayerId;
  const tx=doc.begin('下地');tx.setPixel(layer,0,0,[1,2,3,255]);tx.commit();
  for(let i=0;i<256;i++){
    if(i===128)doc.undo();
    const edit=doc.begin('描画🎨');
    edit.recordRasterOperation(layer,{kind:'brush.stroke',schemaVersion:1,parameters:{}},
      [{tileX:i%32,tileY:0,bounds:{x0:1,y0:1,x1:2,y1:2},commandIndices:[0],workUnits:1}]);
    edit.commit();
  }
  doc.undo();
  const snapshot=doc.capturePersistenceSnapshot(),json=JSON.stringify(snapshot);
  expect(needsRecords(snapshot)).toBe(true);
  const reader=recoveryReader();
  let length=0;
  for(const part of recoveryParts(structuredClone(snapshot),307)){
    expect(part.length).toBeLessThanOrEqual(307);length+=part.length;
    reader.append(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(new TextEncoder().encode(part)));
  }
  const decoded=reader.finish();
  expect(decoded).toEqual(JSON.parse(json));
  const restored=CoreDocument.restore({snapshot:decoded,blockPayloads:doc.persistenceBlockPayloads(snapshot)});
  expect(restored.head).toBe(doc.head);
  expect(restored.revisionCount).toBe(doc.revisionCount);
  restored.redo();doc.redo();expect(restored.head).toBe(doc.head);
  console.log('recovery base characters',json.length,length);
  expect(length).toBeLessThan(json.length/2);
});
it('fails closed on truncated bases and forward references',()=>{
  const doc=new CoreDocument({width:512,height:512});
  const lines=[...records(doc.capturePersistenceSnapshot())];
  const reader=recoveryReader();
  reader.append(lines[0]!);expect(()=>reader.finish()).toThrow(/incomplete/);
  const revision=JSON.parse(lines.at(-1)!);
  revision[1].root.layers=[0];
  expect(()=>reader.append(JSON.stringify(revision)+'\n')).toThrow(/reference/);
});
