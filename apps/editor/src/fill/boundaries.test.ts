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
