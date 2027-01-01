import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {GpuRenderer,compactWorkerReplay} from '../dist/rt/renderer.mjs';
import {DrawingSessionPort} from '../dist/rt/drawing-host.mjs';
import {CanonicalBuilder,referenceBrushes} from '../dist/rt/index.mjs';

test('checkpoint tokens validate on demand, reject corrupt commands and expire on a new index',async()=>{
 const builder=new CanonicalBuilder(referenceBrushes[0],[11,39]);
 for(let i=0;i<50;i++)builder.accept({x:10+i,y:50+i,t:i*8,pressure:.75,pointerType:'pen'});
 builder.finish();
 const record=JSON.parse(JSON.stringify(builder.record()));
 const entry={record,surfaceKey:'paint',keys:['0,0'],deferred:true,cached:true};
 let posted;
 const session=new DrawingSessionPort({async call(method,args,transfer){
   assert.equal(method,'restore');
   posted=structuredClone(args,{transfer}).entries[0];
   return {session:{id:1},info:{}};
 },update(){}});
 const restore=()=>session.restore([entry],{version:2,verifiedTiles:true,layers:[]},false,undefined,'work/epoch/revision');
 await restore();
 const generation=posted.record.deferred;
 assert.deepEqual(posted.record,{seed:[11,39],deferred:generation});
 const read=()=>{
  let response;
  session.supplyReplay({tokens:[posted.token],generation,port:{
    postMessage(message,transfer){response=structuredClone(message,{transfer});},close(){}}});
  return response;
 };
 const copy=read().records[0];
 compactWorkerReplay(copy);
 assert.deepEqual(Array.from(copy.commands,c=>Array.from(c)),record.commands);
 assert.equal(copy.raw,undefined);
 record.commands[0][0]+=1;
 assert.match(read().error,/replay mismatch/);
 await restore();
 assert.match(read().error,/Stale replay index/);
 await assert.rejects(session.restore([entry],{version:2,layers:[]},false,undefined,'work/epoch/revision'),/Missing verified stroke checkpoint/);
 await assert.rejects(session.restore([entry],null,false),/Missing verified stroke checkpoint/);
});

test('large restores transfer packed doubles once per stroke, including a reuse retry',async()=>{
 const commands=Array.from({length:256},(_,i)=>Array.from({length:24},(_,k)=>k<4?i/3+k:k===4?-0:1));
 const record={seed:[1,2],preset:{},commands,raw:[{}],geometry:[{}],engine:'test'};
 const entry={record,surfaceKey:'paint',keys:['0,0'],cached:true};
 const worker=structuredClone(record);
 compactWorkerReplay(worker);
 assert.equal(worker.raw,undefined);assert.equal(worker.geometry,undefined);
 let attempts=0;
 const port=new DrawingSessionPort({async call(method,args,transfer){
   assert.equal(method,'restore');
   const posted=structuredClone(args,{transfer});
   if(posted.entries[0].reuse)return {resend:true};
   attempts++;
   assert.equal(transfer.length,1);assert.equal(transfer[0].byteLength,0);
   const copy=posted.entries[0].record;
   assert.equal(copy.commands,undefined);
   assert.ok(copy.packed.seed.buffer.byteLength<commands.length*24*8/4);
   compactWorkerReplay(copy);
   assert.deepEqual(Array.from(copy.commands,c=>Array.from(c)),commands);
   return {session:{id:attempts},info:{}};
 },update(){}});
 await port.restore([entry],null,false);
 await port.restore([{...entry,keys:['1,0']}],null,true,{surfaceId:'paint',tiles:[]});
 assert.equal(attempts,2);
 assert.equal(record.commands.length,256);assert.equal(record.raw.length,1);assert.equal(record.geometry.length,1);
});

