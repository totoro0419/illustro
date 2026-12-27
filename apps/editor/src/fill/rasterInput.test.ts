import {readRasterRegion} from '../selection/tileCapture';
import {expect,it,vi} from 'vitest';
import {CoreDocument,type LayerId} from '@illustro/core';
import {paintRuns} from './paintRuns';
import {fillRasterReader} from './rasterInput';
import type {TileReadRequest} from '../gpuReadback';

function ink(doc:CoreDocument,id:LayerId,tileX:number,tileY:number,x0:number,y0:number){
 const edit=doc.begin('ink');
 edit.recordRasterOperation(id,{kind:'brush.stroke',schemaVersion:1,parameters:{}},[
  {tileX,tileY,bounds:{x0,y0,x1:x0+1,y1:y0+1},workUnits:1,commandIndices:[0]}
 ]);
 edit.commit();
}
it('reads two brush layers together and keeps the other children of a painted block',async()=>{
 const width=391,height=273,doc=new CoreDocument({width,height}),id=doc.defaultRasterLayerId;
 const seed=doc.begin('seed'),base=new Uint8Array(width*height*4);
 base[3]=128;
 seed.replaceLayerRaster(id,base);seed.commit();
 const add=doc.begin('blank'),second=add.addRasterLayerAbove(id);add.commit();
 ink(doc,id,0,0,130,4);ink(doc,id,0,0,131,5);ink(doc,second,1,1,134,16);
 const batch=vi.fn(async(req:readonly TileReadRequest[])=>req.map(tile=>({...tile,
   pixels:new Uint8Array(128*128*4).fill(tile.key==='1,0'?110:75)})));
 const fallback=vi.fn(async()=>null);
 const read=fillRasterReader(doc,[id,second],id,false,fallback,batch);
 const a=await read(id),b=await read(second);
 expect(batch).toHaveBeenCalledTimes(1);expect(fallback).not.toHaveBeenCalled();
 expect(batch.mock.calls[0]![0].map(t=>t.key)).toEqual(['1,0','3,2']);
 expect(a![3]).toBe(128);expect(a![(width*4+130)*4+3]).toBe(110);
 expect(b!.at(-1)).toBe(75);expect(b![4*(256*width+383)]).toBe(0);
});
it('avoids renderer round trips for resolved tiles and never treats a pending stroke as resolved',async()=>{
 const doc=new CoreDocument({width:640,height:512}),id=doc.defaultRasterLayerId;
 const fallback=vi.fn(async()=>Uint8Array.of(1)),batch=vi.fn(async()=>null);
 const read=()=>fillRasterReader(doc,[id],id,true,fallback,batch)(id);
 expect((await read())?.length).toBe(640*512*4);
 expect(batch).not.toHaveBeenCalled();expect(fallback).not.toHaveBeenCalled();
 ink(doc,id,0,0,2,2);
 expect(await read()).toEqual(Uint8Array.of(1));
 expect(batch).toHaveBeenCalledTimes(1);expect(fallback).toHaveBeenCalledTimes(1);
 const stale=fillRasterReader(doc,[id],id,true,fallback,batch);
 doc.undo();
 await expect(stale(id)).rejects.toThrow('参照する絵が変わりました');
});
it('retains the dense layer path above the single batch budget',async()=>{
 const doc=new CoreDocument({width:641,height:641}),id=doc.defaultRasterLayerId;
 for(let y=0;y<5;y++)for(let x=0;x<4;x++)ink(doc,id,x>>1,y>>1,(x&1)*128,(y&1)*128);
 const batch=vi.fn(async()=>null);
 const read=fillRasterReader(doc,[id],id,true,async()=>Uint8Array.of(47),batch);
 expect(await read(id)).toEqual(Uint8Array.of(47));expect(batch).not.toHaveBeenCalled();
});


