import {describe,it,expect} from 'vitest';
import {CoreDocument} from './coreDocument';
import {mergeCoreRecovery,type CoreRecoveryPacketV1} from './persistence';
import type {LayerId} from './ids';
declare function structuredClone<T>(value:T,options:{transfer:ArrayBuffer[]}):T;
const bytes=(value=0)=>{const p=new Uint8Array(128*128*4);p.set([value,2,3,255]);return p;};
const children=(x=0,y=0)=>Array.from({length:4},(_,i)=>({key:`${x*2+i%2},${y*2+Math.floor(i/2)}`,pixels:bytes(20+i)}));
const ink=(doc:CoreDocument,id:LayerId,tiles:readonly number[])=>{
 const tx=doc.begin('semantic old brush');tx.recordRasterOperation(id,{kind:'brush.stroke',schemaVersion:1,parameters:{}},
  tiles.map(tileX=>({tileX,tileY:0,bounds:{x0:0,y0:0,x1:256,y1:256},workUnits:1,commandIndices:[0]})));return tx.commit();
};
describe('C06-002 partial raster snapshots',()=>{
 it('retains old semantic ink outside a patch through save, recovery and Undo/Redo',()=>{
  const doc=new CoreDocument({width:520,height:300}),id=doc.defaultRasterLayerId;
  const base=doc.capturePersistenceSnapshot(),packets:CoreRecoveryPacketV1[]=[];
  let tx=doc.begin('legacy full snapshot');tx.replaceLayerRasterTiles(id,[{key:'2,0',pixels:bytes(80)}]);
  packets.push(doc.captureRecoveryPacket(tx.commit().persistence));
  const old=ink(doc,id,[0,1]);packets.push(doc.captureRecoveryPacket(old.persistence));
  expect(doc.readResolvedBlock(id,1,0)).toBeNull();
  const oldValue=doc.getTileValue(id,1,0),before=doc.head;
  tx=doc.begin('partial selection');tx.patchLayerRasterTiles(id,['0,0'],children());
  const patch=tx.commit();packets.push(doc.captureRecoveryPacket(patch.persistence));
  expect(patch.revision.command?.operations[0]?.parameters).toMatchObject({partialRaster:true,tileCount:1});
  expect(patch.revision.command?.operations[0]?.parameters.replacesRaster).toBeUndefined();
  expect(doc.getTileValue(id,1,0)).toBe(oldValue);
  const plan=doc.rasterReplayPlan(),strokes=plan.operations.filter(op=>op.kind==='brush.stroke');
  expect(plan.tileFilteredLayers.has(id)).toBe(true);
  expect(strokes).toHaveLength(1);expect(strokes[0]?.dirtyFootprint.map(f=>f.tileX)).toEqual([1]);
  const resolved=doc.readResolvedBlock(id,0,0)!;
  expect([...resolved.subarray(0,4)]).toEqual([20,2,3,255]);
  resolved.fill(0);
  expect(doc.readPixel(id,0,0)).toEqual([20,2,3,255]);
  expect(doc.readBaseRasterTiles(id,doc.head,'replay').map(t=>t.key).sort()).toEqual(['0,0','0,1','1,0','1,1','2,0']);
  doc.undo();expect(doc.head).toBe(before);expect(doc.rasterReplayPlan().operations.find(op=>op.kind==='brush.stroke')?.dirtyFootprint).toHaveLength(2);
  doc.redo();expect(doc.readPixel(id,128,128)).toEqual([23,2,3,255]);
  const saved=doc.capturePersistenceSnapshot();
  const reopened=CoreDocument.restore({snapshot:JSON.parse(JSON.stringify(saved)),blockPayloads:doc.persistenceBlockPayloads(saved)});
  expect(reopened.rasterReplayPlan().operations.find(op=>op.kind==='brush.stroke')?.dirtyFootprint).toHaveLength(1);
  const merged=mergeCoreRecovery(base,packets,doc.head);
  const recovered=CoreDocument.restore({snapshot:merged,blockPayloads:doc.persistenceBlockPayloads(merged)});
  expect(recovered.readPixel(id,0,0)).toEqual([20,2,3,255]);
  expect(recovered.getTileValue(id,1,0)).toEqual(oldValue);
 });
 it('replays newer strokes over a patch, supersedes them on a second patch and handles full replacement',()=>{
  const doc=new CoreDocument({width:512,height:256}),id=doc.defaultRasterLayerId;
  ink(doc,id,[0,1]);let tx=doc.begin('patch');tx.patchLayerRasterTiles(id,['0,0'],children());tx.commit();
  ink(doc,id,[0]);
  expect(doc.rasterReplayPlan().operations.filter(op=>op.kind==='brush.stroke')).toHaveLength(2);
  expect(doc.readBaseRasterTiles(id,doc.head,'replay')).toHaveLength(4);
  tx=doc.begin('erase the block');tx.patchLayerRasterTiles(id,['0,0'],children().map(t=>({...t,pixels:new Uint8Array(128*128*4)})));tx.commit();
  expect(doc.readPixel(id,0,0)).toEqual([0,0,0,0]);
  expect(doc.rasterReplayPlan().operations.filter(op=>op.kind==='brush.stroke')).toHaveLength(1);
  tx=doc.begin('full replacement');tx.replaceLayerRasterTiles(id,[]);tx.commit();
  expect(doc.rasterReplayPlan().operations.filter(op=>op.kind==='brush.stroke')).toHaveLength(0);
 });
 it('requires complete neighbors and rejects malformed patches before committing any data',()=>{
  const doc=new CoreDocument({width:520,height:300}),id=doc.defaultRasterLayerId,head=doc.head;
  for(const [blocks,tiles] of [
   [['0,0'],children().slice(0,3)],
   [['0,0','0,0'],children()],
   [['00,0'],children()],
   [['3,0'],children()],
   [['0,0'],[...children().slice(0,3),{key:'2,0',pixels:bytes()}]]
  ] as const){
   const tx=doc.begin('invalid');expect(()=>tx.patchLayerRasterTiles(id,blocks,tiles)).toThrow();tx.cancel();
   expect(doc.head).toBe(head);expect(doc.canonicalBlockCount).toBe(0);
  }
  const tile=bytes(110);tile.set([7,8,9,128],(43*128+7)*4);
  const tx=doc.begin('right bottom edge');tx.patchLayerRasterTiles(id,['2,1'],[{key:'4,2',pixels:tile}]);tx.commit();
  expect(doc.readResolvedBlock(id,2,1)).toHaveLength(8*44*4);
  expect(doc.readPixel(id,519,299)).toEqual([7,8,9,128]);
 });
});