test('drawing-worker restore applies Core tile clips and marks materialized history',async()=>{
 const file=readFileSync(new URL('../src/drawing.worker.mjs',import.meta.url),'utf8');
 const start=file.indexOf('let edge=null'),end=file.indexOf('\nasync function pixel(',start);
 assert.ok(start>0&&end>start);
 const appends=[],indexed=[],states=[];
 const backend={tiles:new Map,previews:new Map,setPresentationHeld:v=>states.push(v),async presentCurrent(){}};
 const renderer=Object.assign(new GpuRenderer(backend,512,256),{
  document:{append:(...args)=>appends.push(args),end(){}},proxy:{setEnabled(){},invalidate(){}},async reset(){},async drain(){}
 });
 renderer.hiddenStrokeIds.add(1);renderer.hiddenPreviewStates.set(1,{id:1});
 const session={id:9,seedSequence:0,indexRecord:(...args)=>indexed.push(args),presetForRecord:r=>r.preset};
 const context={diagnostics:false,freshHost:false,compactWorkerReplay(){},renderer,session,records:new Map,pendingTiles:new Set,remember:(_token,record)=>record,
  seed:async()=>{},stats:()=>({}),requestPublish(){},performance};
 runInNewContext(file.slice(start,end)+'\nglobalThis.restoreProjection=restore;',context);
 const record={seed:[1,2],preset:{},commands:[]};
 await context.restoreProjection({entries:[{token:'source',record,surfaceKey:'L',keys:['2,0'],cached:false}],cache:null,geometry:true});
 assert.deepEqual([...appends[0][3]],['2,0']);
 assert.equal(appends[0][0],10);
 assert.equal(renderer.hiddenStrokeIds.size,0);assert.equal(renderer.hiddenPreviewStates.size,0);
 renderer.setLive({id:1});assert.equal(renderer.previewStates.size,0,'late callback belongs to the retired projection');
 assert.deepEqual(indexed[0][1],['2,0']);
 assert.equal(session.hasRasterBase,true);assert.deepEqual(states,[true,false]);
 appends.length=0;
 await context.restoreProjection({entries:[{token:'cached',record,surfaceKey:'L',keys:['2,0'],cached:true}],cache:null,geometry:false});
 assert.equal(appends.length,0);assert.equal(session.hasRasterBase,false);assert.equal(session.id,11);
  const batches=[];
  renderer.document.count=0;
  renderer.document.append=id=>{appends.push(id);renderer.document.count+=8192;};
  renderer.drain=async()=>{
   assert.equal(states.at(-1),true);
   batches.push(renderer.document.count);renderer.document.count=0;
  };
  const entries=Array.from({length:9},(_,i)=>({token:String(i),record:{...record},surfaceKey:'L',keys:['2,0'],cached:false}));
  await context.restoreProjection({entries,cache:null,geometry:false});
  assert.deepEqual(appends,[12,13,14,15,16,17,18,19,20]);
  assert.deepEqual(batches,[32768,32768,8192]);
  assert.equal(states.at(-1),false);
});

test('undoing the first stroke then restoring an empty index never hides the new branch',async()=>{
 const host={backend:{},hiddenStrokeIds:new Set(),update(){},send(){},async call(){return {session:{id:9},info:{}};}};
 const port=new DrawingSessionPort(host);
 host.hiddenStrokeIds.add(port.begin({}));port.active=null;
 await port.restore([],null,true,{surfaceId:'paint',tiles:[]});
 assert.equal(host.hiddenStrokeIds.size,0);
 const next=port.begin({});assert.equal(next,10);
 host.hiddenStrokeIds.add(next);port.active=null;
 await assert.rejects(port.restore([],null,true),/sequence regressed/);
 assert.ok(host.hiddenStrokeIds.has(next),'failed restores retain their visibility state');
});

test('a lost device rejects every outstanding picture wait even without a pending GPU fence',async()=>{
 const file=readFileSync(new URL('../src/drawing.worker.mjs',import.meta.url),'utf8');
 const start=file.indexOf('const settlements='),end=file.indexOf('const visibilityReads=',start);
 assert.ok(start>0&&end>start);
 let lost=false;
 const backend={gl:{isContextLost:()=>lost}},renderer=new GpuRenderer(backend,512,256);
 const context={renderer,switching:false,requestPublish(){},inkInFlight:1};
 runInNewContext(file.slice(start,end),context);
 const a=context.settlePictures(),b=context.settlePictures();
 lost=true;context.notifySettled();
 await Promise.all([a,b].map(task=>assert.rejects(task,/GPU context lost/)));
 lost=false;backend.error=Error('GPU device lost');
 await assert.rejects(context.settlePictures(),/GPU device lost/);
});

