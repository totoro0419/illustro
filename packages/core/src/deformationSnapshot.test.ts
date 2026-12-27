import {expect,it} from 'vitest';
import {CoreDocument} from './coreDocument';
import {mergeCoreRecovery} from './persistence';
import {defaultOwnershipTransfer} from './raster/store';

it('stages only mixed transform tiles, preserving hidden colours, padded edges and recovery',()=>{
  const width=269,height=259;
  let transferred=0;
  const doc=new CoreDocument({width,height,transfer:{transferBatch(bytes){
    for(const block of bytes)transferred+=block.length;
    return defaultOwnershipTransfer.transferBatch(bytes);
  }}});
  const id=doc.defaultRasterLayerId,base=doc.capturePersistenceSnapshot();
  const pixels=new Uint8ClampedArray(width*height*4+8).subarray(4,-4);
  for(let i=0;i<pixels.length;i+=4)pixels.set([14,160,9,0],i);
  const tx=doc.begin('full transform');
  const deformation={
    version:1 as const,sourceRevision:doc.head,mode:'affine' as const,bounds:{x:0,y:0,width,height},
    affine:{dx:1,dy:0,sx:1,sy:1,angle:0,shear:0,cx:4,cy:4},
    selection:null,linkedMask:false,interpolation:'nearest' as const
  };
  tx.replaceLayerDeformation(id,pixels,deformation);
  const expected=pixels.slice();
  pixels.fill(0);
  const first=tx.commit();
  expect(first.changedBlockIds).toHaveLength(4);
  expect(transferred).toBe(0);
  expected[((height-2)*width+width-2)*4]=237; // Neither a corner nor an alpha change.
  const next=doc.begin('edit');
  next.replaceLayerDeformation(id,expected,deformation);
  const second=next.commit();
  expect(second.changedBlockIds).toHaveLength(1);
  expect(transferred).toBe(256*256*4);
  const merged=mergeCoreRecovery(base,[first,second].map(r=>doc.captureRecoveryPacket(r.persistence)),doc.head);
  const reopened=CoreDocument.restore({snapshot:merged,blockPayloads:doc.persistenceBlockPayloads(merged)});
  expect(reopened.readBaseRasterPixels(id).every((v,i)=>v===expected[i])).toBe(true);
  reopened.undo();expect(reopened.readPixel(id,width-2,height-2)).toEqual([14,160,9,0]);
  reopened.redo();expect(reopened.readPixel(id,width-2,height-2)).toEqual([237,160,9,0]);
});

it('reuses only exact compact replacements and clears nonzero pixels outside their bounds',()=>{
  const width=520,height=329,doc=new CoreDocument({width,height});
  const a=doc.defaultRasterLayerId,b=doc.addRasterLayerAbove(a).layerId;
  const deformation={
    version:1 as const,sourceRevision:doc.head,mode:'affine' as const,bounds:{x:0,y:0,width,height},
    affine:{dx:1,dy:0,sx:1,sy:1,angle:0,shear:0,cx:4,cy:4},
    selection:null,linkedMask:false,interpolation:'nearest' as const
  };
  const full=new Uint8Array(width*height*4).fill(17);
  const unaligned=new Uint8Array(11*19*4+1).subarray(1).fill(83);
  const seed=doc.begin('pair');
  seed.replaceLayerDeformationsBatch([a,b].map(id=>({id,pixels:full,deformation})));
  seed.commit();
  const tx=doc.begin('compact pair');
  tx.replaceLayerDeformationsBatch([
    {id:a,pixels:{x:0,y:0,width:301,height:294,pixels:new Uint8ClampedArray(301*294*4).fill(17)},deformation},
    {id:b,pixels:{x:250,y:249,width:11,height:19,pixels:unaligned},deformation}
  ]);
  const receipt=tx.commit();
  expect(receipt.changedBlockIds).toHaveLength(7); // 3 padded, 4 shifted. First full tile shared.
  for(const [id,x,y,w,h,color] of [[a,0,0,301,294,17],[b,250,249,11,19,83]] as const){
    expect(doc.readBaseRasterPixels(id).every((v,i)=>{
      const xx=(i>>2)%width,yy=Math.floor((i>>2)/width);
      return v===(xx>=x&&xx<x+w&&yy>=y&&yy<y+h?color:0);
    })).toBe(true);
  }
});

it('consumes a full set of worker-owned blocks once, clears padding and preserves history isolation',()=>{
  const width=288,height=271,doc=new CoreDocument({width,height}),id=doc.defaultRasterLayerId;
  const base=doc.capturePersistenceSnapshot(),tx=doc.begin('worker result');
  const first=new Uint8Array(256*256*4).fill(187),edge=new Uint8Array(first.length).fill(52);
  first.set([33,44,55,0]);
  const alias=first.subarray(0,16);
  tx.replaceLayerDeformation(id,{width,height,blocks:[first,null,null,edge]},{
    version:1,sourceRevision:doc.head,mode:'affine',bounds:{x:0,y:0,width,height},
    affine:{dx:1,dy:0,sx:1,sy:1,angle:4,shear:0,cx:4,cy:4},
    selection:null,linkedMask:false,interpolation:'bilinear'
  });
  expect([alias.length,first.length,edge.length]).toEqual([0,0,0]);
  let escaped:Uint8Array|undefined;
  tx.editTile(id,0,0,bytes=>{escaped=bytes;bytes[5]=7;});
  const receipt=tx.commit();
  expect(escaped?.byteLength).toBe(0);
  expect(receipt.changedBlockIds).toHaveLength(2);
  const merged=mergeCoreRecovery(base,[doc.captureRecoveryPacket(receipt.persistence)],doc.head);
  const payloads=doc.persistenceBlockPayloads(merged),corner=doc.getTileValue(id,1,1)!.baseBlockId!;
  expect(payloads.get(corner)!.every((v,i)=>v===((i>>2)%256<32&&i<256*15*4?52:0))).toBe(true);
  const restored=CoreDocument.restore({snapshot:merged,blockPayloads:payloads});
  expect(restored.readPixel(id,0,0)).toEqual([33,44,55,0]);
  expect(restored.readPixel(id,1,0)).toEqual([187,7,187,187]);
  expect(restored.readPixel(id,256,1)).toEqual([0,0,0,0]);
  restored.undo();expect(restored.readPixel(id,0,0)).toEqual([0,0,0,0]);
  restored.redo();expect(restored.readPixel(id,287,270)).toEqual([52,52,52,52]);
});

it('rejects short lists, aliased blocks and borrowed views before detaching any input',()=>{
  const width=359,height=127,doc=new CoreDocument({width,height}),id=doc.defaultRasterLayerId,head=doc.head;
  const first=new Uint8Array(256*256*4),second=new Uint8Array(first.length+32);
  for(const blocks of [[first],[first,new Uint8Array(first.buffer)],[first,second.subarray(32)]]){
    const tx=doc.begin('malformed worker result');
    expect(()=>tx.replaceLayerRaster(id,{width,height,blocks})).toThrow();
    expect(()=>tx.renameLayer(id,'cannot publish')).toThrow('transaction failed');
    expect(()=>tx.commit()).toThrow('transaction failed');
    tx.cancel();
    expect(doc.head).toBe(head);
    expect(first.byteLength).toBe(256*256*4);
    expect(second.byteLength).toBe(256*256*4+32);
  }
});
