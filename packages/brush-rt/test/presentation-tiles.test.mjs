import test from 'node:test';
import assert from 'node:assert/strict';
import {workTileRect,reserveBlankWindow,reserveComposite,fitComposite,denseTileRect,opaquePatch,stampOpaque,tilePages,ATLAS_TILES,ATLAS_SIZE,captureTilePages,replacedCells} from '../dist/rt/presentation-tiles.mjs';
import {StrokeOverlay,toDocument} from '../dist/rt/stroke-overlay.mjs';

test('full clears need proof for all tiles including the linework blitted afterwards',()=>{
 const draws=[];
 const mock={width:240,height:200,liveTarget:{f:{}},gl:{
  bindFramebuffer(){},enable(){},disable(){},clearColor(){},scissor(...args){draws.push(args);},clear(){draws.push('clear');}
 },presentationPyramid:{invalidate(){}}};
 const keys=new Set(['0,0','1,0','0,1','1,1']);
 const layer={rgb:[255,80,20],runs:[0,0,240,128,255,128,128,112,72,255]};
 stampOpaque(mock,layer,keys,true);
 assert.deepEqual(draws,['clear']);
 draws.length=0;
 stampOpaque(mock,layer,keys);
 assert.deepEqual(draws,[[0,72,240,128],'clear',[128,0,112,72],'clear']);
 draws.length=0;keys.delete('0,1');
 stampOpaque(mock,layer,keys,true);
 assert.deepEqual(draws,[[0,72,240,128],'clear',[128,0,112,72],'clear']);
});

test('stamps and dense clears address a cropped target in GL coordinates',()=>{
 const draws=[];
 const b={width:3000,height:3000,liveTarget:{x:1400,y:1076,w:1024,h:1024,f:{}},gl:{
  bindFramebuffer(){},enable(){},disable(){},clearColor(){},scissor(...args){draws.push(args);},clear(){}
 },presentationPyramid:{invalidate(){}}};
 const keys=new Set(['12,8','13,8']);
 const layer={rgb:[114,19,81],runs:[1536,1024,128,128,255,1664,1024,128,128,255]};
 stampOpaque(b,layer,keys,true);
 assert.deepEqual(draws,[[136,772,256,128]]);
 draws.length=0;
 stampOpaque(b,layer,keys);
 assert.deepEqual(draws,[[136,772,128,128],[264,772,128,128]]);
});

test('transport covers document corners and partial edge tiles independently of the viewport',()=>{
 const pages=tilePages(['0,0','31,0','0,31','31,31','32,32','-1,0'],4000,4000);
 assert.deepEqual(pages[0].map(({key,w,h})=>({key,w,h})),[{key:'0,0',w:128,h:128},{key:'31,0',w:32,h:128},{key:'0,31',w:128,h:32},{key:'31,31',w:32,h:32}]);
});
test('atlases carry each dirty document tile exactly once without overlapping slots',()=>{
 const keys=Array.from({length:123},(_,i)=>i%32+','+Math.floor(i/32)),pages=tilePages(keys,4000,4000);
 assert.equal(pages.length,Math.ceil(keys.length/ATLAS_TILES));assert.deepEqual(pages.flat().map(t=>t.key),keys);
 for(const page of pages){const slots=new Set;for(const t of page){assert.ok(t.sx+t.w<=ATLAS_SIZE&&t.sy+t.h<=ATLAS_SIZE);slots.add(t.sx+','+t.sy);}assert.equal(slots.size,page.length);}
});
test('navigation retains a pending document grid and work instead of cancelling hidden areas',()=>{
 const backend={width:4000,height:4000},q=new StrokeOverlay(backend,{documentSpace:true});
 const view=[780,1200,390,600,4000,4000,1,0,0,0,1,1,0,0,0,0];q.setView(view);
 const work={},v={id:1,work,view:q.plan.rasterView,plan:q.plan};q.states.set(1,v);q.pending.set(1,{});const epoch=q.epoch;
 q.setView([...view.slice(0,6),.08,.7,100,-70,-1,1,...view.slice(12)]);
 assert.equal(q.epoch,epoch);assert.equal(v.work,work);assert.equal(q.pending.size,1);
 assert.equal(v.plan.screenWidth,4000);assert.equal(v.plan.screenHeight,4000);
 const corner=toDocument(v.view,0,0);assert.deepEqual(corner,{x:0,y:0});
});