test('full recolor reuses four swatches per side, validates edge padding and rolls back a failed GL submission',async()=>{
 const worker=readFileSync(new URL('../src/drawing.worker.mjs',import.meta.url),'utf8');
 const source=readFileSync(new URL('../src/renderer.mjs',import.meta.url),'utf8');
 const backend={},renderer=new GpuRenderer(backend,3000,3000),pendingTiles=new Set();
 const context={renderer,session:{},emptyPreset:{},TILE:128,performance,diagnostics:false,freshHost:false,pendingTiles,metrics:{},
  unified:true,directGroups:false,publishing:false,acknowledged:0,lastSent:0,requestPublish(){}};
 runInNewContext(source.slice(source.indexOf('class WebGlBackend'),source.indexOf('export async function readGpuLayer'))+
  '\nObject.setPrototypeOf(renderer.backend,WebGlBackend.prototype);\n'+
  worker.slice(worker.indexOf('let edge=null'),worker.indexOf('\nasync function pixel(')),context);
 let created=0,destroyed=0,checks=0,error=0;
 const gl={bindFramebuffer(){},disable(){},enable(){},scissor(){},clearColor(){},clear(){},flush(){},
  deleteTexture(){destroyed++;},deleteFramebuffer(){},getError(){checks++;return error;},isContextLost:()=>false};
 Object.assign(backend,{width:3000,height:3000,gl,tiles:new Map(),historyPatches:new Map(),previews:new Map(),
  imageHistory:{clear(){},attached:new WeakMap()},surfaceStack:['L'],surfaceStyles:new Map([['L',{opacity:1,visible:true}]]),
  dirtyConfirmed:new Set(),overlayHoldIds:new Set(),liveTarget:{f:0,w:3000,h:3000},setPresentationHeld(){},presentCurrent(){},
  presentationPyramid:{invalidate(){}},surface(w,h){return {f:++created,t:created,w,h};}});
 const tiles=Array.from({length:576},(_,i)=>{
  const x=(i%24)*128,y=Math.floor(i/24)*128,key=x/128+','+y/128;
  const w=Math.min(128,3000-x),h=Math.min(128,3000-y);
  const image=backend.solidImage(Uint8Array.of(10,20,30,255),w,h);
  backend.tiles.set('L\0'+key,{x,y,key,layer:[image,null],l:0});
  return {key,clipped:w!==128||h!==128};
 });
 const patch={surfaceId:'L',from:'a',to:'b',tiles:tiles.map(t=>({...t,solid:0xff035577}))};
 const keys=new Set(tiles.map(t=>t.key));
 patch.tiles.at(-1).clipped=false;
 assert.equal(backend.prepareSolidCover(patch,keys),undefined);
 patch.tiles.at(-1).clipped=true;
 patch.tiles[1].solid=0x7f035577;
 assert.equal(backend.prepareSolidCover(patch,keys),undefined);
 assert.equal(created,4);
 for(let i=0;i<6;i++){
  const color=i%2?0xff1e140a:0xff035577;
  for(const t of patch.tiles)t.solid=color;
  await context.restore({entries:[],keepIndex:true,patch});
  [patch.from,patch.to]=[patch.to,patch.from];
  assert.equal(pendingTiles.size,576);pendingTiles.clear();
  const handles=[...backend.tiles.values()].map(t=>t.layer[t.l]);
  assert.equal(new Set(handles).size,576,'history owns distinct logical handles');
  assert.equal(new Set(handles.map(t=>t.f)).size,4);
  assert.equal(backend.tiles.get('L\0'+'23,23').contentVersion.flatRGBA,color);
 }
 assert.equal(created,8);assert.equal(destroyed,0);assert.equal(checks,6);
 const before=[...backend.tiles.values()].map(t=>t.layer[t.l]);
 for(const t of patch.tiles)t.solid=0xff674b30;
 error=1285;
 await assert.rejects(context.restore({entries:[],keepIndex:true,patch}),/Patch GL/);
 assert.equal(pendingTiles.size,0);assert.equal(backend.dirtyConfirmed.size,576);
 assert.equal(created-destroyed,4);
 for(const [i,t]of [...backend.tiles.values()].entries()){
  assert.equal(t.layer[t.l],before[i]);assert.ok(!before[i].released);
 }
 // A first fill may replace a small working window and upload opaque
 // detail over a single full clear. Nothing changes before validation.
 backend.dirtyConfirmed.clear();error=0;
 for(const image of before)backend.release(image);
 backend.tiles.clear();
 const window=backend.liveTarget={t:1,f:2,w:1024,h:1024,crop:true};
 backend.presentationPyramid.clear=()=>{};
 const blits=[];gl.blitFramebuffer=(...args)=>blits.push(args);
 const pixels=new Uint8Array(128*128*4).fill(255);pixels[0]=3;
 patch.tiles[0]={key:'0,0',pixels};
 pixels[3]=254;assert.equal(backend.prepareSolidCover(patch,keys),undefined);
 pixels[3]=255;
 const cover=backend.prepareSolidCover(patch,keys);
 assert.equal(cover.overlay.details.length,1);
 assert.equal(backend.liveTarget,window);
 assert.equal(backend.tiles.size,0);
 assert.deepEqual(blits[0].slice(0,8),[0,0,128,128,0,3000,128,2872]);
 cover.commit(false);
 assert.equal(backend.tiles.size,576);assert.equal(backend.liveTarget.w,3000);
 assert.equal(backend.tiles.get('L\0'+'0,0').contentVersion.flatRGBA,undefined);
 assert.equal(backend.tiles.get('L\0'+'23,23').contentVersion.clipped,true);
 const detail=backend.tiles.get('L\0'+'0,0');
 const install=async red=>{
  const fresh=pixels.slice();fresh[0]=red;
  patch.tiles[0]={key:'0,0',pixels:fresh};
  await context.restore({entries:[],keepIndex:true,patch});
  pendingTiles.clear();[patch.from,patch.to]=[patch.to,patch.from];
  assert.equal(runInNewContext('flatEdge.detailPixels',context).get(detail.contentVersion),fresh);
  return detail.layer[detail.l];
 };
 const one=await install(4),two=await install(13);
 assert.notEqual(one,two);
 const total=created;
 assert.equal(await install(4),one);assert.equal(await install(13),two);
 assert.equal(created,total);
 assert.notEqual(await install(6),one,'never reuse a previous texture for different pixels');
 error=1285;
 const visible=detail.layer[detail.l];
 await assert.rejects(install(13),/Patch GL/);
 assert.equal(detail.layer[detail.l],visible);
 backend.dirtyConfirmed.clear();error=0;
 backend.windowedComposite=true;
 await install(77);
 assert.equal(backend.liveTarget.crop,true);
 assert.equal(backend.liveTarget.w,1024);assert.equal(backend.liveTarget.h,1024);
 assert.equal(backend.liveTarget.x,0);assert.equal(backend.liveTarget.y,1976);
 assert.deepEqual([...backend.liveTarget.exterior],[48,75,103,255]);
 assert.deepEqual(blits.at(-1).slice(0,8),[0,0,128,128,0,1024,128,896]);
 const old=backend.liveTarget;
 gl.readPixels=(x,y,w,h,format,type,out)=>{
   assert.equal(w,1024);assert.equal(h,1024);
   out.set([9,8,7,255],(h-1)*w*4);out.set([1,2,3,255],0);
 };
 const image=backend.readViewport();
 assert.deepEqual([...image.slice(0,4)],[9,8,7,255]);
 assert.deepEqual([...image.slice(1023*3000*4,1023*3000*4+4)],[1,2,3,255]);
 assert.deepEqual([...image.slice(-4)],[48,75,103,255]);
 const held=await install(19);
 assert.equal(backend.liveTarget,old);
 context.visibilityEpoch=4;
 const confirm=()=>runInNewContext('flatEdge.displaySequence=lastSent;flatEdge.displayEpoch=visibilityEpoch;',context);
 confirm();
 const newer=await install(70),other=backend.liveTarget;
 assert.notEqual(other,old);
 const submitted=blits.length;
 confirm();
 assert.equal(await install(19),held);
 assert.equal(backend.liveTarget,old);
 confirm();
 assert.equal(await install(70),newer);
 assert.equal(backend.liveTarget,other);
 assert.equal(blits.length,submitted);
 assert.equal(context.metrics.coverSwaps,2);
 confirm();
 assert.notEqual(await install(11),held);
 assert.equal(blits.length,submitted+1,'check hidden detail bytes before reusing an image');
 assert.equal(context.metrics.coverSwaps,2);
 confirm();
 context.visibilityEpoch++;
 await install(70);
 assert.equal(context.metrics.coverSwaps,2);
 // A failed exchange cannot orphan the visible handles or swap the target.
 confirm();
 const still=await install(34),stillShown=backend.liveTarget;
 confirm();
 error=1285;
 await assert.rejects(install(70),/Patch GL/);
 assert.equal(detail.layer[detail.l],still);
 assert.equal(backend.liveTarget,stillShown);
 assert.equal(backend.dirtyConfirmed.size,576);

 // Tiled publication can reverse two already checked positions without
 // even a fence. A new submission still has to be checked, and a lost
 // device never swaps the live handle, even after both pictures passed.
 backend.tiledPresentation=true;
 backend.dirtyConfirmed.clear();error=0;
 const a=await install(1);confirm();
 const b=await install(2);confirm();
 const barriers=checks;
 assert.equal(await install(1),a);confirm();
 assert.equal(await install(2),b);confirm();
 assert.equal(checks,barriers);
 assert.equal(context.metrics.checkedCoverSwaps,2);
 gl.isContextLost=()=>true;
 await assert.rejects(install(1),/context lost/);
 assert.equal(detail.layer[detail.l],b);
 gl.isContextLost=()=>false;backend.dirtyConfirmed.clear();
 await install(44);confirm();const expected=await install(55);confirm();
 backend.coverCheck=null;
 error=1285;
 await assert.rejects(install(44),/Patch GL/);
 assert.equal(detail.layer[detail.l],expected);
});