it('keeps unchanged snapshot IDs across commits and recovery, including an erased sibling',()=>{
 const doc=new CoreDocument({width:513,height:257}),id=doc.defaultRasterLayerId;
 const base=doc.capturePersistenceSnapshot(),packets:CoreRecoveryPacketV1[]=[];
 const pixels=new Uint8Array(513*257*4).fill(177);
 for(let i=0;i<3;i++){
  pixels[1024]=i;
  if(i===2)for(let y=0;y<257;y++)pixels.fill(0,(y*513+512)*4,(y*513+513)*4);
  const tx=doc.begin('snapshot');tx.replaceLayerRaster(id,pixels);
  const receipt=tx.commit();
  if(i)expect(receipt.changedBlockIds).toHaveLength(1);
  packets.push(doc.captureRecoveryPacket(receipt.persistence));
 }
 const merged=mergeCoreRecovery(base,packets,doc.head);
 const reopened=CoreDocument.restore({snapshot:merged,blockPayloads:doc.persistenceBlockPayloads(merged)});
 expect(reopened.readBaseRasterPixels(id).every((v,i)=>v===pixels[i])).toBe(true);
 reopened.undo();expect(reopened.readPixel(id,512,0)).toEqual([177,177,177,177]);
});

it('transfers only mutable copies and can retry after detachment or a later edit',()=>{
 const d=new CoreDocument({width:512,height:256}),id=d.defaultRasterLayerId;
 const image=new Uint8Array(512*256*4).fill(63);
 image[0]=111;
 const tx=d.begin('mixed and flat');tx.replaceLayerRaster(id,image);
 const packet=d.captureRecoveryPacket(tx.commit().persistence),snap=d.capturePersistenceSnapshot();
 const copies=[...d.blockTransfers(packet)];
 expect(copies.filter(c=>'solid' in c)).toHaveLength(1);
 for(const item of copies)if('bytes' in item)(globalThis as unknown as { structuredClone: (v: Uint8Array, o: {transfer: ArrayBuffer[]}) => unknown }).structuredClone(item.bytes,{transfer:[item.bytes.buffer as ArrayBuffer]});
 const next=d.begin('later edit');next.setPixel(id,0,0,[255,1,1,255]);next.commit();
 const retry=new Map([...d.blockTransfers(snap)].map(block=>[block.id,'bytes' in block?block.bytes:new Uint8Array(new Uint32Array(block.length/4).fill(block.solid).buffer)]));
 const saved=CoreDocument.restore({snapshot:snap,blockPayloads:retry});
 expect(saved.readPixel(id,0,0)).toEqual([111,63,63,63]);
 expect(saved.readPixel(id,300,0)).toEqual([63,63,63,63]);
 expect(d.readPixel(id,0,0)).toEqual([255,1,1,255]);
});

