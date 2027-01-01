import test from 'node:test';
import assert from 'node:assert/strict';
import {GpuRenderer} from '../dist/rt/renderer.mjs';
import {TILE} from '../dist/rt/model.mjs';
import {tilePages,ATLAS_SIZE,writeCompositeRows} from '../dist/rt/presentation-tiles.mjs';

const bytes=TILE*TILE*4;

test('live tile readback packs rows in native order and restores the scissor test',async()=>{
 const {b}=await upload();
 const gl=b.gl,copies=[],reads=[];
 let enabled=true,source,dest;
 gl.isEnabled=()=>enabled;
 gl.disable=()=>{enabled=false;};gl.enable=()=>{enabled=true;};
 gl.bindFramebuffer=(target,f)=>{
  if(target!=='DRAW_FRAMEBUFFER')source=f;
  if(target!=='READ_FRAMEBUFFER')dest=f;
 };
 gl.blitFramebuffer=(...args)=>{assert.ok(!enabled);copies.push([source,dest,...args.slice(4,8)]);};
 gl.readPixels=(...args)=>reads.push([source,...args.slice(0,4),args.at(-1)]);
 b.readImageStrip([{f:2},{f:4},{f:9}]);
 const f=b.readStrip.f;
 assert.deepEqual(copies,[[2,f,0,0,TILE,TILE],[4,f,0,TILE,TILE,TILE*2],[9,f,0,TILE*2,TILE,TILE*3]]);
 assert.deepEqual(reads,[[f,0,0,TILE,TILE*3,0]]);
 assert.ok(enabled);
 gl.blitFramebuffer=()=>{throw Error('lost');};
 assert.throws(()=>b.readImageStrip([{f:6}]),/lost/);assert.ok(enabled);
});
const layerKey=(layer,key)=>layer+'\0'+key;

// Use the real layer selector and GL backend. Only shader setup and the
// GL driver are simulated. The copies record their actual source slot.
async function upload(width=8*TILE,height=8*TILE){
 const copies=[],invalidations=[];
 let read,draw;
 const gl=new Proxy({
  getError:()=>0,checkFramebufferStatus:()=> 'FRAMEBUFFER_COMPLETE',getProgramParameter:()=>true,
  bindFramebuffer(target,value){
   if(target!=='DRAW_FRAMEBUFFER')read=value;
   if(target!=='READ_FRAMEBUFFER')draw=value;
  },
  blitFramebuffer(...args){copies.push({read,draw,args});},
  readPixels(){assert.fail('unexpected GPU readback');}
 },{get:(obj,key)=>obj[key]??(key.toUpperCase()===key?key:()=>({}))});
 const b=await GpuRenderer.prepareBackend({getContext:()=>gl,addEventListener(){}},
  width,height,'webgl2',{tiledPresentation:true});
 b.presentationPyramid={invalidate:keys=>invalidations.push(keys)};
 b.surfaceStack=['paper','ink','top'];
 b.surfaceStyles=new Map([['paper',{blend:{mode:'multiply'}}],['ink',{visible:true,opacity:1}]]);
 const cols=Math.ceil(width/TILE),count=cols*Math.ceil(height/TILE);
 const storage=new ArrayBuffer(count*bytes+4),tiles=[];
 for(let i=0;i<count;i++){
  const u=i%cols,v=Math.floor(i/cols),key=u+','+v,x=u*TILE,y=v*TILE;
  // Order in the wire packet need not match order in the shared buffer.
  const pixels=new Uint8Array(storage,4+(count-i-1)*bytes,bytes);
  pixels.fill(255);pixels[0]=i;pixels[bytes-2]=91;
  if(x+TILE>width||y+TILE>height)pixels[bytes-1]=0;
  tiles.push({key,pixels});
  for(const surfaceKey of ['paper','ink']){
   const name=layerKey(surfaceKey,key);
   b.tiles.set(name,{surfaceKey,key,x,y,l:1,layer:[{f:'spare'},{f:name}]});
  }
  b.dirtyConfirmed.add(key);
 }
 const patch={surfaceId:'ink',storage};
 return {b,copies,invalidations,patch,tiles,apply:()=>b.opaqueUploads(patch,tiles)};
}

