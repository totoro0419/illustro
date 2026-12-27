import {expect,it,vi} from 'vitest';
import {defaultOwnershipTransfer} from './raster/store';
import {CoreDocument} from './coreDocument';
import type {RasterBlockTransfer} from './transaction';

const width=259,height=257;
const tile=()=>new Uint8Array(256*256*4);
function setup(){
  const doc=new CoreDocument({width,height});
  const a=doc.defaultRasterLayerId,tx=doc.begin('original'),b=tx.addRasterLayerAbove(a);
  tx.setPixel(a,20,20,[3,44,75,255]);
  tx.setPixel(b,1,1,[53,14,7,255]);tx.commit();
  const sourceRevision=doc.head,order=doc.root.rootLayerIds;
  const deformation={version:1,mode:'affine',sourceRevision,bounds:{x:0,y:0,width,height},
    affine:{dx:3,dy:-1,cx:128,cy:128,sx:1,sy:1,angle:0,shear:0},linkedMask:false,
    interpolation:'bilinear',selection:null} as const;
  const entries=(first:RasterBlockTransfer|Uint8Array,second:RasterBlockTransfer|Uint8Array)=>[
    {id:a,pixels:first,editable:null,mask:null,deformation},
    {id:b,pixels:second,editable:null,mask:null,deformation}
  ];
  return {doc,a,b,sourceRevision,order,entries};
}
function blocks(last=tile()):RasterBlockTransfer{
  return {width,height,blocks:[null,null,null,last]};
}

for(const mode of ['placeRasterLayers','replaceLayerDeformationsBatch'] as const){
  it(mode+' adopts distinct blocks, clears omitted tiles and preserves snapshot ownership and history',()=>{
    const {doc,a,b,order,entries,sourceRevision}=setup();
    const last=tile().fill(194),alias=last.subarray(0,4),other=new Uint8Array(width*height*4);
    last.set([2,3,8,0],8);
    other.set([31,23,118,55]);
    const tx=doc.begin('mixed');tx[mode](entries(blocks(last),other));
    expect(alias.byteLength).toBe(0);expect(other.length).toBe(width*height*4);
    other.fill(0);tx.commit();
    expect(doc.root.rootLayerIds).toEqual(order);
    expect(doc.readPixel(a,20,20)).toEqual([0,0,0,0]);
    expect(doc.readPixel(a,256,256)).toEqual([194,194,194,194]);
    expect(doc.readPixel(a,258,256)).toEqual([2,3,8,0]);
    expect(doc.readPixel(b,0,0)).toEqual([31,23,118,55]);
    const snapshot=doc.capturePersistenceSnapshot();
    const reopened=CoreDocument.restore({snapshot,blockPayloads:doc.persistenceBlockPayloads(snapshot)});
    expect(reopened.readPixel(a,258,256)).toEqual([2,3,8,0]);
    reopened.undo();expect(reopened.head).toBe(sourceRevision);
    expect(reopened.readPixel(b,1,1)).toEqual([53,14,7,255]);
    reopened.redo();expect(reopened.readPixel(b,0,0)).toEqual([31,23,118,55]);
    if(mode==='replaceLayerDeformationsBatch')expect(reopened.root.getLayer(a).deformation?.sourceRevision).toBe(sourceRevision);
  });
  it(mode+' rejects malformed or shared inputs before consuming any block',()=>{
    const {doc,entries,sourceRevision}=setup();
    const first=tile(),alias=new Uint8Array(first.buffer),large=new Uint8Array(first.length+1);
    for(const second of [blocks(alias),blocks(large.subarray(1)),blocks(new Uint8Array(17)),
      {...blocks(),width:256},{...blocks(),blocks:[tile()]},{...blocks(),blocks:[alias,null,null,first]},
      new Uint8Array(5)]){
      const tx=doc.begin('invalid');
      expect(()=>tx[mode](entries(blocks(first),second))).toThrow();
      tx.cancel();
      expect(first.byteLength).toBe(256*256*4);expect(doc.head).toBe(sourceRevision);
    }
    const region={x:0,y:0,width:1,height:1,pixels:first.subarray(0,4)};
    const [one,two]=entries(blocks(first),blocks());
    for(const list of [[one!,{...two!,pixels:region}],[{...two!,pixels:region},one!],[one!,one!]]){
      const tx=doc.begin('aliased');
      expect(()=>tx[mode](list)).toThrow();tx.cancel();
      expect(first.byteLength).toBe(256*256*4);expect(doc.head).toBe(sourceRevision);
    }
  });
  it(mode+' never publishes the first layer when ownership transfer fails on the next one',()=>{
    const {doc,a,entries,sourceRevision}=setup();
    const tx=doc.begin('failed move'),pair=entries(blocks(),blocks());
    const transfer=defaultOwnershipTransfer.transferBatch;
    const spy=vi.spyOn(defaultOwnershipTransfer,'transferBatch')
      .mockImplementationOnce(transfer)
      .mockImplementationOnce(()=>{throw Error('transfer unavailable');});
    try{expect(()=>tx[mode](pair)).toThrow('transfer unavailable');}
    finally{spy.mockRestore();}
    expect(()=>tx.commit()).toThrow('transaction failed');
    tx.cancel();expect(doc.head).toBe(sourceRevision);
    expect(doc.readPixel(a,20,20)).toEqual([3,44,75,255]);
  });
}