it('keeps aligned, unaligned, transparent RGB and trimmed snapshot edges exact',()=>{
 const d=new CoreDocument({width:257,height:257}),id=d.defaultRasterLayerId;
 const full=new Uint8Array(257*257*4).fill(17);
 full.fill(0,-4);full[full.length-4]=127;
 const write=(bytes:Uint8Array)=>{
  const tx=d.begin('replace');tx.replaceLayerRaster(id,bytes);
  const r=tx.commit();
  expect(d.readBaseRasterPixels(id).every((v,i)=>v===bytes[i])).toBe(true);
  return r;
 };
 const first=write(full);
 expect(write(full).changedBlockIds).toHaveLength(0);
 full[full.length-4]=64;
 const last=write(full);
 expect(last.changedBlockIds).toHaveLength(1);
 const patch=d.rasterTransition(last.revision.parentIds[0]!,last.revision.id);
 expect(patch?.tiles.map(t=>t.key)).toEqual(['2,2']);
 expect(patch?.tiles[0]?.pixels[0]).toBe(64);
 expect(d.rasterTransition(first.revision.id,last.revision.id)).toBeUndefined();
 const odd=new Uint8Array(full.length+1).subarray(1);
 odd.set(full);write(odd);
 const erase=write(new Uint8Array(full.length));
 expect(erase.changedBlockIds).toHaveLength(0);
 d.undo();expect(d.readPixel(id,256,256)).toEqual([64,0,0,0]);
});

describe('packed edges and bounded navigation',()=>{
 it('round trips padded strips, including transparent RGB and nonuniform corners',()=>{
  const d=new CoreDocument({width:517,height:300}),id=d.defaultRasterLayerId;
  const pixels=new Uint8Array(517*300*4);
  new Uint32Array(pixels.buffer).fill(27);
  const tx=d.begin('flat');tx.replaceLayerRaster(id,pixels);tx.commit();
  expect(d.canonicalRasterBytes).toBe(2*4+4*12);
  const snapshot=d.capturePersistenceSnapshot();
  const reopened=CoreDocument.restore({snapshot,blockPayloads:d.persistenceBlockPayloads(snapshot)});
  expect(reopened.readBaseRasterPixels(id).every((b,i)=>b===pixels[i])).toBe(true);
  expect(reopened.readPixel(id,516,299)).toEqual([27,0,0,0]);
  const diff=reopened.begin('corner');pixels[pixels.length-2]=67;
  diff.replaceLayerRaster(id,pixels);
  expect(diff.commit().changedBlockIds).toHaveLength(1);
  expect(reopened.readPixel(id,516,299)).toEqual([27,0,67,0]);
 });
 it('coalesces a verified chain after cache eviction with one uniform payload',()=>{
  const d=new CoreDocument({width:2304,height:2048}),id=d.defaultRasterLayerId,from=d.head;
  const replace=(v:number)=>{const tx=d.begin('fill');tx.replaceLayerRaster(id,new Uint8Array(2304*2048*4).fill(v));return tx.commit().revision.id;};
  const mid=replace(47),to=replace(65);
  expect(d.rasterTransition(from,to)).toBeUndefined();
  const forward=d.rasterTransition(from,to,[mid])!;
  expect(forward.tiles.length).toBe(288);
  expect(new Set(forward.tiles.map(t=>t.pixels.buffer)).size).toBe(1);
  expect(forward.tiles.every(t=>t.solid===0x41414141)).toBe(true);
  expect(d.rasterTransition(to,from,[mid])?.tiles.every(t=>t.solid===0)).toBe(true);
  const other=d.addRasterLayerAbove(id).receipt.revision.id;
  expect(d.rasterTransition(mid,other,[to])).toBeUndefined();
 });
 it('transfers a dense patch without detaching the authoritative raster',()=>{
   const width=2051,height=2048,d=new CoreDocument({width,height}),id=d.defaultRasterLayerId;
   const from=d.head,tx=d.begin('dense effect'),pixels=new Uint8Array(width*height*4);
   for(let i=0;i<pixels.length;i+=4){pixels[i]=i/4%251;pixels[i+3]=255;}
   tx.replaceLayerRaster(id,pixels);
   const to=tx.commit().revision.id;
   expect(d.rasterTransition(from,to)).toBeUndefined();
   const patch=d.rasterTransition(from,to,[],true)!;
   expect(patch.transient).toBe(true);
   expect(patch.tiles).toHaveLength(272);
   const buffer=patch.tiles[0]!.pixels.buffer as ArrayBuffer;
   const result=structuredClone(patch,{transfer:[buffer]});
   expect(buffer.byteLength).toBe(0);
   const last=result.tiles.find(t=>t.key==='16,15')!.pixels;
   expect(last[127*512+8]).toBe(pixels.at(-4));
   expect(last[127*512+15]).toBe(0);
   expect(d.readPixel(id,width-1,height-1)).toEqual([...pixels.slice(-4)]);
   expect(d.rasterTransition(to,from,[],true)?.tiles.every(t=>t.solid===0)).toBe(true);
   const spare=new Uint8Array(result.tiles.length*128*128*4).fill(232);
   const merge=d.rasterTransitionSteps(from,to,[],true,()=>spare.buffer);
   const original=d.baseRasterSteps(id,to);
   expect(original.next().done).toBe(false);
   let item=merge.next();
   expect(item.done).toBe(false);
   d.undo(); // The immutable read and the patch both started at 'to'.
   while(!item.done)item=merge.next();
   const projected=item.value!;
   expect(projected.storage).toBe(spare.buffer);
   expect(projected.tiles.find(t=>t.key==='16,15')!.pixels[127*512+15]).toBe(0);
   let read=original.next();
   while(!read.done)read=original.next();
   expect(read.value.at(-4)).toBe(pixels.at(-4));
   expect(d.readPixel(id,width-1,height-1)).toEqual([0,0,0,0]);
 });
 it('protects the replay index from callers and separates branches',()=>{
   const d=new CoreDocument({width:256,height:256}),id=d.defaultRasterLayerId;
   ink(d,id,[0]);const a=d.head,cached=d.rasterReplayPlan();
   cached.operations.length=0;cached.seededLayers.add(id);
   d.undo();ink(d,id,[0]);
   expect(d.rasterReplayPlan().operations[0]?.key).not.toEqual(d.rasterReplayPlan(a).operations[0]?.key);
   expect(d.rasterReplayPlan(a).seededLayers.size).toBe(0);
   expect(d.rasterReplayPlan(a).operations.length).toBe(1);
 });
});