test('layer snapshots read each shared image once, preserve edge rows and see writes to a single slot',async()=>{
 const w=6*TILE-7,h=5*TILE-3;
 const {b,copies}=await upload(w,h),gl=b.gl;
 const colors=new Map(),seen=new Set();
 for(const t of b.tiles.values()){
  if(t.surfaceKey!=='ink')continue;
  const image=b.solidImage([5,9,11,255],Math.min(TILE,w-t.x),Math.min(TILE,h-t.y));
  t.layer[t.l]=image;
  if(!colors.has(image.f))colors.set(image.f,colors.size+1);
 }
 assert.equal(colors.size,4);
 // Return a different pattern per framebuffer and per row, not the
 // nominal fill colour. A snapshot must contain the actual GL bytes.
 let reads=0;
 gl.readPixels=(x,y,width,height,format,type,output)=>{
  reads++;
  for(const {read,args} of copies.splice(0)){
   assert.ok(colors.has(read)&&!seen.has(read));seen.add(read);
   const [left,top]=args.slice(4,6);
   for(let j=0;j<TILE;j++)for(let i=0;i<TILE;i++){
    const k=((top+j)*width+left+i)*4;
    output[k]=colors.get(read);output[k+1]=i;output[k+2]=j;output[k+3]=253;
   }
  }
 };
 const check=()=>{
  seen.clear();reads=0;
  const out=b.read('ink');
  assert.equal(reads,1);assert.equal(seen.size,colors.size);
  for(const t of b.tiles.values()){
   if(t.surfaceKey!=='ink')continue;
   const red=colors.get(t.layer[t.l].f);
   for(let j=0;j<TILE&&j+t.y<h;j++)for(let i=0;i<TILE&&i+t.x<w;i++){
    const k=((j+t.y)*w+i+t.x)*4;
    if(out[k]!==red||out[k+1]!==i||out[k+2]!==j||out[k+3]!==253)
     assert.fail('incorrect placement at '+[i+t.x,j+t.y]);
   }
  }
 };
 check();
 const changed=b.tiles.get(layerKey('ink','1,3'));
 b.release(changed.layer[1]);changed.layer[0]={f:'edited'};changed.l=0;
 colors.set('edited',9);
 check();
});