test('live replacement copies only touched cells, with the GL row origin and clipped edges',()=>{
 const copies=[],released=[];
 const backend={width:4000,height:4000,liveTarget:{t:{}},tileCopy:{},uniformLocation(){},
  gl:{disable(){},enable(){},bindFramebuffer(){},getError(){return 0;},viewport(){},clearColor(){},clear(){},
    bindVertexArray(){},useProgram(){},activeTexture(){},bindTexture(){},bindSampler(){},uniform1i(){},
    scissor(){},uniform4i(_,x,y,sx,sy){copies.push([x,y,sx,sy]);},drawArrays(){}},
  canvas:{width:1,height:1,transferToImageBitmap(){return {width:this.width,height:this.height,close(){released.push(this);}};}}};
 const keys=new Set(['1,0','2,0','31,31']);
 const live=captureTilePages(backend,keys,true);
 assert.deepEqual(live.map(({x,y,bitmap})=>[x,y,bitmap.width,bitmap.height]),[[128,0,128,128],[256,0,128,128],[3968,3968,32,32]]);
 assert.deepEqual(copies,[[128,3872,0,0],[256,3872,0,0],[3968,0,0,0]]);
 const packed=captureTilePages(backend,keys);
 assert.equal(packed.length,1);
 assert.equal(packed[0].bitmap.width,ATLAS_SIZE);
 assert.equal(packed[0].bitmap.height,128);
 for(const count of [1,4,5,8,9,12,13,16,17,31]){
  const cells=Array.from({length:count},(_,i)=>i+',1');
  const pages=captureTilePages(backend,cells);
  assert.equal(pages.length,Math.ceil(count/16));
  for(const {tiles,bitmap} of pages){
   assert.equal(bitmap.height,Math.ceil(tiles.length/4)*128);
   assert.ok(tiles.every(t=>t.sy+t.h<=bitmap.height&&t.sx+t.w<=bitmap.width));
  }
 }
 assert.deepEqual(packed[0].tiles.map(({sx,sy})=>[sx,sy]),[[0,0],[128,0],[256,0]]);
 backend.liveTarget={t:{},x:2976,y:0};copies.length=0;
 captureTilePages(backend,['31,31'],true);
 assert.deepEqual(copies,[[992,0,0,0]]);
 backend.gl.getError=()=>1285;
 assert.throws(()=>captureTilePages(backend,keys,true));
 assert.equal(released.length,3);
});