it('matches every byte of flat and mixed tile fills, keeps frozen targets for adjustment and refuses unbaked ink',()=>{
 const width=531,height=293,doc=new CoreDocument({width,height}),id=doc.defaultRasterLayerId;
 const input=new Uint8Array(width*height*4),lines=new Uint8Array(input.length);
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  const i=(y*width+x)*4;
  if(x<256)input.set([18,36,54,255],i);
  if(x===303){input.set([71,20,13,255],i);lines.set([34,59,16,112],i);}
  if(x===530)input.set([49,25,18,0],i);
 }
 const edit=doc.begin('seed');edit.replaceLayerRaster(id,input);edit.commit();
 const read=doc.resolvedRasterReader(id)!;
 expect(typeof read(0,0)).toBe('number');
 expect(()=>read(-1,0)).toThrow('invalid raster tile');
 const settings={method:'line' as const,underpaint:true,tolerance:15,gap:0,opacity:1,color:'#123065',erase:false,contiguous:true,closedOnly:false};
 const raw=doc.readBaseRasterPixels(id);
 for(const runs of [Uint32Array.of(0,0,width,height,255),Uint32Array.of(288,4,63,80,156),Uint32Array.of(512,256,18,37,255)]){
  const expected=paintRuns(raw,width,height,runs,settings,false,lines)!;
  const actual=paintRuns(read,width,height,runs,settings,false,lines)!;
  expect(actual.changed).toEqual(expected.changed);
  expect(actual.blocks).toEqual(expected.blocks);
  for(const side of ['previous','next'] as const){
   expect(actual[side].length).toBe(expected[side].length);
   actual[side].forEach((tile,i)=>{
    const other=expected[side][i]!;
    expect([tile.key,tile.solid]).toEqual([other.key,other.solid]);
    expect(tile.pixels.every((v,i)=>v===other.pixels[i])).toBe(true);
   });
  }
  const tx=doc.begin('paint');tx.patchLayerRasterTiles(id,actual.blocks,actual.next);tx.commit();
  const redo=doc.readBaseRasterPixels(id);
  doc.undo();expect(doc.readBaseRasterPixels(id).every((v,i)=>v===raw[i])).toBe(true);
  doc.redo();expect(doc.readBaseRasterPixels(id).every((v,i)=>v===redo[i])).toBe(true);
  doc.undo();
 }
 ink(doc,id,0,0,0,0);
 expect(doc.resolvedRasterReader(id)).toBeUndefined();
 expect(typeof read(0,0)).toBe('number');
});

it('rebuilds a crop from frozen base blocks and just the children with overlapping ink',async()=>{
 const width=531,height=379,doc=new CoreDocument({width,height}),id=doc.defaultRasterLayerId;
 const seed=doc.begin('pattern'),base=new Uint8Array(width*height*4);
 for(let p=0;p<base.length;p+=4)base.set([p%249,15,51,p%7===0?0:255],p);
 seed.replaceLayerRaster(id,base);seed.commit();
 ink(doc,id,1,1,32,10);
 ink(doc,id,0,0,1,1);
 const area={x:118,y:155,width:413,height:209};
 const plan=doc.rasterRegion(id,area)!;
 expect(plan.missing).toEqual(['2,2']);
 const pending=new Uint8Array(128*128*4);
 for(let y=256;y<height;y++)
  pending.set(base.subarray((y*width+256)*4,(y*width+384)*4),(y-256)*512);
 pending.set([101,203,1,0],(10*128+32)*4);
 const request=vi.fn(async(rows:readonly TileReadRequest[])=>rows.map(row=>({...row,pixels:pending})));
 const host={remote:true,backend:{tiles:new Map(),readTiles:request},drain:vi.fn(async()=>{}),inspect:vi.fn(async()=>{})};
 const cropped=await readRasterRegion(host,plan,area,()=>true);
 expect(request).toHaveBeenCalledTimes(1);
 expect(host.drain).toHaveBeenCalledWith(false);
 base.set([101,203,1,0],(266*width+288)*4);
 for(let y=0;y<area.height;y++){
  const start=((y+area.y)*width+area.x)*4;
  expect(cropped.subarray(y*area.width*4,(y+1)*area.width*4).every((v,i)=>v===base[start+i])).toBe(true);
 }
 const corner={x:513,y:233,width:18,height:141};
 await readRasterRegion(host,doc.rasterRegion(id,corner)!,corner,()=>true);
 expect(request).toHaveBeenCalledTimes(1);expect(host.drain).toHaveBeenCalledTimes(1);
 await expect(readRasterRegion(host,plan,area,()=>false)).rejects.toThrow(/変更/);
 expect(()=>doc.rasterRegion(id,{...area,width:area.width+1})).toThrow();
});
