import {expect,it} from 'vitest';
import {CoreDocument,type LayerId} from '@illustro/core';
import {boundaries} from './boundaries';

it('skips empty layers but keeps partial edge blocks, non-baked strokes and Undo',async()=>{
 const doc=new CoreDocument({width:521,height:264}),id=doc.defaultRasterLayerId;
 const add=doc.begin('blank'),blank=add.addRasterLayerAbove(id);add.commit();
 const tx=doc.begin('base');
 const pixels=new Uint8Array(521*264*4);
 const edge=pixels.length-1;
 pixels[edge]=255;
 tx.replaceLayerRaster(id,pixels);
 tx.commit();
 const calls:LayerId[]=[];
 const read=async(key:LayerId)=>{calls.push(key);return key===id?pixels:new Uint8Array(pixels.length);};
 const run=()=>boundaries(doc,[id,blank],blank,null,read,false);
 expect((await run())[edge]).toBe(255);
 expect(calls).toEqual([id]);
 const edit=doc.begin('ink');
 edit.recordRasterOperation(blank,{kind:'brush.stroke',schemaVersion:1,parameters:{}},
   [{tileX:1,tileY:0,bounds:{x0:0,y0:0,x1:256,y1:256},workUnits:1,commandIndices:[0]}]);
 edit.commit();
 const semantic=new Uint8Array(pixels.length);semantic[4*257+3]=80;
 const merged=await boundaries(doc,[id,blank],blank,semantic,read,false);
 expect(merged[edge]).toBe(255);expect(merged[4*257+3]).toBe(255);
 doc.undo();
 expect((await run())[4*257+3]).toBe(0);
 expect(calls).not.toContain(blank);
});

it('invalidates the reference when an unselected clipping base changes',async()=>{
 const doc=new CoreDocument({width:16,height:16}),id=doc.defaultRasterLayerId;
 const add=doc.begin('add'),upper=add.addRasterLayerAbove(id);add.commit();
 const draw=doc.begin('ink');draw.setPixel(upper,8,8,[0,0,0,190]);draw.commit();
 const clip=doc.begin('clip');clip.setLayerClipping(upper,true);clip.commit();
 const read=async(key:LayerId)=>doc.readBaseRasterPixels(key);
 const run=async()=>boundaries(doc,[upper],id,await read(id),read,false);
 const pixel=(8*16+8)*4+3;
 expect((await run())[pixel]).toBe(0);
 const paint=doc.begin('base');paint.setPixel(id,8,8,[50,10,0,255]);paint.commit();
 expect((await run())[pixel]).toBe(255);
});

it('transfers only line bounds across layers and clears removed ink before replacing a cropped tile',async()=>{
 const {boundaryExtents,joinSource,splitSource,recordBoundary,occupiedBlocks}=await import('./sourceBlocks');
 const {fillBoundaries}=await import('./pixels');
 const width=639,height=521,doc=new CoreDocument({width,height}),id=doc.defaultRasterLayerId;
 const add=doc.begin('layers'),upper=add.addRasterLayerAbove(id);add.commit();
 const paint=doc.begin('ink');
 for(let x=215;x<=277;x++)if(x!==256)paint.setPixel(id,x,255,[20,16,33,8]);
 paint.setPixel(upper,215,253,[100,5,14,11]);paint.setPixel(upper,638,520,[0,0,0,255]);
 paint.commit();
 const read=async(key:LayerId)=>doc.readBaseRasterPixels(key);
 const run=()=>boundaries(doc,[id,upper],id,null,read,false);
 const first=await run(),pieces=splitSource(first,width,height)!;
 expect(pieces.reduce((n,p)=>n+p.rgba.byteLength,0)).toBe((41*3+21+1)*4);
 const joined=joinSource(pieces,width,height);
 expect(joined.every((n,i)=>n===first[i])).toBe(true);
 const extents=boundaryExtents(first)!,occupied=new Set(occupiedBlocks(first)!);
 const partial=fillBoundaries(first,width,height,15,8,[],true,{occupied,side:256,extents});
 const full=fillBoundaries(first,width,height,15,8,[],true);
 expect(partial.walls.every((v,i)=>v===full.walls[i])).toBe(true);
 expect(partial.candidates).toEqual(full.candidates);
 const erase=doc.begin('erase');erase.setPixel(upper,215,253,[0,0,0,0]);erase.setPixel(upper,638,520,[0,0,0,0]);erase.commit();
 const second=await run();
 const dirty=recordBoundary(second,width,height,new Set(occupiedBlocks(second)!),first,boundaryExtents(second));
 expect(dirty).toEqual([0,8]);
 const patch=splitSource(second,width,height,dirty)!;
 expect(patch[1]!.rgba.byteLength).toBe(0);
 const changed=joinSource(patch,width,height,joined);
 expect(changed.every((v,i)=>v===second[i])).toBe(true);
});