test('a stationary sheet uses the confirmed slots in stack order and leaves the document target alone',async test=>{
 const {b}=await upload(7*TILE,6*TILE);
 const g=b.gl,before=b.liveTarget,used=[],frames=[];
 const rect={width:b.width,height:b.height,pad:2,
  surfaces:[{surfaceId:'paper',opacity:.5},{surfaceId:'ink',opacity:1}]};
 const snapshot={},draws=[],previous=Object.getOwnPropertyDescriptor(globalThis,'OffscreenCanvas');
 let closed=0;
 test.after(()=>{if(previous)Object.defineProperty(globalThis,'OffscreenCanvas',previous);else delete globalThis.OffscreenCanvas;});
 globalThis.OffscreenCanvas=class{
  constructor(w,h){assert.deepEqual([w,h],[4*TILE+4,3*TILE+4]);}
  getContext(){return {drawImage:(_, ...args)=>draws.push(args)};}
  transferToImageBitmap(){return snapshot;}
 };
 b.dirtyConfirmed.clear();
 for(const t of b.tiles.values())if(t.x<2*TILE||t.x>=6*TILE||t.y<TILE||t.y>=4*TILE)
  b.tiles.delete(layerKey(t.surfaceKey,t.key));
 b.surfaceStyles.set('paper',{visible:true,opacity:.5});
 b.committedLayer={}; // Sparse programs are linked by the drawing host in production.
 b.canvas.transferToImageBitmap=()=>({close(){closed++;}});
 b.canvas.width=g.drawingBufferWidth=3*TILE;b.canvas.height=g.drawingBufferHeight=2*TILE;
 g.isContextLost=()=>false;g.NO_ERROR=0;
 g.viewport=(...args)=>frames.push(args);
 b.use=(program,params,{layer})=>used.push([program===b.committedLayer,params[0],params[1],params[31],layer.f]);
 const reject=()=>{assert.equal(b.captureStack(rect),undefined);assert.equal(used.length,0);};
 rect.surfaces.reverse();reject();rect.surfaces.reverse();
 const paper=b.surfaceStyles.get('paper');
 for(const [field,value] of [['blend',{}],['mask',{}],['clipKey','x'],['visible',false],
   ['opacity',.8],['isolation',['x']],['white',true]]){
  b.surfaceStyles.set('paper',{...paper,[field]:value});reject();
 }
 b.surfaceStyles.set('paper',paper);
 b.dirtyConfirmed.add('0,0');reject();b.dirtyConfirmed.clear();
 rect.width--;reject();rect.width++;
 const x=2*TILE-2,y=TILE-2;
 assert.deepEqual(b.captureStack(rect),{bitmap:snapshot,x,y});
 assert.deepEqual(frames,[[0,0,3*TILE,2*TILE]]);
 const cells=[...b.tiles.values()].filter(t=>t.surfaceKey==='paper');
 const u=i=>i%3*TILE,v=i=>Math.floor(i%6/3)*TILE;
 assert.deepEqual(used,cells.flatMap((t,i)=>rect.surfaces.map(({surfaceId,opacity})=>
  [true,u(i),v(i),opacity,layerKey(surfaceId,t.key)])));
 assert.deepEqual(draws,cells.map((t,i)=>[u(i),v(i),TILE,TILE,t.x-x,t.y-y,TILE,TILE]));
 assert.equal(closed,2);
 assert.equal(b.liveTarget,before);
 assert.equal(b.dirtyConfirmed.size,0);
 g.getError=()=>5;
 assert.throws(()=>b.captureStack(rect),/snapshot/);assert.equal(closed,4);
});

test('ineligible layers and incomplete uploads leave the entire composite dirty',async()=>{
 const {b,copies,invalidations,tiles,patch,apply}=await upload();
 const reject=()=>{
  assert.equal(apply(),undefined);
  assert.equal(copies.length,0);
  assert.equal(invalidations.length,0);
  assert.equal(b.dirtyConfirmed.size,tiles.length);
 };
 for(const style of [{visible:false},{opacity:0.999},{clipKey:'paper'},{mask:{}},
   {blend:{mode:'multiply'}},{blend:{effect:{enabled:true}}}]){
  b.surfaceStyles.set('ink',style);reject();
 }
 b.surfaceStyles.set('ink',{visible:true,opacity:1});
 for(const blend of [{gradientMap:{}},{adjustment:{}}]){
  // Adjustment layers can affect this tile without owning its pixels.
  b.surfaceStyles.set('top',{blend});reject();
 }
 b.surfaceStyles.delete('top');
 b.hasIsolation=true;reject();b.hasIsolation=false;
 b.liveTarget.crop=true;reject();b.liveTarget.crop=false;
 const t=b.tiles.get(layerKey('ink','0,0'));
 t.stroke={};reject();t.stroke=null;
 t.active=0;reject();t.active=null;
 const first=tiles[0],original=first.pixels;
 for(const pixels of [original.slice(),original.subarray(4),new Uint8Array(patch.storage,1,bytes)]){
  first.pixels=pixels;reject();
 }
 first.pixels=original;
 assert.equal(b.opaqueUploads({},tiles),undefined);
 assert.equal(b.opaqueUploads(patch,tiles.slice(1)),undefined);
 assert.equal(copies.length,0);
 // An invisible upper tile really does leave the lower tile unobscured.
 b.tiles.set(layerKey('top','0,0'),{...t,surfaceKey:'top'});
 b.surfaceStyles.set('top',{visible:false});
 assert.equal(apply().offsets.size,64);
});

