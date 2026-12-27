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

it('keeps padded, transparent and translucent fills compact and recovers every visible and padding byte',()=>{
 const width=431,height=387;
 for(const rgba of [[12,35,76,0],[61,12,16,128],[0,0,0,0]]){
  let transferred=0;
  const doc=new CoreDocument({width,height,transfer:{transferBatch(bytes){
   transferred+=bytes.reduce((sum,b)=>sum+b.length,0);return defaultOwnershipTransfer.transferBatch(bytes);
  }}});
  const id=doc.defaultRasterLayerId,base=doc.capturePersistenceSnapshot();
  const color=solid(rgba),tiles=[];
  for(let u=0;u<4;u++)for(let v=0;v<4;v++){
   const w=Math.min(128,width-u*128),h=Math.min(128,height-v*128);
   const pixels=w===128&&h===128?color:new Uint8Array(color.length);
   if(pixels!==color)for(let y=0;y<h;y++)pixels.set(color.subarray(0,w*4),y*512);
   tiles.push({key:u+','+v,pixels});
  }
  const tx=doc.begin('padded fill');
  tx.patchLayerRasterTiles(id,['0,0','0,1','1,0','1,1'],tiles);
  for(const tile of tiles)tile.pixels.fill(255);
  const receipt=tx.commit();
  expect(transferred).toBe(0);
  const merged=mergeCoreRecovery(base,[doc.captureRecoveryPacket(receipt.persistence)],doc.head);
  const payloads=doc.persistenceBlockPayloads(merged);
  const restored=CoreDocument.restore({snapshot:merged,blockPayloads:payloads});
  const expected=(data:Uint8Array)=>data.every((v,i)=>v===rgba[i%4]);
  expect(expected(restored.readBaseRasterPixels(id))).toBe(true);
  for(let y=0;y<2;y++)for(let x=0;x<2;x++){
   const bytes=payloads.get(doc.root.getLayer(id).surface.getBlockId(x,y)!)!;
   expect(bytes.every((v,i)=>{
    const u=x*256+(i>>2)%256,row=y*256+(i>>10);
    return v===(u<width&&row<height?rgba[i%4]:0);
   })).toBe(true);
  }
  restored.undo();expect(restored.readPixel(id,width-1,height-1)).toEqual([0,0,0,0]);
  restored.redo();expect(restored.readPixel(id,width-1,height-1)).toEqual(rgba);
  const edit=restored.begin('paint one edge pixel');
  edit.setPixel(id,width-1,height-1,[90,2,5,33]);edit.commit();
  expect(restored.readPixel(id,width-2,height-1)).toEqual(rgba);
 }
});

it('can protect one block per swatch without dropping coordinates or binding later edits together',()=>{
 const width=1059,height=641,doc=new CoreDocument({width,height}),id=doc.defaultRasterLayerId;
 const base=doc.capturePersistenceSnapshot();
 const rgba=[29,87,134,73],color=solid(rgba),tiles=[],blocks=new Set<string>();
 for(let y=0;y<height;y+=128)for(let x=0;x<width;x+=128){
  blocks.add((x>>>8)+','+(y>>>8));
  let pixels=color;
  if(x+128>width||y+128>height){
   pixels=new Uint8Array(color.length);
   for(let row=0;row<Math.min(128,height-y);row++)
    pixels.set(color.subarray(0,Math.min(128,width-x)*4),row*512);
  }
  tiles.push({key:(x>>>7)+','+(y>>>7),pixels});
 }
 const tx=doc.begin('shared paint');
 tx.patchLayerRasterTiles(id,[...blocks],tiles,{shareSolids:true});
 color.fill(0);
 const receipt=tx.commit();
 expect(receipt.changedBlockIds).toHaveLength(4);
 expect(receipt.persistence.requiredBlockIds).toEqual(receipt.changedBlockIds);
 const packet=doc.captureRecoveryPacket(receipt.persistence);
 expect(packet.blocks).toHaveLength(4);
 const merged=mergeCoreRecovery(base,[packet],doc.head);
 const restored=CoreDocument.restore({snapshot:JSON.parse(JSON.stringify(merged)),blockPayloads:doc.persistenceBlockPayloads(merged)});
 const layer=restored.root.getLayer(id),surface=layer.surface;
 expect(surface.tiles.size).toBe(blocks.size);
 expect(surface.getBlockId(0,0)).toBe(surface.getBlockId(3,1));
 expect(surface.getBlockId(4,0)).toBe(surface.getBlockId(4,1));
 expect(surface.getBlockId(4,0)).not.toBe(surface.getBlockId(0,2));
 const correct=()=>expect(restored.readBaseRasterPixels(id).every((v,i)=>v===rgba[i%4])).toBe(true);
 correct();
 const stroke=restored.begin('draw on shared interior and shared edge');
 stroke.setPixel(id,0,0,[4,7,1,255]);stroke.setPixel(id,width-1,0,[8,7,1,255]);stroke.commit();
 expect(restored.readPixel(id,256,0)).toEqual(rgba);
 expect(restored.readPixel(id,width-1,256)).toEqual(rgba);
 restored.undo();correct();restored.undo();
 expect(restored.readPixel(id,0,0)).toEqual([0,0,0,0]);
 restored.redo();correct();restored.redo();
 expect(restored.readPixel(id,width-1,0)).toEqual([8,7,1,255]);
});

it('keeps all 16 fill positions through recovery with only two physical colour blocks',()=>{
 const doc=new CoreDocument({width:1024,height:1024}),id=doc.defaultRasterLayerId;
 const base=doc.capturePersistenceSnapshot(),tx=doc.begin('flat sheet');
 const a=solid([41,75,34,255]),b=solid([57,9,51,0]);
 const blocks=Array.from({length:16},(_,i)=>i%4+','+Math.floor(i/4));
 const tiles=Array.from({length:64},(_,i)=>({key:i%8+','+Math.floor(i/8),pixels:i%8<2?b:a}));
 tx.patchLayerRasterTiles(id,blocks,tiles,{shareSolids:true});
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