test('an empty or hidden layer above the patch does not mask it',()=>{
 const file=readFileSync(new URL('../src/drawing.worker.mjs',import.meta.url),'utf8');
 const check=runInNewContext('('+file.slice(file.indexOf('function unobscured('),file.indexOf('function coherentForPatch('))+')');
 const s={visible:true,opacity:1},b={surfaceStack:['paper','L','above'],surfaceStyles:new Map([['above',s]]),tiles:new Map()};
 const keys=new Set(['4,5']);
 assert.equal(check(b,'L',keys),true);
 b.tiles.set('1',{surfaceKey:'above',key:'4,6'});
 assert.equal(check(b,'L',keys),true);
 b.tiles.set('2',{surfaceKey:'above',key:'4,5'});
 assert.equal(check(b,'L',keys),false);
 s.visible=false;
 assert.equal(check(b,'L',keys),true);
 s.visible=true;s.opacity=0;
 assert.equal(check(b,'L',keys),true);
 s.opacity=1;s.blend={adjustment:{}};
 b.tiles.clear();
 assert.equal(check(b,'L',keys),false);
 assert.equal(check(b,'unknown',keys),false);
});

test('brush display swap needs the exact acknowledged inverse and an unchanged visibility epoch',()=>{
 const file=readFileSync(new URL('../src/drawing.worker.mjs',import.meta.url),'utf8');
 const start=file.indexOf('function historyComposite('),end=file.indexOf('async function restore(',start);
 const backend={surfaceStack:[],surfaceStyles:new Map,dirtyConfirmed:new Set,overlayDirty:new Map,previews:new Map};
 const sent=[],keys=new Set(['0,0']);
 const context={renderer:{backend,previewStates:new Map,document:{jobs:[]}},coherentForPatch:()=>true,
  unified:true,directGroups:false,pendingTiles:new Set,publishing:false,lastSent:1,acknowledged:1,
  visibilityEpoch:2,stamp:null,formalGate:null,waiting:new Set,readyTickets:new Set,inkCandidate:null,
  sink:{layers:new Map,retired:new Set,changed:new Set},latestView:null,serial:1,metrics:{publications:0},
  setTimeout(){},checkReceipt(){},stats(){},postToHost:m=>sent.push(m)};
 runInNewContext(file.slice(start,end),context);
 for(const mode of ['wrong stroke','new epoch','correct']){
  context.pendingTiles.clear();
  context.inkEdge={keys,token:'8',undo:false,stack:backend.surfaceStack,styles:backend.surfaceStyles,displaySequence:1};
  const submit=context.historyComposite([{id:mode==='wrong stroke'?9:8,direction:'undo'}],keys);
  context.pendingTiles.add('0,0');
  if(mode==='new epoch')context.visibilityEpoch++;
  submit();
  assert.equal(sent.length,mode==='correct'?1:0);
 }
 assert.equal(sent[0].pages[0].swap,true);assert.equal(context.pendingTiles.size,0);
});

