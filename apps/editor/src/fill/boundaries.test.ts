import {expect,it} from 'vitest';
import {CoreDocument,type LayerId} from '@illustro/core';
import {boundaries} from './boundaries';
import {BoundaryWindow,boundaryPixels,boundaryExtents,occupiedBlocks,splitSource,joinSource,recordBoundary} from './sourceBlocks';
import {fillRasterReader} from './rasterInput';
import {runFill} from './run';

it('transfers only changed blocks when the window moves, including deletions outside the new window',()=>{
 const width=1240,height=780,first=new BoundaryWindow(128,128,384,128,width,height);
 const second=new BoundaryWindow(256,128,128,128,width,height);
 const third=new BoundaryWindow(256,128,128,128,width,height);
 for(const image of [first,second,third]){
  for(let x=272;x<=286;x++)image.data[((175-image.y)*image.w+x-image.x)*4+3]=255;
 }
 first.data[((178-128)*384+135-128)*4+3]=255;
 third.data[((175-128)*128+280-256)*4]=173;
 const bounds=new Uint32Array(5*4*4);
 bounds.set([135,178,136,179,272,175,287,176]);
 recordBoundary(first,width,height,new Set([0,1]),undefined,bounds);
 const row=bounds.slice();row.fill(0,0,4);
 let dirty=recordBoundary(second,width,height,new Set([1]),first,row);
 expect(dirty).toEqual([0]);
 const pieces=splitSource(second,width,height,dirty)!;
 expect(pieces[0]!.rgba).toHaveLength(0);
 const buffer=joinSource(pieces,width,height,first.pixels.slice());
 expect(buffer.every((v,i)=>v===second.pixels[i])).toBe(true);
 dirty=recordBoundary(third,width,height,new Set([1]),second,row);
 expect(dirty).toEqual([1]);
 joinSource(splitSource(third,width,height,dirty)!,width,height,buffer);
 expect(buffer.every((v,i)=>v===third.pixels[i])).toBe(true);
});

it('keeps small active references local and reconstructs exact full pixels on demand',async()=>{
 const width=1201,height=932,doc=new CoreDocument({width,height}),id=doc.defaultRasterLayerId;
 const capture=async()=>{
  const read=fillRasterReader(doc,[id],id,true,async()=>null,async()=>null);
  const raw=await read(id);
  return {read,raw,image:await boundaries(doc,[id],id,raw,read,true,true)};
 };
 const blank=await capture();
 expect(blank.image).toBeInstanceOf(BoundaryWindow);
 expect((blank.image as BoundaryWindow).data).toHaveLength(0);
 const tx=doc.begin('short mark');
 for(let x=488;x<560;x++)tx.setPixel(id,x,412,[19,51,84,x===488?1:182]);
 tx.commit();
 const {raw,image,read}=await capture();
 if(!(image instanceof BoundaryWindow))throw Error('Expected a local reference');
 expect(image.data.length).toBeLessThanOrEqual(512*256*4);
 expect([image.x,image.y]).toEqual([256,256]);
 const settings={method:'line' as const,tolerance:15,gap:19,autoGap:true,underpaint:true,opacity:1,
  color:'#144966',erase:false,contiguous:true,closedOnly:false};
 const job={type:'fill' as const,source:image,width,height,settings,target:raw,points:[{x:1100,y:15}],
  selection:null,alphaLocked:false,graph:null,output:'pixels' as const,sparse:true};
 await runFill({type:'prepare-lines',source:image,width,height,settings});
 expect((await runFill(job)).runs).toEqual(Uint32Array.of(0,0,width,height,255));
 const sparse=splitSource(image,width,height)!;
 expect(sparse.reduce((sum,t)=>sum+t.rgba.length,0)).toBe(72*4);
 const full=boundaryPixels(image);
 expect(await boundaries(doc,[id],id,raw,read,true)).toBe(full);
 expect(occupiedBlocks(full)).toEqual([6,7]);
 expect(boundaryExtents(full)).toEqual(boundaryExtents(image.data));
 expect(full[(412*width+488)*4+3]).toBe(255);
 expect(sparse).toEqual(splitSource(full,width,height));
 const roundTrip=joinSource(sparse,width,height);
 expect(full.every((v,i)=>v===roundTrip[i]&&v===(i%4===3&&raw![i]?255:0))).toBe(true);
 const edge=doc.begin('edge');edge.setPixel(id,width-1,height-1,[28,51,64,147]);edge.commit();
 const changed=await capture();
 expect(changed.image).toBeInstanceOf(Uint8Array);
 expect(boundaryPixels(changed.image).at(-1)).toBe(255);
 doc.undo();
 const again=await capture();
 expect(boundaryPixels(again.image).every((v,i)=>v===full[i])).toBe(true);
});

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

it('keeps a merged line capture local and expands to the same pixels across layers, crops and Undo',async()=>{
 const width=1601,height=1409,doc=new CoreDocument({width,height}),id=doc.defaultRasterLayerId;
 const add=doc.begin('layers'),top=add.addRasterLayerAbove(id);add.commit();
 const seed=doc.begin('small marks');
 seed.setPixel(id,504,512,[18,73,105,121]);
 seed.setPixel(top,526,560,[18,73,105,1]);
 seed.commit();
 const capture=async()=>{
  const read=fillRasterReader(doc,[id,top],top,false,async()=>null,async()=>null);
  return boundaries(doc,[id,top],top,await read(top),read,false,true);
 };
 const first=await capture();
 if(!(first instanceof BoundaryWindow))throw Error('Expected a local merged reference');
 expect([first.x,first.y,first.w,first.h]).toEqual([256,512,512,256]);
 const output=boundaryPixels(first);
 expect(output[4*(512*width+504)+3]).toBe(255);
 expect(output[4*(560*width+526)+3]).toBe(255);
 expect(output.every((v,i)=>!v||i===4*(512*width+504)+3||i===4*(560*width+526)+3)).toBe(true);
 const edge=doc.begin('extend to a distant corner');
 edge.setPixel(top,width-1,height-1,[71,21,42,127]);edge.commit();
 const next=await capture();
 expect(next).toBeInstanceOf(Uint8Array);
 expect(boundaryPixels(next).at(-1)).toBe(255);
 doc.undo();
 const restored=await capture();
 expect(restored).toBeInstanceOf(BoundaryWindow);
 expect(boundaryPixels(restored).every((v,i)=>v===output[i])).toBe(true);
});
