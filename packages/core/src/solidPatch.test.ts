import {expect,it} from 'vitest';
import {CoreDocument} from './coreDocument';
import {mergeCoreRecovery} from './persistence';
import {defaultOwnershipTransfer} from './raster/store';

function solid(rgba:number[]){
 const tile=new Uint8Array(128*128*4);
 for(let p=0;p<tile.length;p+=4)tile.set(rgba,p);
 return tile;
}

it('stages verified full colours without expanded buffers and keeps mixed siblings and padding lossless',()=>{
 let transferred=0;
 const width=1027,height=256;
 const doc=new CoreDocument({width,height,transfer:{transferBatch(bytes){
  transferred+=bytes.reduce((n,b)=>n+b.length,0);
  return defaultOwnershipTransfer.transferBatch(bytes);
 }}});
 const id=doc.defaultRasterLayerId,base=doc.capturePersistenceSnapshot();
 const color=solid([152,47,83,0]),pattern=solid([3,9,7,175]),zero=solid([0,0,0,0]);
 pattern[pattern.length-1]=93;
 const inputs=[color,pattern,zero,color,color],tiles=[];
 for(let x=0;x<9;x++)for(let y=0;y<2;y++)tiles.push({key:x+','+y,pixels:inputs[x>>1]!});
 const tx=doc.begin('partial fill');
 tx.patchLayerRasterTiles(id,inputs.map((_,x)=>x+',0'),tiles);
 color.fill(0);pattern.fill(0);zero.fill(255);
 const receipt=tx.commit();
 expect(new Set(receipt.changedBlockIds).size).toBe(5);
 expect(transferred).toBe(2*256*256*4); // Only the repeated pattern and padded edge.
 const packet=doc.captureRecoveryPacket(receipt.persistence);
 const merged=mergeCoreRecovery(base,[packet],doc.head);
 const snapshot=doc.capturePersistenceSnapshot();
 for(const record of [snapshot,merged]){
  const restored=CoreDocument.restore({snapshot:JSON.parse(JSON.stringify(record)),blockPayloads:doc.persistenceBlockPayloads(record)});
  const pixels=restored.readBaseRasterPixels(id);
  for(let p=0;p<width*height;p++){
   const x=p%width,y=Math.floor(p/width),expected=x>=256&&x<512?[3,9,7,x%128===127&&y%128===127?93:175]:
    x>=512&&x<768?[0,0,0,0]:[152,47,83,0];
   for(let c=0;c<4;c++)if(pixels[4*p+c]!==expected[c])throw Error('mismatch at '+p);
  }
  restored.undo();expect(restored.readPixel(id,1,1)).toEqual([0,0,0,0]);
  restored.redo();expect(restored.readPixel(id,1,1)).toEqual([152,47,83,0]);
  const change=restored.begin('one pixel');change.setPixel(id,0,0,[1,2,3,4]);change.commit();
  expect(restored.readPixel(id,0,0)).toEqual([1,2,3,4]);
  expect(restored.readPixel(id,1,0)).toEqual([152,47,83,0]);
  expect(restored.readPixel(id,768,0)).toEqual([152,47,83,0]);
 }
});

it('keeps all 16 fill positions through recovery with only two physical colour blocks',()=>{
 const doc=new CoreDocument({width:1024,height:1024}),id=doc.defaultRasterLayerId;
 const base=doc.capturePersistenceSnapshot(),tx=doc.begin('flat sheet');
 const a=solid([41,75,34,255]),b=solid([57,9,51,0]);
 const blocks=Array.from({length:16},(_,i)=>i%4+','+Math.floor(i/4));
 const tiles=Array.from({length:64},(_,i)=>({key:i%8+','+Math.floor(i/8),pixels:i%8<2?b:a}));
 tx.patchLayerRasterTiles(id,blocks,tiles);
 const receipt=tx.commit();
 expect(receipt.changedBlockIds).toHaveLength(2);
 expect(doc.root.getLayer(id).surface.tiles.size).toBe(16);
 const saved=mergeCoreRecovery(base,[doc.captureRecoveryPacket(receipt.persistence)],doc.head);
 const snapshot=JSON.parse(JSON.stringify(saved)),blockPayloads=doc.persistenceBlockPayloads(saved);
 expect(blockPayloads.size).toBe(2);
 const opened=CoreDocument.restore({snapshot,blockPayloads});
 const edit=opened.begin('one pixel');edit.setPixel(id,256,0,[1,2,3,4]);edit.commit();
 expect(opened.readPixel(id,512,0)).toEqual([41,75,34,255]);
 opened.undo();expect(opened.readPixel(id,256,0)).toEqual([41,75,34,255]);
 opened.undo();expect(opened.readPixel(id,0,0)).toEqual([0,0,0,0]);
 opened.redo();expect(opened.readPixel(id,0,0)).toEqual([57,9,51,0]);
 opened.redo();expect(opened.readPixel(id,256,0)).toEqual([1,2,3,4]);
 const missing=new Map(blockPayloads);missing.delete(receipt.changedBlockIds[0]!);
 expect(()=>CoreDocument.restore({snapshot,blockPayloads:missing})).toThrow();
 expect(()=>CoreDocument.restore({snapshot:{...snapshot,blocks:[...snapshot.blocks,snapshot.blocks[0]]},blockPayloads})).toThrow();
});