it('reads the original edge tile after edits and offers an exact padded worker transfer',()=>{
 const doc=new CoreDocument({width:259,height:134}),id=doc.defaultRasterLayerId;
 const layer=new Uint8Array(259*134*4).fill(145);
 const tx=doc.begin('padded');tx.replaceLayerRaster(id,layer);tx.commit();
 const read=doc.baseTileReader(id),snapshot=doc.capturePersistenceSnapshot();
 const compact=[...doc.blockTransfers(snapshot,true)];
 expect(compact).toHaveLength(2);
 expect(compact).toContainEqual(expect.objectContaining({solid:0x91919191,width:3,height:134}));
 const next=doc.begin('newer');next.setPixel(id,256,128,[1,2,3,4]);next.commit();
 const tile=new Uint8Array(128*128*4).fill(99);
 expect(read(2,1,tile)).toBe(true);
 const expected=new Uint8Array(tile.length);
 for(let row=0;row<6;row++)expected.fill(145,row*512,row*512+12);
 expect(tile).toEqual(expected);
 expect(doc.readPixel(id,256,128)).toEqual([1,2,3,4]);
});

it('keeps right and bottom swatches compact after the recent history cache is gone',()=>{
 const d=new CoreDocument({width:517,height:291}),id=d.defaultRasterLayerId,from=d.head;
 const pixels=new Uint8Array(517*291*4),word=new Uint32Array(Uint8Array.of(22,33,44,255).buffer)[0]!;
 new Uint32Array(pixels.buffer).fill(word);
 const tx=d.begin('full sheet');tx.replaceLayerRaster(id,pixels);tx.commit();
 const patch=d.rasterTransition(from,d.head,[],true)!;
 expect(new Set(patch.tiles.map(t=>t.pixels.buffer)).size).toBe(4);
 expect(patch.tiles.every(t=>(t.solid??t.clippedSolid)===word)).toBe(true);
 const corner=patch.tiles.find(t=>t.key==='4,2')!;
 expect(corner.clippedSolid).toBe(word);
 expect(corner.pixels[(34*128+4)*4]).toBe(22);
 expect(corner.pixels[(34*128+5)*4]).toBe(0);
 expect(corner.pixels[(35*128)*4]).toBe(0);
});

