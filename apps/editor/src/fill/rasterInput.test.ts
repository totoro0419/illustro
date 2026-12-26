import {expect,it,vi} from 'vitest';
import {CoreDocument,type LayerId} from '@illustro/core';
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