test('small GL composites grow in document space and keep their old pixels on copy failure',()=>{
 const copies=[],released=[],b={
  width:4000,height:4000,surfaceStyles:new Map(),windowedComposite:true,
  surface:(w,h)=>({w,h,f:{}}),release:t=>released.push(t),presentationPyramid:{clear(){}},
  gl:{disable(){},bindFramebuffer(){},NO_ERROR:0,getError:()=>0,
   blitFramebuffer(...args){copies.push(args.slice(0,8));}}
 };
 const bounds=()=>['x','y','w','h'].map(k=>b.liveTarget[k]);
 reserveComposite(b);
 const reserved=b.blankTarget;
 assert.ok(reserved&&!b.liveTarget);
 reserveComposite(b);
 b.paintTiles=new Map([['layer\0'+'31,31',{}]]);
 fitComposite(b,new Set(['31,31']));
 const small=b.liveTarget;
 assert.equal(small,reserved);assert.equal(b.blankTarget,null);
 assert.deepEqual(bounds(),[2976,0,1024,1024]);
 fitComposite(b,new Set(['30,30']));assert.equal(b.liveTarget,small);
 fitComposite(b,new Set(['20,31']));
 assert.deepEqual(bounds(),[1952,0,2048,1024]);
 assert.deepEqual(copies[0],[0,0,1024,1024,1024,0,2048,1024]);
 assert.deepEqual(released,[small]);
 const grown=b.liveTarget;
 const colors=[];
 grown.exterior=Uint8Array.of(51,102,153,255);
 b.gl.clearColor=(...color)=>colors.push(color);b.gl.clear=()=>{};
 b.gl.getError=()=>1285;
 assert.throws(()=>fitComposite(b),/Cannot expand/);
 assert.equal(b.liveTarget,grown);
 assert.ok(!released.includes(grown));
 b.gl.getError=()=>0;
 b.surfaceStyles.set('layer',{blend:{mode:'multiply'}});
 fitComposite(b,new Set(['31,30']));
 assert.deepEqual(bounds(),[0,0,4000,4000]);
 assert.deepEqual(copies.at(-1),[0,0,2048,1024,1952,0,4000,1024]);
 assert.equal(released.at(-1),grown);
 assert.deepEqual(colors,[[.2,.4,.6,1],[0,0,0,0],[.2,.4,.6,1],[0,0,0,0]]);
 assert.equal(b.liveTarget.exterior,undefined);
});

test('parking converts cropped and partial tile coordinates to GL space',()=>{
 const b={width:4000,height:4000,liveTarget:{x:2976,y:0,w:1024,h:1024}};
 assert.deepEqual(workTileRect(b,{x:3968,y:3968}),{x:992,y:0,w:32,h:32});
 assert.deepEqual(workTileRect(b,{x:3840,y:3840}),{x:864,y:32,w:128,h:128});
 assert.equal(workTileRect(b,{x:2944,y:3968}),null);
 b.liveTarget={w:4000,h:4000};
 assert.deepEqual(workTileRect(b,{x:0,y:0}),{x:0,y:3872,w:128,h:128});
});

test('opaque stamps preserve mixed line colours and clip padding on odd-sized documents',()=>{
 const swatch=Uint8Array.of(39,62,180,255),solid=new Uint32Array(swatch.buffer)[0];
 const pixels=new Uint8Array(128*128*4);
 pixels.set(swatch);pixels.set([0,8,13,255],4);
 const tiles=[{key:'0,0',solid},{key:'1,0',pixels}];
 const overlay=opaquePatch(tiles,130,1);
 assert.deepEqual(overlay.rgb,[39,62,180]);
 assert.deepEqual([...overlay.runs],[0,0,128,1,255]);
 assert.deepEqual(overlay.details,[{key:'1,0',x:128,y:0,w:2,h:1,pixels}]);
 pixels[7]=254;
 assert.equal(opaquePatch(tiles,130,1),undefined);
 assert.equal(opaquePatch([{key:'0,0',solid:0}],128,1),undefined);
 assert.equal(opaquePatch([{key:'0,0',solid},{key:'1,0'}],130,1),undefined);
});
test('opaque stamps are bounded even when every line tile is fully opaque',()=>{
 const bytes=new Uint8Array(128*128*4).fill(255);
 bytes[0]=0;
 const line=Array.from({length:9},(_,i)=>({key:i+',0',pixels:bytes}));
 const solid={key:'9,0',solid:0xffffffff};
 assert.equal(opaquePatch([solid,...line.slice(1)],1280,128).details.length,8);
 assert.equal(opaquePatch([solid,...line],1280,128),undefined);
});