describe('immutable layer plane for native transforms',()=>{
 it('projects a partial edge and soft alpha from a frozen revision with one scratch buffer',()=>{
  const width=577,height=533,doc=new CoreDocument({width,height}),id=doc.defaultRasterLayerId;
  const pixels=new Uint8Array(width*height*4);
  pixels.set([144,0,12,0],0);
  pixels.set([144,3,2,127],(2*width+260)*4);
  pixels.set([144,3,2,1],(512*width+5)*4);
  pixels.set([244,4,22,13],(500*width+576)*4);
  const tx=doc.begin('alpha');tx.replaceLayerRaster(id,pixels);tx.commit();
  const layer=doc.resolvedPlane(id)!;
  expect(layer.bounds).toEqual({x:5,y:2,width:572,height:511});
  ink(doc,id,[0]);
  expect(doc.resolvedPlane(id)).toBeUndefined();
  const dest=new Uint8Array(pixels.length),scratch=new Uint8Array(256*256*4);
  for(let i=0;i<layer.count;i++){
    const {x,y,width:w,height:h}=layer.copy(i,scratch)!;
    for(let j=0;j<h;j++)dest.set(scratch.subarray(j*1024,j*1024+w*4),((y+j)*width+x)*4);
    scratch.fill(0);
  }
  expect(dest.every((v,i)=>v===pixels[i])).toBe(true);
  doc.undo();
  expect(doc.readPixel(id,576,500)).toEqual([244,4,22,13]);
 });
 it('separates flat, padded and unpainted blocks including invisible RGB',()=>{
  const width=537,height=305,doc=new CoreDocument({width,height}),id=doc.defaultRasterLayerId;
  const pixels=new Uint8Array(width*height*4);
  for(const a of [0,1,255]){
    for(let i=0;i<pixels.length;i+=4){pixels[i]=244;pixels[i+3]=a;}
    const tx=doc.begin('flat');tx.replaceLayerRaster(id,pixels);tx.commit();
    const plane=doc.resolvedPlane(id)!;
    expect(plane.bounds).toEqual(a?{x:0,y:0,width,height}:null);
    let area=0;
    const scratch=new Uint8Array(256*256*4);
    for(let i=0;i<plane.count;i++){
      const rect=plane.copy(i,scratch,true);
      if(!rect)continue;
      const {width:w,height:h}=rect;
      expect(scratch[((h-1)*256+w-1)*4+3]).toBe(a);
      area+=w*h;
    }
    expect(area).toBe(a?width*height:0);
  }
 });
});

it('packs a dense replay into a disposable page without sharing its storage with snapshots',()=>{
 const width=1541,height=1303,d=new CoreDocument({width,height}),id=d.defaultRasterLayerId;
 const pixels=new Uint8Array(width*height*4);
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
   // An empty cell, a cell with hidden RGB, and a clipped right/bottom edge.
   if(x<128&&y<128)continue;
   const i=(y*width+x)*4;
   pixels[i]=x%251;pixels[i+1]=y%251;pixels[i+2]=119;
   if(y>=128||x>=256)pixels[i+3]=255;
 }
 const tx=d.begin('replay');tx.replaceLayerRaster(id,pixels);tx.commit();
 const ordinary=d.readBaseRasterTiles(id,d.head,'replay');
 const packed=d.readBaseRasterTiles(id,d.head,'replay',undefined,true);
 expect(ordinary.length).toBe(13*11-1);
 expect(new Set(ordinary.map(t=>t.pixels.buffer)).size).toBe(ordinary.length);
 expect(new Set(packed.map(t=>t.pixels.buffer)).size).toBe(1);
 const first=packed[0]!.pixels.buffer as ArrayBuffer;
 expect(first.byteLength).toBe(13*11*128*128*4);
 expect(packed.map(t=>t.key)).toEqual(ordinary.map(t=>t.key));
 for(let i=0;i<packed.length;i++){
   const a=packed[i]!.pixels,b=ordinary[i]!.pixels;
   expect(a.every((v,k)=>v===b[k])).toBe(true);
 }
 structuredClone(first,{transfer:[first]});
 expect(first.byteLength).toBe(0);
 expect(d.readPixel(id,width-1,height-1)).toEqual([...pixels.slice(-4)]);
 expect(d.readPixel(id,129,12)).toEqual([129,12,119,0]);
});