test('a sole translucent layer can display its input, but still runs GL premultiplication',async()=>{
 const {b,tiles,copies,invalidations,apply}=await upload(10*TILE,9*TILE);
 b.surfaceStyles.set('paper',{visible:false});
 for(const tile of tiles)tile.pixels[3]=127;
 const result=apply();
 assert.equal(result.offsets.size,tiles.length);
 assert.equal(copies.length,0);assert.equal(b.dirtyConfirmed.size,tiles.length);
 assert.equal(invalidations.length,0);
 b.surfaceStyles.set('paper',{visible:true});
 assert.equal(apply(),undefined);
 b.surfaceStyles.set('paper',{visible:false});
 b.tiles.set(layerKey('top','0,0'),{surfaceKey:'top'});
 tiles[1].pixels[3]=255;
 const mixed=apply();
 assert.equal(mixed.offsets.has('0,0'),false);
 assert.equal(mixed.offsets.size,tiles.length-1);
 assert.equal(copies.length,1);
 assert.deepEqual(invalidations,[new Set(['1,0'])]);
 assert.equal(b.dirtyConfirmed.size,tiles.length-1);
});

test('only opaque, unobscured cells leave the dirty set, preserving offsets and GL row order',async()=>{
 const {b,copies,invalidations,tiles,patch,apply}=await upload(10*TILE-7,9*TILE-11);
 // Exercise each alpha lane of the final four-pixel group, even when the
 // neighbouring tile in the same buffer is completely opaque.
 for(let i=0;i<4;i++)tiles[i].pixels[bytes-1-4*i]=i?254:0;
 b.tiles.delete(layerKey('ink','4,0'));
 b.tiles.set(layerKey('top','5,0'),{surfaceKey:'top'});
 b.previews.set(1,{id:1,surfaceKey:'ink',tiles:new Map([['6,0',{}]])});
 b.previews.set(2,{id:2,surfaceKey:'top',tiles:new Map([['7,0',{}]])});
 const eligible=tiles.filter(({key})=>{
  const [u,v]=key.split(',').map(Number);
  return u<9&&v<8&&(v>0||u>=8);
 });
 const result=apply();
 assert.equal(result.storage,patch.storage);
 assert.deepEqual(result.offsets,new Map(eligible.map(t=>[t.key,t.pixels.byteOffset])));
 assert.deepEqual(invalidations,[new Set(result.offsets.keys())]);
 assert.deepEqual(b.dirtyConfirmed,new Set(tiles.filter(t=>!eligible.includes(t)).map(t=>t.key)));
 assert.equal(copies.length,64);
 for(const [i,{key}] of eligible.entries()){
  const [x,y]=key.split(',').map(n=>Number(n)*TILE);
  assert.deepEqual(copies[i],{read:layerKey('ink',key),draw:b.liveTarget.f,
   args:[0,0,TILE,TILE,x,b.height-y,x+TILE,b.height-y-TILE,'COLOR_BUFFER_BIT','NEAREST']});
 }
});