test('rectangular history copies include only changed cells, with clipped GL origins and no holes',()=>{
 const keys=new Set(['1,1','1,2','2,1','2,2']);
 assert.deepEqual(denseTileRect(keys,513,513),{x:128,y:129,w:256,h:256});
 assert.deepEqual(denseTileRect(keys,367,318),{x:128,y:0,w:239,h:190});
 keys.delete('2,1');
 assert.equal(denseTileRect(keys,367,318),undefined);
});
test('skipping old pixels requires a complete cell cover, including document edges',()=>{
 const tiles=tilePages(Array.from({length:16},(_,i)=>(28+i%4)+','+(28+(i>>2))),4000,4000)[0];
 const mask=t=>replacedCells(t,4000,4000);
 const bits=tiles.map(mask);
 assert.equal(new Set(bits).size,16);
 assert.equal(bits.reduce((a,b)=>a|b,0),65535);
 assert.equal(mask({...tiles[0],x:tiles[0].x+1}),0);
 assert.equal(mask({...tiles.at(-1),w:31}),0);
 const old=bits[1]|bits[2];
 assert.ok(old&~bits[1]);assert.equal(old&~(bits[1]|bits[2]|bits[3]),0);
 assert.ok((-1)&~65535); // An overlay is always conservatively copied.
});

test('large flat patches compact only opaque contiguous cells and keep exact edge and detail pixels',()=>{
 const solid=0xff112233,tiles=[];
 for(let x=15;x>=0;x--)for(let y=0;y<16;y++){
  if(x===6&&y===2)continue;
  if(x===7&&y===2){
   const pixels=new Uint8Array(128*128*4).fill(255);
   pixels[3*4]=1;
   tiles.push({key:'7,2',pixels});
  }else tiles.push({key:x+','+y,solid});
 }
 const out=opaquePatch(tiles,2000,2001);
 assert.equal(out.details.length,1);
 assert.equal(out.details[0].key,'7,2');
 assert.equal(out.runs.length,17*5);
 assert.deepEqual([...out.runs.slice(10,20)],[0,256,768,128,255,1024,256,976,128,255]);
 assert.deepEqual([...out.runs.slice(-5)],[0,1920,2000,81,255]);
 out.details[0].pixels[3]=254;
 assert.equal(opaquePatch(tiles,2000,2001),undefined);
});

test('flat display groups require complete rows without gaps, including edge cells and line detail',async()=>{
 const {coversGroup}=await import('../dist/rt/presentation-tiles.mjs');
 const group={x:512,y:512,w:73,h:221};
 const rows=[512,512,73,128,255,480,640,105,93,255];
 assert.equal(coversGroup(group,rows),true);
 assert.equal(coversGroup(group,rows,[{x:384,y:512,w:128,h:128}]),true);
 assert.equal(coversGroup(group,rows,[{x:512,y:640,w:73,h:93}]),false);
 for(const [offset,v] of [[2,72],[4,254],[6,641],[8,92]]){
  const missing=rows.slice();missing[offset]=v;
  assert.equal(coversGroup(group,missing),false);
 }
});

test('home preallocation keeps the atlas and reuses only a matching blank work window',()=>{
 const atlas={},released=[],allocations=[];
 const b={gl:{},width:512,height:384,liveTarget:atlas,
  surface(w,h){allocations.push([w,h]);return {w,h};},
  release(t){released.push(t);}};
 reserveBlankWindow(b,8192,8192);
 const spare=b.blankTarget;
 reserveBlankWindow(b,3000,4000);
 assert.equal(b.liveTarget,atlas);
 assert.equal(b.blankTarget,spare);
 assert.deepEqual(allocations,[[1024,1024]]);
 Object.assign(b,{width:3000,height:4000,windowedComposite:true,liveTarget:null});
 reserveComposite(b);
 assert.equal(b.blankTarget,spare);
 assert.equal(allocations.length,1);
 b.width=720;reserveComposite(b);
 assert.deepEqual(released,[spare]);
 assert.deepEqual(allocations,[[1024,1024],[720,1024]]);
 assert.equal(b.liveTarget,null);
});