test('patch reuse only borrows the same indexed slot and resends from the intact journal on a miss',async()=>{
 const payloads=[];
 const session=new DrawingSessionPort({call:async(method,args)=>{
   assert.equal(method,'restore');
   payloads.push(structuredClone(args.entries));
   if(args.entries[0]?.reuse)return {resend:true};
   return {session:{id:1},info:{}};
 },update(){}});
 const record={seed:[1,2],preset:{},commands:[[1,2]],raw:[{}],geometry:[{}],engine:'test'};
 const entry={record,surfaceKey:'paint',keys:['0,0'],cached:true};
 await session.restore([entry],null,true);
 await session.restore([{...entry,keys:['1,0']}],null,true,{surfaceId:'paint',tiles:[]});
 assert.equal(payloads[1][0].reuse,true);
 assert.equal(payloads[1][0].record,undefined);
 assert.deepEqual(payloads[2][0].record,{seed:[1,2],preset:{},commands:[[1,2]],engine:'test'});
 assert.equal(session.recordsByToken.get('restored:0'),record);
 assert.equal(record.raw.length,1);
});

test('a packed upload with a changed index goes once and releases exactly one disjoint transfer',async()=>{
 let calls=0;
 const session=new DrawingSessionPort({call:async(method,args,transfer)=>{
   calls++;
   const posted=structuredClone(args,{transfer});
   if(!posted.patch)return {session:{id:1},info:{}};
   assert.equal(posted.entries[0].reuse,undefined);
   assert.equal(posted.entries[0].record.engine,'test');
   const {storage,tiles}=posted.patch;
   assert.equal(tiles[1].pixels.buffer,storage);
   assert.equal(tiles[1].pixels[0],17);
   return {session:{id:2},info:{},storage};
 },update(){}});
 const entry={record:{engine:'test',commands:[]},surfaceKey:'paint',keys:['0,0'],cached:true};
 await session.restore([entry],null,true);
 const storage=new ArrayBuffer(128*128*4*2);
 const tiles=['0,0','1,0'].map((key,i)=>({key,pixels:new Uint8Array(storage,i*65536,65536).fill(16+i)}));
 await session.restore([{...entry,keys:['1,0']}],null,true,{surfaceId:'paint',transient:true,storage,tiles});
 assert.equal(storage.byteLength,0);assert.equal(calls,2);
 assert.equal(session.takeRasterBuffer(2*65536).byteLength,2*65536);
 assert.equal(session.takeRasterBuffer(2*65536),undefined);
});