test('packed and bitmap tiles share retained groups and return their buffer only after the cropped copies',async t=>{
 const events=[];
 const globals={
  self:{},
  postMessage(message,transfers=[]){
   if(message.storage){
    assert.ok(transfers.includes(message.storage));
    message.storage=structuredClone(message.storage,{transfer:[message.storage]});
   }
   events.push(message);
  },
  ImageData:class{
   constructor(data,w,h){
    assert.equal(data.length,bytes);assert.equal(w,TILE);assert.equal(h,TILE);
    this.data=data;
   }
  },
  OffscreenCanvas:class{
   ops=[];
   getContext(){return {
    fillRect:(...rect)=>this.ops.push(['background',...rect]),
    clearRect:(...rect)=>this.ops.push(['clear',...rect]),
    drawImage:(_image,...rect)=>this.ops.push(['draw',...rect]),
    putImageData:({data},x,y,sx,sy,w,h)=>{
     const last=((h-1)*TILE+w-1)*4;
     this.ops.push(['raw',x,y,sx,sy,w,h,data.byteOffset,data[0],data[last]]);
    }
   };}
  },
  createImageBitmap:async canvas=>({ops:canvas.ops.slice()})
 };
 for(const [name,value] of Object.entries(globals)){
  const old=globalThis[name];globalThis[name]=value;
  t.after(()=>{if(old===undefined)delete globalThis[name];else globalThis[name]=old;});
 }
 await import('../dist/rt/presentation.worker.mjs');
 const send=async data=>{
  const n=events.length;
  self.onmessage({data});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(events.length,n+1);
  assert.notEqual(events[n].type,'fault',events[n].error);
  return events[n];
 };
 const w=ATLAS_SIZE+7,h=TILE+3;
 await send({method:'init',retainedOnly:true,documentWidth:w,documentHeight:h});
 const update=(version,pages)=>send({method:'tiles',epoch:1,version,request:version,retain:true,pages});
 const flat=await update(1,[{tiles:tilePages(['0,0','4,1'],w,h).flat(),
  overlay:{rgb:[7,8,9],runs:Uint32Array.of(0,0,w,h,255)}}]);
 assert.ok(flat.tiles.every(g=>g.flat));
 // Touch only two cells at opposite ends of a full-size one-shot upload.
 const capacity=32*1024*1024,storage=new ArrayBuffer(capacity);
 const raw=tilePages(['2,0','4,1'],w,h).flat().map((cell,i)=>{
  const offset=i?0:capacity-bytes,pixels=new Uint8Array(storage,offset,bytes);
  pixels.fill(255);pixels[0]=10+i;pixels[((cell.h-1)*TILE+cell.w-1)*4]=20+i;
  return {...cell,offset};
 });
 let closed=false;
 const result=await update(2,[
  {bitmap:{close(){closed=true;}},tiles:tilePages(['1,1'],w,h).flat()},
  {storage,tiles:raw}
 ]);
 assert.equal(closed,true);
 assert.equal(storage.byteLength,0);
 assert.equal(result.storage.byteLength,capacity);
 assert.equal(result.retain,true);
 assert.deepEqual(result.tiles.map(g=>g.bitmap.ops),[
  [['background',0,0,ATLAS_SIZE,h],['clear',TILE,TILE,TILE,3],['draw',0,0,TILE,3,TILE,TILE,TILE,3],
   ['raw',2*TILE,0,0,0,TILE,TILE,capacity-bytes,10,20]],
  [['background',0,0,7,h],['raw',0,TILE,0,0,7,3,0,11,21]]
 ]);
 assert.equal((await update(3,[{swap:true}])).swap,true);
 assert.equal((await update(4,[{swap:true}])).swap,true);
});

test('moving a row redraws exactly the cells whose painted order changed',async()=>{
 const {b}=await upload();
 b.sparsePreview=true;
 b.surfaceStyles.clear();
 b.tiles.clear();
 const layers=['paper','art','empty','ink','top'];
 const put=(surfaceKey,keys)=>{
  for(const key of keys)b.tiles.set(layerKey(surfaceKey,key),{surfaceKey,key});
 };
 put('paper',['0,0','1,0','2,0','3,0','4,0']);
 put('art',['1,0','2,0']);put('ink',['2,0','3,0']);put('top',['2,0','4,0']);
 const h=Object.assign(Object.create(GpuRenderer.prototype),{backend:b,requestWork(){}});
 function change(order){
  b.dirtyConfirmed.clear();
  h.setSurfaceStack(order);
  h.setSurfaceStyles(order.map(surfaceKey=>({surfaceKey,visible:true,opacity:1})));
  return [...b.dirtyConfirmed].sort();
 }
 change(layers);
 assert.deepEqual(change(['empty','paper','art','ink','top','new']),[]);
 assert.deepEqual(change(['paper','ink','art','top']),['2,0']);
 assert.deepEqual(change(['paper','ink','top']),['1,0','2,0']);
 assert.deepEqual(change(['paper','top','art','ink']),['1,0','2,0']);
 assert.deepEqual(change(['ink','paper','top','art']),['2,0','3,0']);
 assert.deepEqual(change(['top','art','ink','paper']),['1,0','2,0','4,0']);
 b.paintTiles=new Map([['p',{surfaceKey:'ink',key:'5,0'}]]);
 assert.deepEqual(change(layers),['0,0','1,0','2,0','3,0','4,0','5,0']);
});

test('packed CPU rows preserve premultiplication, GL orientation and partial edges without touching neighbours',async()=>{
 const width=TILE*12-7,height=TILE*9-11;
 const {b,tiles,patch,copies,invalidations}=await upload(width,height);
 b.info.softwareRaster=true;
 b.surfaceStyles.set('paper',{visible:false});
 const frame=new Uint8Array(width*height*4).fill(7);
 const uploads=[];
 b.gl.texSubImage2D=(target,level,x,y,w,h,format,type,data)=>{
  assert.ok(w<=8*TILE&&h<=TILE);
  assert.ok(x>=0&&y>=0&&x+w<=width&&y+h<=height);
  assert.equal(data.length,w*h*4);
  uploads.push(w);
  for(let j=0;j<h;j++)frame.set(data.subarray(j*w*4,(j+1)*w*4),((j+y)*width+x)*4);
 };
 const clear=new Set(['0,0','3,2','1,4','10,8']);
 for(const key of clear)b.tiles.delete(layerKey('ink',key));
 b.tiles.set(layerKey('top','3,2'),{surfaceKey:'top'});
 b.tiles.set(layerKey('top','4,2'),{surfaceKey:'top'});
 const mixed=tiles.filter(t=>!clear.has(t.key));
 for(const [n,t] of mixed.entries())if(n%2){
  for(let i=0;i<t.pixels.length;i+=4){
   t.pixels[i]=(n+i/256)&255;t.pixels[i+3]=(i/4+n)&255;
  }
 }
 const result=b.opaqueUploads(patch,mixed.toReversed(),clear);
 assert.equal(result.offsets.size,tiles.length-2);
 assert.equal(result.offsets.get('1,4'),-1);
 assert.deepEqual(b.dirtyConfirmed,new Set(['3,2','4,2']));
 assert.deepEqual(invalidations,[new Set(result.offsets.keys())]);
 assert.ok(uploads.length<=20);assert.equal(copies.length,0);
 for(const {key,pixels} of tiles){
  const [x,y]=key.split(',').map(t=>+t*TILE);
  for(let j=0;j<Math.min(TILE,height-y);j++)for(let k=0;k<Math.min(TILE,width-x);k++){
   const at=4*((height-y-1-j)*width+x+k),q=4*(j*TILE+k),a=pixels[q+3];
   for(let c=0;c<4;c++){
    const expected=!result.offsets.has(key)?7:clear.has(key)?0:c===3?a:Math.round(pixels[q+c]*a/255);
    if(frame[at+c]!==expected)assert.fail('pixel '+[key,k,j,c,expected,frame[at+c]]);
   }
  }
 }
});

test('packed and unaligned rows match all 65536 channel/opacity pairs',()=>{
 const width=TILE*4,height=TILE;
 for(const offset of [0,1]){
  const cells=[];
  for(let i=0;i<4;i++){
   const pixels=new Uint8Array(new ArrayBuffer(offset+bytes),offset,bytes);
   for(let j=0;j<bytes;j+=4){
    const k=(i*bytes+j)/4;
    pixels[j]=k;pixels[j+1]=k+121;pixels[j+2]=~k;pixels[j+3]=k>>>8;
   }
   cells.push({key:i+',0',x:i*TILE,y:0,pixels,opaque:false});
  }
  let calls=0;
  const gl={bindTexture(){},texSubImage2D(_,level,x,y,w,h,format,type,data){
   calls++;
   for(const cell of cells)for(let i=0;i<bytes;i+=4){
    const source=cell.pixels,a=source[i+3],j=i/4;
    const out=((height-1-Math.floor(j/TILE))*width+cell.x+j%TILE)*4;
    for(let c=0;c<4;c++){
     const expected=c===3?a:Math.round(source[i+c]*a/255);
     if(data[out+c]!==expected)assert.fail('incorrect channel '+[source[i+c],a,c]);
    }
   }
  }};
  writeCompositeRows({gl,width,height,liveTarget:{},dirtyConfirmed:new Set(),
    presentationPyramid:{invalidate(){}}},cells);
  assert.equal(calls,1);
 }
});
