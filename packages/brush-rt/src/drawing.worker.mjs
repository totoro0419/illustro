import {spareLayer,reserveRaster,dropRasterReserve,retainDenseRaster,reverseDenseRaster} from '@rt/tile-history';
import {layerMaskCoverage,layerMaskTile} from '@rt/layer-mask-coverage';
import {GpuRenderer,compactWorkerReplay,canComposeFinalInk} from '@rt/renderer';
import {RealtimeSession} from '@rt/session';
import {WorkerStrokeSink} from '@rt/worker-stroke-sink';
import {reserveComposite,reserveBlankWindow,workTileRect,captureDocumentGroups,captureTilePages,denseTileRect,opaquePatch,stampOpaque,tilePages,ATLAS_SIZE} from '@rt/presentation-tiles';
import {historyYield,readLayerImages,readLayerGroup} from '@rt/history-io';
import {TILE} from '@rt/model';

globalThis.requestAnimationFrame=fn=>setTimeout(()=>fn(performance.now()),0);
let workNumber=0,running=0,switching=false,freshHost=false;
function postToHost(packet,transfer=[],generation=workNumber){self.postMessage({...packet,workNumber:generation},transfer);}
let renderer,session,sink,diagnostics=false,visibilityEpoch=0,latestView,initialView=false;
let publishing=false,publishRequested=false,lastSent=0,acknowledged=0,serial=0,sentPacket=null;
let formalGate=null,recordGate=false;const heldRecords=[],records=new Map,recordTokens=new WeakMap,pendingTiles=new Set;
const metrics={inkPackets:0,inkBytes:0,edgeHits:0,edgeMisses:0,gpuCaptures:0,bitmapBytes:0,publications:0,formal:[]};
let previewMaskId=null,previewMask=null;
const tokenFor=record=>recordTokens.get(record);
function remember(token,record){records.set(token,record);recordTokens.set(record,token);return record;}
function record(token){const value=records.get(token);if(!value)throw Error('Unknown stroke token');return value;}
// Preserve object identity in the tile and history indexes. Only a
// history cache miss needs commands from an opened checkpoint. Keep the
// replies private to this request, bounded and tied to its original work.
async function readReplay(list){
 const generation=list[0].deferred;
 for(let start=0;start<list.length;start+=32){
  const batch=list.slice(start,start+32),tokens=batch.map(tokenFor);
  const {port1,port2}=new MessageChannel();
  try{
   const reply=new Promise((resolve,reject)=>{
    port1.onmessage=({data})=>data.error?reject(Error(data.error)):resolve(data.records);
    port1.onmessageerror=()=>reject(Error('History replay transfer failed'));
   });
   postToHost({type:'readReplay',port:port2,tokens,generation},[port2]);
   const payload=await reply;
   for(const [i,item] of batch.entries()){
    if(records.get(tokens[i])!==item||item.deferred!==generation||
       !item.seed.every((v,j)=>v===payload[i]?.seed[j]))throw Error('Stale replay record');
    compactWorkerReplay(payload[i]);
    Object.assign(item,payload[i]);delete item.deferred;
   }
  }finally{port1.close();}
 }
}
function stats(includeTiles=false,moves=null){if(!renderer)return null;const r=renderer,b=r.backend,p=r.performanceSummary();
 if(includeTiles&&diagnostics){
  let images=0;
  for(const t of b.tiles.values())images+=1+Number(!!t.layer[1-t.l]);
  p.layerImageBytes=images*TILE*TILE*4;
 }
 if(p.instantPreview)p.instantPreview.samples=p.instantPreview.samples?.slice(-16);
 return {info:{...r.info,unified,directGroups,alpha:false,presentationOpaque:true},errors:r.errors,completions:r.completions.slice(-4),performance:{...p,execution:'document-tile-worker',publication:{...metrics,compositePixels:r.backend.gl&&r.backend.liveTarget?r.backend.liveTarget.w*r.backend.liveTarget.h:0,gpuWaiters:waiting.size,pictureWaiters:readyTickets.size+(sentPacket?.tickets.length??0),pendingTiles:pendingTiles.size,publishing,publishRequested,lastSent,acknowledged,changed:sink.changed.size,retired:sink.retired.size,formal:includeTiles?metrics.formal:[]}},
  document:{width:r.document.width,height:r.document.height,count:r.document.count,jobs:r.document.jobs.length},inflight:r.inflight,needsFrame:r.needsFrame,viewPending:r.viewPending,historyPreparing:r.historyPreparing,guardPreparing:r.guardPreparing,
  gates:{formal:!!formalGate,held:formalGate?.held??null,record:recordGate,heldRecords:heldRecords.length},proxy:{pending:r.proxy?.pending.size??0,finalizations:r.proxy?.finalizations.size??0,footprints:r.proxy?.footprints.size??0,error:r.proxy?.error},
  session:{seedSequence:session?.seedSequence??0,id:session?.id??0,errors:session?.errors??[],pendingRawCount:session?.pendingRawCount??0,rawAccepted:session?.rawAccepted??0,browserPredictions:session?.browserPredictions??0,historyPatchHits:session?.historyPatchHits??0,historyReplayFallbacks:session?.historyReplayFallbacks??0,fullDocumentRebuilds:session?.fullDocumentRebuilds??0,fullReplayStrokes:session?.fullReplayStrokes??0,cancelledStrokeCount:session?.cancelledStrokeCount??0},
  // Navigation only changes IDs for the moved records (e.g. cold redo).
  // Full tile inventories are still supplied for drain/inspect/checkpoints.
  ...(moves?{recordIds:moves.map(({token})=>[token,session.recordIds.get(records.get(token))])}:{}),
  ...(includeTiles?{tiles:[...b.tiles.values()].map(({surfaceKey,key,x,y})=>({surfaceKey,key,x,y})),recordIds:[...records].map(([token,value])=>[token,session.recordIds.get(value)])}:{}),presentationHeld:b.presentationHeld};
}
// One completion lane for all strokes. A ticket moves from GPU to the
// first coherent picture containing its submission. Later input cannot
// extend that ticket. Rejected pictures put their tickets back on the list.
const waiting=new Set,readyTickets=new Set;
// Reserve one unit per bounded batch of small jobs already in the GPU
// queue. Uncommitted input, large marks, other surfaces and copies never
// borrow these credits. Each ticket still has its own undo and receipt.
let tailGroup=null;
function groupCommit(request,primary,ids,surfaceKey){
 const tiles=session.recordTiles.get(primary)?.length;
 const commands=primary.commands.length;
 if(!request||ids.length!==1||!tiles||tiles>4||commands>128||waiting.size<3){
  tailGroup=null;return;
 }
 const epoch=renderer.navigationEpoch;
 if(!tailGroup||tailGroup.surfaceKey!==surfaceKey||tailGroup.epoch!==epoch||
    tailGroup.tiles+tiles>8||tailGroup.commands+commands>256||tailGroup.members.length>=4){
  tailGroup={surfaceKey,epoch,tiles:0,commands:0,members:[]};
 }
 tailGroup.members.push(request);tailGroup.tiles+=tiles;tailGroup.commands+=commands;
 if(tailGroup.members.length>1)postToHost({type:'queuedBatch',members:tailGroup.members});
}
// All commit promises released by one picture share a single status
// snapshot, even if individual tickets were superseded by undo.
let replies=[];
function commitReply(request,result,generation){
 replies.push({request,result});
 if(replies.length!==1)return;
 queueMicrotask(()=>{
  const batch=replies;replies=[];
  try{postToHost({type:'commitReplies',batch,state:stats()},[],generation);}
  catch(error){fail(error);}
 });
}
let publishQueued=false,receiptTimer;
function checkReceipt(){
 if(!sentPacket)return;
 postToHost({type:'checkPicture',sequence:lastSent});
 receiptTimer=setTimeout(checkReceipt,2000);
}
function fail(error){
 for(const waiter of settlements)waiter.reject(error);
 settlements.clear();
 for(const t of waiting)t.reject(error);
 for(const t of readyTickets)t.reject(error);
 for(const t of sentPacket?.tickets??[])t.reject(error);
 waiting.clear();readyTickets.clear();
 postToHost({type:'fault',message:error instanceof Error?error.message:String(error)});}
// Render work advances within the drawing worker, not from window rAF.
let frameScheduled=false,frameTimer,frameDue=Infinity,polls=0;
function scheduleFrame(){
 if(switching||!renderer||!session)return;
 // Worker rAF is only a watchdog. A new GL fence preempts an idle tick.
 // Back off on slow drivers; WebGPU continues from its completion promise.
 const glPending=renderer.inflight&&renderer.backend.gl&&renderer.backend.fence;
 const delay=glPending?Math.min(4,1<<Math.min(2,polls)):16;
 const due=performance.now()+delay;
 if(frameScheduled&&frameDue<=due)return;
 if(frameScheduled)clearTimeout(frameTimer);
 frameScheduled=true;frameDue=due;
 frameTimer=setTimeout(()=>{
  frameScheduled=false;if(switching||!renderer)return;
  if(renderer.disposed){
   if(waiting.size||readyTickets.size||settlements.size)fail(Error(renderer.errors.join(';')||'Renderer stopped'));
   return;
  }
  try{
   if(renderer.inflight&&renderer.backend.gl){polls++;renderer.backend.poll();}
   else session.frame(performance.now());
   presentView();
   if(renderer.errors.length||session.errors.length)throw Error([...renderer.errors,...session.errors].join(';'));
  }catch(error){fail(error);return;}
  if(waiting.size)collectFinished();
  if(readyTickets.size&&!publishing&&lastSent===acknowledged&&coherent())requestPublish();
  if(waiting.size||session.active||renderer.inflight||renderer.needsFrame||renderer.viewPending||renderer.guardPreparing||
    renderer.document.jobs.length||renderer.mailbox.value||renderer.strokeFrames.size||renderer.backend.previewGpuPending) scheduleFrame();
 },delay);
}
function collectFinished(){
 const r=renderer;
 for(const t of waiting){
  const stale=t.epoch!==r.navigationEpoch||t.ids.some(id=>r.supersededStrokes?.has(id));
  if(!stale&&!t.ids.every(id=>r.presentedStrokes.has(id)))continue;
  waiting.delete(t);
  if(tailGroup?.members.includes(t.request))tailGroup=null;
  for(const id of t.ids){r.presentedStrokes.delete(id);r.supersededStrokes?.delete(id);}
  if(stale||t.ids.some(id=>r.hiddenStrokeIds.has(id)))t.resolve({superseded:true});
  else {
   readyTickets.add(t);
   if(t.request)postToHost({type:'painted',request:t.request});
  }
 }
}
function waitForPresentation(ids,request){
 return new Promise((resolve,reject)=>{
  waiting.add({ids,request,epoch:renderer.navigationEpoch,resolve,reject});
  collectFinished();
  if(readyTickets.size)requestPublish();
  scheduleFrame();
 });
}
// Independent credit for live ink. Use the same FIFO transport so a
// retirement can never overtake an earlier update or resurrect old ink.
// While the browser is busy only the newest contents of each cell survive.
// Raw input and exact jobs are never coalesced here.
let inkInFlight=0,inkSequence=0,inkQueued=false;
function requestInk(){
 if(switching||!sink)return;
 if(sink.retired.size)requestPublish();
 if(inkQueued||inkInFlight||!sink.changed.size)return;
 inkQueued=true;
 queueMicrotask(()=>{
  inkQueued=false;
  if(switching||inkInFlight)return;
  try{
   const layers=sink.takeInk();
   if(!layers.length)return;
   const buffers=layers.map(l=>l.bytes.buffer);
   metrics.inkPackets++;
   for(const buffer of buffers)metrics.inkBytes+=buffer.byteLength;
   inkInFlight=++inkSequence;
   postToHost({type:'ink',sequence:inkInFlight,epoch:visibilityEpoch,layers},buffers);
  }catch(error){fail(error);}finally{notifySettled();}
 });
}
// Erasers, live paint and non-normal layer stacks need the actual pixels
// beneath the tip. Mirror a bounded set of already composed GL groups while
// a previous document is in transit. Never consume pendingTiles or tickets.
let mirrorFlight=0,mirrorSerial=0;
function mirrorPreview(){
 const b=renderer.backend;
 if(!unified||mirrorFlight||(!publishing&&lastSent===acknowledged)||!coherent()||
    !pendingTiles.size||(!b.previews.size&&!b.paintTiles?.size)||
    !latestView||latestView[12]>.5||latestView[14]>.5)return;
 if(pendingTiles.size>8*(ATLAS_SIZE/TILE)**2)return;
 // Mirror only changed tiles: larger document groups could hide an independent
 // stroke in a neighbouring cell. Send ready-to-present bitmaps so the input
 // thread never has to unpack a GPU atlas with synchronous drawImage calls.
 const pages=captureTilePages(b,pendingTiles,true);
 if(!pages.length)return;
 mirrorFlight=++mirrorSerial;
 postToHost({type:'mirror',epoch:visibilityEpoch,request:mirrorFlight,
  after:serial,through:session.id,pages},pages.map(page=>page.bitmap));
}
function requestPublish(){
 if(switching)return;
 publishRequested=true;
 if(publishing||lastSent>acknowledged||publishQueued)return;
 publishQueued=true;
 queueMicrotask(()=>{publishQueued=false;publish().catch(fail);});
}
function coherent(){const r=renderer;if(!r||r.backend.presentationHeld||r.historyPreparing||r.inflight||r.strokeFrames.size)return false;
 // CPU pictures cover the entire document. Keep them until their exact
 // replacement is composed; never leak the half-committed stroke underneath.
 // Merely queued overlays do not change the confirmed image. Only a
 // partially committed overlay must postpone a publication.
 for(const id of r.backend.overlayDirty.keys())if(r.ended.has(id))return false;
 return true;
}
let directGroups=false,unified=false,documentVersion=0,viewRequested=false;
function presentView(){
 if(!unified||!latestView||!viewRequested||!coherent()||pendingTiles.size||publishing)return;
 const b=renderer.backend,view=latestView;
 viewRequested=false;
 // Ordinary navigation uses the retained paper. Special modes need an exact
 // viewport sampled from this same target, never a partially committed one.
 if(documentVersion&&view[12]<.5&&view[14]<.5)return;
 // The unified host already positions an opaque white paper element under
 // its retained tiles. A clean empty document needs no screen-sized blank
 // bitmap, even on rotation. Special views still use the GPU sampler.
 if(!documentVersion&&view[12]<.5&&view[14]<.5&&!b.tiles.size&&!b.previews.size&&
    !b.dirtyConfirmed.size&&!b.paintTiles?.size&&!b.previewGpuPending&&!b.deferredHistoryDirty){
  b.setViewTransform(view);
  postToHost({type:'paper',view,version:0,epoch:visibilityEpoch});
  return;
 }
 if(b.liveTarget?.crop)b.ensureLiveTarget();
 b.setViewTransform(view);
 b.drawViewport(true);
 const bitmap=b.canvas.transferToImageBitmap();
 postToHost({type:'image',view,version:documentVersion,epoch:visibilityEpoch,bitmap,performance:{uploads:0}},[bitmap]);
}
async function publish(upload){
 if(publishing||!publishRequested||lastSent>acknowledged||!renderer||renderer.backend.presentationHeld)return;
 publishing=true;publishRequested=false;const epoch=visibilityEpoch,ready=coherent(),keys=ready?[...pendingTiles]:[];if(ready)pendingTiles.clear();
 let pages=[];
 const tickets=ready?[...readyTickets]:[];
 try{
  const direct=ready&&stamp&&stamp.keys.size===keys.length&&keys.every(k=>stamp.keys.has(k));
  if(ready&&keys.length&&inkCandidate){
   // Retain a predecessor only for a single, isolated stroke. A GPU
   // preview, grouped submission or another update cancels this proof.
   const c=inkCandidate;inkCandidate=null;
   if(keys.length<=8&&tickets.length===1&&tickets[0].ids.length===1&&tickets[0].ids[0]===c.id&&
      c.stack===renderer.backend.surfaceStack&&c.styles===renderer.backend.surfaceStyles&&
      c.epoch===epoch&&!renderer.document.jobs.length&&!renderer.previewStates.size&&!renderer.backend.previews.size){
    inkEdge=displayEdge={...c,keys:new Set(keys),token:String(c.id),undo:false};
   }
  }
  const hold=inkEdge&&displayEdge===inkEdge?inkEdge:visibilityEdge&&displayEdge===visibilityEdge?visibilityEdge:
   flatEdge&&displayEdge===flatEdge?flatEdge:edge;
  const retain=!!(ready&&unified&&!directGroups&&hold&&displayEdge===hold&&keys.length&&
   keys.length===hold.keys.size&&keys.every(k=>hold.keys.has(k)));
  const saved=retain&&hold.displaySequence===acknowledged&&hold.displayEpoch===epoch;
  if(ready)displayEdge=null;
  const stage=direct&&!saved&&!directGroups?stamp.stage:undefined;
  if(saved)pages=[{swap:true}];
  else if(directGroups)pages=captureDocumentGroups(renderer.backend,keys);
  else if(direct)pages=[{tiles:tilePages(keys,renderer.backend.width,renderer.backend.height).flat(),overlay:stamp.overlay}];
  else if(ready&&upload){
   const {offsets,storage}=upload;
   const raw=keys.filter(k=>offsets.has(k));
   const rest=keys.filter(k=>!offsets.has(k));
   const b=renderer.backend;
   const tiles=tilePages(raw,b.width,b.height).flat().map(t=>({...t,offset:offsets.get(t.key)}));
   pages=captureTilePages(b,rest);
   if(tiles.length){
    pages.push({tiles,storage});
    metrics.directUploads=(metrics.directUploads??0)+tiles.length;
   }
  }else pages=captureTilePages(renderer.backend,keys);
  if(ready)stamp=null;
  const retired=ready?sink.takeRetired():[];
  if(!pages.length&&!retired.length){
   // No new pixels: the previous coherent image has already been acknowledged.
   for(const t of tickets){readyTickets.delete(t);t.resolve();}
   return;
  }
  const sequence=++serial;
  if(formalGate?.stage==='picture'&&pages.length){formalGate.held='picture';await formalGate.promise;}
  for(const t of tickets)readyTickets.delete(t);
  receiptTimer=setTimeout(checkReceipt,2000);
  lastSent=sequence;sentPacket={tickets,keys,retired,hold:retain?hold:null,epoch};metrics.publications++;metrics.gpuCaptures+=pages.filter(p=>p.bitmap).length;metrics.bitmapBytes+=pages.reduce((n,p)=>n+(p.bitmap?p.bitmap.width*p.bitmap.height*4:0),0);
  if(unified&&pages.length){documentVersion=lastSent;viewRequested=true;}
  const dense=retain&&hold.dense;
  if(dense&&saved)metrics.largePaperSwaps=(metrics.largePaperSwaps??0)+1;
  postToHost({type:'picture',directGroups,retain,dense,stage,sequence:lastSent,epoch,pages,retired,state:stats()},pages.flatMap(p=>p.storage?[p.storage]:p.bitmap?[p.bitmap]:[]));
 }finally{publishing=false;presentView();if(publishRequested)requestPublish();notifySettled();}
}
// A recent, verified work can reclaim its GPU tiles. Each completed tile
// owns two RGBA8 textures. Its unused paint destination can hold the
// corresponding composited rectangle while detached. Even a 4k canvas
// with just a few marks therefore costs only the occupied tiles.
const recentWorks=new Map();
const TILE_PAIR_BYTES=2*TILE*TILE*4;
const MAX_RECENT_PAIRS=Math.floor((8*1024*1024)/TILE_PAIR_BYTES);
function releaseRecent(b,id){
 const entry=recentWorks.get(id);if(!entry)return;
 clearTimeout(entry.timer);recentWorks.delete(id);
 for(const t of entry.tiles.values())for(const image of t.layer)b.release(image);
}
function layoutKey(b){
 if(!b.gl||!b.unified||b.hasIsolation||b.gl.isContextLost())return null;
 const layers=[];
 for(const [id,s] of b.surfaceStyles){
  // Effects and masks may require additional regions outside the ink.
  if(s.mask||s.blend||s.clipKey)return null;
  layers.push([id,s.white,s.visible,s.opacity]);
 }
 return JSON.stringify([b.width,b.height,b.surfaceStack,layers]);
}
function copyCompositeRegions(b,tiles,save){
 // Parking tiny marks must not expand a 4K texture just to discard it.
 if(!save||!b.liveTarget||b.liveTarget.crop&&[...tiles.values()].some(t=>!workTileRect(b,t)))b.ensureLiveTarget();
 const g=b.gl,seen=new Set();
 g.disable(g.SCISSOR_TEST);
 for(const t of tiles.values()){
  if(seen.has(t.key))continue;
  seen.add(t.key);
  const scratch=save?spareLayer(b,t):t.layer[1-t.l],{x,y,w,h}=workTileRect(b,t);
  g.bindFramebuffer(g.READ_FRAMEBUFFER,save?b.liveTarget.f:scratch.f);
  g.bindFramebuffer(g.DRAW_FRAMEBUFFER,save?scratch.f:b.liveTarget.f);
  if(save)g.blitFramebuffer(x,y,x+w,y+h,0,0,w,h,g.COLOR_BUFFER_BIT,g.NEAREST);
  else g.blitFramebuffer(0,0,w,h,x,y,x+w,y+h,g.COLOR_BUFFER_BIT,g.NEAREST);
 }
 g.bindFramebuffer(g.FRAMEBUFFER,b.liveTarget.f);
 if(g.getError()!==g.NO_ERROR)throw Error('Recent artwork copy failed');
 return seen;
}
function parkWork(b,id){
 if(!id||!b.tiles.size||b.tiles.size>MAX_RECENT_PAIRS||!coherent()||!coherentForPatch()||
    b.previews.size||b.dirtyConfirmed.size||b.overlayDirty.size||renderer.previewStates.size||
    renderer.document.jobs.length||b.pendingHistory?.length||pendingTiles.size||lastSent!==acknowledged)return;
 const layout=layoutKey(b);if(!layout)return;
 const tiles=new Map();
 for(const [key,t] of b.tiles){
  if(t.active!=null||t.uncommittedOwner!=null||t.layer.length!==2||!b.surfaceStack.includes(t.surfaceKey)||
     t.x<0||t.y<0||t.x>=b.width||t.y>=b.height)return;
  tiles.set(key,{key:t.key,surfaceKey:t.surfaceKey,x:t.x,y:t.y,l:t.l,layer:t.layer});
 }
 releaseRecent(b,id);
 let count=tiles.size;
 for(const entry of recentWorks.values())count+=entry.tiles.size;
 while(recentWorks.size>=2||count>MAX_RECENT_PAIRS){
  const oldest=recentWorks.keys().next().value;
  count-=recentWorks.get(oldest).tiles.size;releaseRecent(b,oldest);
 }
 copyCompositeRegions(b,tiles,true);
 // Transfer ownership to the cache. clear() still owns stroke scratch,
 // masks and every undo image. No old record or brush is retained.
 for(const t of b.tiles.values())t.layer=[];
 const timer=setTimeout(()=>releaseRecent(b,id),90000);
 recentWorks.set(id,{layout,tiles,timer});
}
function resumeWork(b,id){
 if(!id||!recentWorks.has(id)||b.tiles.size||b.dirtyConfirmed.size)return false;
 const entry=recentWorks.get(id);
 if(entry.layout!==layoutKey(b)){releaseRecent(b,id);return false;}
 let keys;
 try{keys=copyCompositeRegions(b,entry.tiles,false);}
 catch{
  releaseRecent(b,id);b.clear();
  return false;
 }
 clearTimeout(entry.timer);recentWorks.delete(id);
 for(const [key,t] of entry.tiles){
  b.tiles.set(key,{...t,s:0,active:null,stroke:null,committedId:-1,opaque:false,contentVersion:{}});
 }
 for(const key of keys)pendingTiles.add(key);
 return true;
}

// The 512px transport atlas is independent of artwork size and background.
let prime=null,blankHint=0,earlyStroke=null;
function primeStroke(url){
 if(!url||earlyStroke)return;
 try{
  const worker=new Worker(url,{type:'module'});
  earlyStroke={worker,url};
  worker.onerror=()=>{if(earlyStroke?.worker===worker){worker.terminate();earlyStroke=null;}};
 }catch{/* Retry through normal init. */}
}
function takeStroke(url){
 const previous=earlyStroke;earlyStroke=null;
 if(previous&&previous.url===url)return previous.worker;
 previous?.worker.terminate();
 return new Worker(url,{type:'module'});
}
async function primeDevice(backend){
 // Only the unattached backend exists here. Its initial small target
 // can be replaced without creating a session or history for a dummy work.
 const b=await GpuRenderer.prepareBackend(new OffscreenCanvas(ATLAS_SIZE,ATLAS_SIZE),512,384,backend,
  {webglDesynchronized:false,strokeHandoff:true,tiledPresentation:true});
 try{
  GpuRenderer.warmLayer(b);
  // Only the transport atlas is reused. The actual initial viewport
  // is drawn with its own document dimensions when the host attaches.
  for(const page of captureTilePages(b,['0,0']))page.bitmap.close();
  if(!workNumber&&b.gl)self.postMessage({type:'primedWebGL'});
  return b;
 }catch(error){b.destroy();throw error;}
}
// Validate the nested stroke worker separately from the GPU queue.
function canonicalReady(worker){
 return new Promise((resolve,reject)=>{
  const finish=error=>{
   worker.removeEventListener('message',receive);
   worker.removeEventListener('error',fail);
   if(error)reject(error);else resolve(true);
  };
  const receive=event=>{if(event.data.type==='inkReady')finish();};
  const fail=()=>finish(Error('Stroke worker unavailable'));
  worker.addEventListener('message',receive);
  worker.addEventListener('error',fail);
  worker.postMessage({type:'readyForInk'});
 });
}
async function readyForInk(b){
 const g=b.gl;
 if(!g){await b.device.queue.onSubmittedWorkDone();return true;}
 const sync=g.fenceSync(g.SYNC_GPU_COMMANDS_COMPLETE,0);
 if(!sync)throw Error('Cannot check device readiness');
 try{
  g.flush();
  const start=performance.now();
  for(let delay=2;;delay=Math.min(32,delay*2)){
   const result=g.clientWaitSync(sync,0,0);
   if(result===g.ALREADY_SIGNALED||result===g.CONDITION_SATISFIED)return true;
   if(result===g.WAIT_FAILED||g.isContextLost()||performance.now()-start>60000)throw Error('Device did not become ready');
   await new Promise(resolve=>setTimeout(resolve,delay));
  }
 }finally{g.deleteSync(sync);}
}
async function init(m){
 // Allow the last outstanding background read to release its GPU buffers.
 // Before this barrier, replies still carry the old work number.
 if(m.reuse){
  // No further frame for the outgoing viewport. A WebGL fence must
  // still be polled explicitly, even when no view is scheduled.
  switching=true;
  const until=performance.now()+250;
  while((running>1||publishing||renderer?.inflight||renderer?.guardPreparing||renderer?.historyPreparing||
    renderer?.backend?.viewSubmission||renderer?.backend?.pending)&&performance.now()<until){
    renderer?.backend?.poll?.();
    await new Promise(done=>setTimeout(done,4));
   }
 }
 if(!m.reuse){
  workNumber=m.workNumber;
  const nativeNow=performance.now.bind(performance),offset=performance.timeOrigin-m.timeOrigin;Object.defineProperty(performance,'now',{value:()=>nativeNow()+offset});Object.defineProperty(performance,'timeOrigin',{value:m.timeOrigin});
 }
 diagnostics=!!m.diagnostics;
 const nextSink=new WorkerStrokeSink(requestInk);nextSink.documentSpace=true;
 const options={...m.options,deferBlankTarget:true,tiledPresentation:true,strokeOverlay:{...m.options.strokeOverlay,sink:nextSink,documentSpace:true}};
 let startedWorker=null;
 if(m.reuse){
  if(running!==1||!renderer||!session||session.active||session.resolvers.size||session.pendingInputs.size||
    session.errors.length||heldRecords.length||formalGate||recordGate||publishing||waiting.size||readyTickets.size||
    sentPacket?.tickets.length||renderer.backend.paintTiles?.size)throw Error('Previous work has active operations: '+JSON.stringify({running,active:!!session?.active,
      input:session?.pendingInputs.size,resolvers:session?.resolvers.size,publishing,waiting:waiting.size,ready:readyTickets.size,
      sent:sentPacket?.tickets.length,painting:renderer?.backend.paintTiles?.size}));
  workNumber=m.workNumber;tailGroup=null;
  clearTimeout(receiptTimer);dropEdge(renderer.backend);session.worker.terminate();
  parkWork(renderer.backend,m.parkKey);
  renderer=renderer.restartDocument(m.documentWidth,m.documentHeight,options);
  records.clear();pendingTiles.clear();sentPacket=previewMask=previewMaskId=stamp=displayEdge=latestView=null;
  visibilityEpoch=serial=lastSent=acknowledged=documentVersion=0;
  switching=publishRequested=viewRequested=initialView=false;
  for(const key of Object.keys(metrics))metrics[key]=key==='formal'?[]:0;
 }else{
  // The stroke module needs no GPU state. Fetch and evaluate it during
  // device acquisition rather than starting a second load after linking.
  const worker=takeStroke(m.canonicalUrl);
  let failed=false;
  worker.onerror=()=>{failed=true;};
  try{
   const prepared=await prime;
   prime=null;
   if(prepared&&!prepared.lost&&!prepared.error&&!prepared.gl?.isContextLost()){
    renderer=GpuRenderer.attachBlank(prepared,m.documentWidth,m.documentHeight,options);
   }else renderer=await GpuRenderer.create(new OffscreenCanvas(ATLAS_SIZE,ATLAS_SIZE),m.documentWidth,m.documentHeight,m.backend,options);
   if(failed)throw Error('Stroke module failed to load');
   worker.onerror=null;startedWorker=worker;
  }catch(error){worker.terminate();throw error;}
 }
 mirrorFlight=inkInFlight=0;sink=nextSink;freshHost=true;
 unified=!!(m.unified&&renderer.backend.gl);directGroups=unified&&m.directGroups;renderer.backend.unified=unified;
 renderer.backend.windowedComposite=unified&&!directGroups;
 // An import, a restored work, or a changed draft must not carry an
 // unused scratch allocation. A new blank rechecks the size at the gate.
 const attached=renderer.backend;
 if(attached.blankTarget&&(!options.blank||!attached.windowedComposite||attached.liveTarget)){
  attached.release(attached.blankTarget);attached.blankTarget=null;
 }
 session=new RealtimeSession(renderer,m.canonicalUrl,startedWorker);const receive=session.worker.onmessage;session.worker.onmessage=event=>{if(recordGate&&event.data.type==='record')heldRecords.push(event);else receive(event);};
 if(!m.reuse){
 const b=renderer.backend,render=b.render.bind(b),poll=b.poll?.bind(b);if(poll)b.poll=()=>{poll();return false;};
 b.historyComposite=historyComposite;
 // The device can disappear after the last fence, while only the display
 // receipt is outstanding. No further render is guaranteed to wake it.
 if(b.gl)b.canvas.addEventListener('webglcontextlost',notifySettled);
 else b.device.lost.then(notifySettled);
 b.render=(...args)=>{
  // Empty tiled documents have no viewport pass: paper lives in the
  // presentation layer. Do not create a fence for a no-op style change.
  // The separate ink surface owns pen-up while the canonical result
  // is still in flight. Nothing has been issued to GL for this preview.
  const onlyInk=b.gl&&args[0]?.finished&&b.independentPreviewIds.has(args[0].id)&&
     !b.presentationHeld&&!b.previewPressure&&!b.overlayDirty.size&&!b.deferredHistoryDirty;
  // The previous fence includes this exact composite. Keep the normal
  // overlay retirement / ticket protocol without another empty GL fence.
  const composed=b.lastSubmission?.composedStroke;
  const receipt=!args[0]&&composed!==undefined&&renderer.strokeFrames.has(composed)&&
     !b.presentationHeld&&!b.previewPressure&&!b.overlayDirty.size&&!b.deferredHistoryDirty;
  if((onlyInk||receipt||!args[0]&&!b.tiles.size)&&!args[1].length&&!args[2]?.length&&!b.previews.size&&
     !b.dirtyConfirmed.size&&!b.pendingHistory?.length&&!b.previewGpuPending&&
     (!b.presentationHeld||freshHost)&&!b.error&&!b.lost&&!b.gl?.isContextLost()){
   b.lastSubmission={compositedTiles:0,compositedLayerPasses:0,presentationSubmitted:true};
   requestPublish();
   return Promise.resolve();
  }
  if(edge&&(args[1].length||args[2]?.length||!b.presentationHeld&&b.dirtyConfirmed.size))dropEdge(b);
  const composeFinal=canComposeFinalInk(b,args[1],renderer.document.jobs,renderer.ended,args[2]??[]);
  const at=performance.now(),pending=render(...args,composeFinal);
  if(b.gl&&b.fence){polls=0;scheduleFrame();}
  if(b.lastSubmission?.lowerHits)metrics.lowerHits=(metrics.lowerHits??0)+b.lastSubmission.lowerHits;
  const changed=b.lastSubmission?.compositionKeys;
  if(changed?.length){
   stamp=null;displayEdge=null;inkEdge=null;
   // Only the exact GPU composition requested by one visibility toggle can
   // authorize a display swap. Other render jobs invalidate the transition.
   if(visibilityEdge?.pending&&!args[1].length&&!args[2]?.length&&
      changed.length===visibilityEdge.keys.size&&changed.every(k=>visibilityEdge.keys.has(k))){
    visibilityEdge.pending=false;displayEdge=visibilityEdge;
   }else visibilityEdge=null;
  }
  for(const key of b.lastSubmission?.compositionKeys??[])pendingTiles.add(key);
  if(diagnostics){metrics.formal.push({composeFinal,at:performance.timeOrigin+at,cpuMs:performance.now()-at,jobs:args[1].length,strokes:new Set(args[1].map(j=>j.id)).size,tiles:new Set(args[1].map(j=>j.key)).size,commands:args[1].reduce((n,j)=>n+j.commands.length,0),compositedTiles:b.lastSubmission?.compositedTiles??0});if(metrics.formal.length>1200)metrics.formal.shift();}
  return Promise.resolve(pending).then(async result=>{if(formalGate?.stage==='formal'&&args[1].length){formalGate.held='formal';await formalGate.promise;}return result;});
 };
 // No viewport copy, fence or borrowed default framebuffer exists here.
 // History/reload also invalidate document tiles through this same port.
 b.presentView=()=>true;b.presentCurrent=()=>{requestPublish();return true;};
 }
 renderer.onContentReady=()=>{collectFinished();mirrorPreview();requestPublish();};renderer.setPerformanceEnabled(diagnostics);return stats(true);
}
async function readTiles(requests,optional=false){
 const b=renderer.backend,result=[],generation=thumbnailGeneration;
 const obsolete=optional?()=>switching||generation!==thumbnailGeneration||session.active:null;
 // Fill the existing bounded readback groups with real tiles. Allocate a
 // transparent result only when a request has no physical texture.
 const occupied=[],images=[];
 async function flush(){
  // Cancel only speculative thumbnail/checkpoint reads. A pen down can
  // supersede a pending transfer even if the pen lifts before its fence.
  const pixels=await readLayerGroup(b,images,obsolete);
  for(let i=0;i<occupied.length;i++)occupied[i].pixels=pixels[i];
  images.length=occupied.length=0;
 }
 for(const request of requests){
  const tile=b.tiles.get(request.surfaceId+'\u0000'+request.key);
  const entry={...request};result.push(entry);
  if(!tile){entry.pixels=new Uint8Array(TILE*TILE*4);continue;}
  const solid=tile.contentVersion?.flatRGBA;
  if(solid!==undefined){
   if(tile.contentVersion.clipped){
    const dst=new Uint32Array(TILE*TILE),w=Math.min(TILE,b.width-tile.x),h=Math.min(TILE,b.height-tile.y);
    for(let y=0;y<h*TILE;y+=TILE)dst.fill(solid,y,y+w);
    entry.pixels=new Uint8Array(dst.buffer);
   }else entry.pixels=new Uint8Array(new Uint32Array(TILE*TILE).fill(solid).buffer);
   continue;
  }
  // Returned buffers can be transferred to the host. Keep the immutable
  // copy associated with the current tile version in the drawing worker.
  const detail=flatEdge?.detailPixels?.get(tile.contentVersion);
  if(detail){entry.pixels=detail.slice();continue;}
  occupied.push(entry);images.push(tile.layer[tile.l]);
  if(occupied.length===(optional?8:16))await flush();
 }
 if(occupied.length)await flush();
 return result;
}
// A thumbnail is disposable. A command arriving during a read or a yield
// invalidates it even if the document has already returned to idle.
let thumbnailGeneration=0;
const invalidatesThumbnail=new Set(['begin','commit','restore','paintTiles','init','prepareHistory','navigate','styles','stack','destroy']);
// Read only occupied tiles, in the same bounded batches as history. The first
// pass finds the real alpha bounds, including tiny marks far from the center.
async function layerThumbnail(surfaceKey,white){
 const r=renderer,b=r.backend,{width,height}=b,side=96,padding=6;
 const mask=b.surfaceStyles?.get(surfaceKey)?.mask;
 const generation=thumbnailGeneration;
 let started=performance.now();
 const available=()=>generation===thumbnailGeneration&&!switching&&!session.active&&!r.inflight&&!r.document.jobs.length&&!r.historyPreparing&&!b.presentationHeld;
 if(!available())return null;
 const requests=[...b.tiles.values()].filter(t=>t.surfaceKey===surfaceKey);
 const retained=requests.length<=128,occupied=[];
 const sourceEdge=edge?.surface===surfaceKey?edge:null;
 const tiles=sourceEdge?.pixels;
 // Exact flat colors follow the immutable content version. Painting,
 // navigating, or replacing a slot supplies a new version without this tag.
 const swatches=new Map();
 const readBatch=async batch=>{
  const valid=tiles&&edge===sourceEdge&&sourceEdge.pixels===tiles;
  const found=batch.map(t=>{
   const solid=t.contentVersion?.flatRGBA;
   if(solid===undefined)return flatEdge?.detailPixels?.get(t.contentVersion)??(valid?tiles.get(t.key):undefined);
   let data=swatches.get(solid);
   if(!data){
    data=new Uint8Array(new Uint32Array(TILE*TILE).fill(solid).buffer);
    if(swatches.size<8)swatches.set(solid,data);
   }
   return data;
  });
  const missing=batch.filter((_,i)=>!found[i]);
  let images=[];
  if(missing.length){
   try{images=await readLayerImages(b,missing.map(t=>t.layer[t.l]),()=>!available());}
   catch(error){
    if(error.message==='Projection checkpoint capture is stale')return null;
    throw error;
   }
  }
  let index=0;
  return found.map(data=>data??images[index++]);
 };
 let left=width,top=height,right=0,bottom=0;
 const size=t=>[Math.min(TILE,width-t.x),Math.min(TILE,height-t.y)];
 for(let at=0;at<requests.length&&!white;at+=8){
  if(!available())return null;
  const batch=requests.slice(at,at+8),images=await readBatch(batch);
  if(!images||!available())return null;
  for(let i=0;i<batch.length;i++){
   const tile=batch[i],pixels=images[i],[w,h]=size(tile),coverage=mask?layerMaskTile(mask,tile.key):255;
   let x0=w,y0=h,x1=0,y1=0;
   if(coverage===255&&tile.contentVersion?.flatRGBA!==undefined){
    if(!pixels[3])continue;
    x0=0;y0=0;x1=w;y1=h;
   }else for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const at=y*TILE+x;
    if(!pixels[at*4+3]||!(typeof coverage==='number'?coverage:coverage[at]))continue;
    x0=Math.min(x0,x);y0=Math.min(y0,y);x1=Math.max(x1,x+1);y1=Math.max(y1,y+1);
   }
   if(x1<=x0)continue;
   left=Math.min(left,tile.x+x0);top=Math.min(top,tile.y+y0);
   right=Math.max(right,tile.x+x1);bottom=Math.max(bottom,tile.y+y1);
   occupied.push({tile,coverage,...(retained?{pixels}:{} )});
  }
  if(at+8<requests.length&&performance.now()-started>=4){
   await historyYield();started=performance.now();
  }
 }
 if(white){left=top=0;right=width;bottom=height;}
 if(right<=left||bottom<=top)return {data:null,bounds:null};
 const canvas=new OffscreenCanvas(side,side),ctx=canvas.getContext('2d',{willReadFrequently:true});
 const scale=Math.min((side-padding*2)/(right-left),(side-padding*2)/(bottom-top));
 const x=(side-(right-left)*scale)/2,y=(side-(bottom-top)*scale)/2;
 if(white){ctx.fillStyle='#fff';ctx.fillRect(x,y,(right-left)*scale,(bottom-top)*scale);}
 else{
  // Request matching read-friendly contexts at both ends of the reduction.
  // A synchronous readback per tile would monopolise the worker that
  // also accepts Undo.
  const tileCanvas=new OffscreenCanvas(TILE,TILE),tileContext=tileCanvas.getContext('2d',{willReadFrequently:true});
  let loaded;
  for(let at=0;at<occupied.length;at+=8){
   if(!available())return null;
   const batch=occupied.slice(at,at+8);
   const images=retained?batch.map(entry=>entry.pixels):await readBatch(batch.map(entry=>entry.tile));
   if(!images||!available())return null;
   for(let i=0;i<batch.length;i++){
    const {tile,coverage}=batch[i],[w,h]=size(tile),source=images[i];
    if(coverage!==255||loaded!==source){
     const pixels=coverage===255?new Uint8ClampedArray(source.buffer,source.byteOffset,source.byteLength):new Uint8ClampedArray(source);
     if(coverage!==255)for(let p=0;p<TILE*TILE;p++)pixels[p*4+3]*=(typeof coverage==='number'?coverage:coverage[p])/255;
     tileContext.putImageData(new ImageData(pixels,TILE,TILE),0,0);
     loaded=coverage===255?source:undefined;
    }
    ctx.drawImage(tileCanvas,0,0,w,h,x+(tile.x-left)*scale,y+(tile.y-top)*scale,w*scale,h*scale);
   }
   if(at+8<occupied.length&&performance.now()-started>=4){
    await historyYield();started=performance.now();
   }
  }
 }
 return {data:ctx.getImageData(0,0,side,side).data,bounds:[left/width,top/height,right/width,bottom/height]};
}

function occupiedTile(pixels){
 const words=pixels.byteOffset%4?pixels:new Uint32Array(pixels.buffer,pixels.byteOffset,pixels.byteLength/4);
 for(let i=0;i<words.length;i++)if(words[i])return true;
 return false;
}
async function seed(cache,occupied=false){
 const b=renderer.backend;
 const upload=(surfaceId,key,pixels)=>{
  if(!occupied&&!occupiedTile(pixels))return;
  const t=b.tile(key,surfaceId,pixels);
  if(!b.gl)b.device.queue.writeTexture({texture:t.layer[t.l]},pixels,{bytesPerRow:TILE*4},[TILE,TILE]);
  t.contentVersion={};t.opaque=false;t.committedId=-1;b.dirtyConfirmed.add(key);
 };
 if(cache.version===2){for(const l of cache.layers)for(const t of l.tiles)upload(l.surfaceId,t.key,t.pixels);}
 else for(const l of cache.layers)for(let ty=0;ty<Math.ceil(cache.height/TILE);ty++)for(let tx=0;tx<Math.ceil(cache.width/TILE);tx++){const a=new Uint8Array(TILE*TILE*4),w=Math.min(TILE,cache.width-tx*TILE),h=Math.min(TILE,cache.height-ty*TILE);for(let y=0;y<h;y++){const from=((ty*TILE+y)*cache.width+tx*TILE)*4;a.set(l.pixels.subarray(from,from+w*4),y*TILE*4);}upload(l.surfaceId,tx+','+ty,a);}
}
// Fresh blank white documents have canonical white raster blocks already.
// Seed the exact new GPU layer from one reusable tile rather than materializing
// full-document RGBA arrays, transferring them, and replaying a geometry resize.
function seedFreshWhite(surfaceKey){
 const b=renderer.backend,width=renderer.document.width,height=renderer.document.height;
 const full=new Uint8Array(b.gl?4:TILE*TILE*4);full.fill(255);
 for(let ty=0;ty<Math.ceil(height/TILE);ty++)for(let tx=0;tx<Math.ceil(width/TILE);tx++){
  const w=Math.min(TILE,width-tx*TILE),h=Math.min(TILE,height-ty*TILE),key=tx+','+ty;
  let pixels=full;
  if(w!==TILE||h!==TILE){
   pixels=new Uint8Array(TILE*TILE*4);
   for(let y=0;y<h;y++)pixels.fill(255,y*TILE*4,(y*TILE+w)*4);
  }
  const t=b.tile(key,surfaceKey,pixels);
  if(!b.gl)b.device.queue.writeTexture({texture:t.layer[t.l]},pixels,{bytesPerRow:TILE*4},[TILE,TILE]);
  t.committedId=-1;b.dirtyConfirmed.add(key);
 }
}
// One reversible edge. Small patches use up to 16 MiB for the pair of
// packed images. A dense transform instead parks the previous layer
// and composite within the history budget. The journal owns both edits.
let edge=null,stamp=null,displayEdge=null,visibilityEdge=null,inkEdge=null,inkCandidate=null,flatEdge=null;
// Reuse only the existing reversible display slot. Actual GPU composition
// still runs in its original order, so all readers see the current image.
function applyStyles(r,styles){
 const b=r.backend,before=b.surfaceStyles,old=visibilityEdge;
 const eligible=unified&&!directGroups&&before?.size===styles.length&&
  !b.dirtyConfirmed.size&&!pendingTiles.size&&!publishing&&!stamp&&lastSent===acknowledged&&
  !b.previews.size&&!r.previewStates.size&&!r.document.jobs.length&&coherent()&&coherentForPatch();
 r.setSurfaceStyles(styles);
 if(before===b.surfaceStyles)return;
 dropEdge(b);
 if(!eligible||!b.dirtyConfirmed.size||b.dirtyConfirmed.size>128)return;
 let switched=null;
 for(const [key,style] of b.surfaceStyles){
  const prior=before.get(key);
  if(!prior||prior.opacity!==style.opacity||prior.white!==style.white||
     prior.mask||style.mask||prior.blend||style.blend||prior.clipKey||style.clipKey||
     prior.isolationKey||style.isolationKey)return;
  if(prior.visible!==style.visible){
   if(switched!==null||style.white)return;
   switched=key;
  }
 }
 if(switched===null)return;
 const keys=new Set(b.dirtyConfirmed);
 const reverse=old&&!old.pending&&old.styles===before&&old.stack===b.surfaceStack&&
  switched===old.switched&&keys.size===old.keys.size&&[...keys].every(key=>old.keys.has(key));
 visibilityEdge={switched,styles:b.surfaceStyles,stack:b.surfaceStack,keys,pending:true,
  displaySequence:reverse?old.displaySequence:undefined,displayEpoch:reverse?old.displayEpoch:undefined};
}
// At most one dense inverse. Give back both inactive GPU objects
// and paper after a burst, even when no other command is received.
// The drawing port owns the proof, so it revokes it before asking
// the display port to release the corresponding version.
let sheetTimer;
function retireSheetLater(version){
 clearTimeout(sheetTimer);
 const generation=workNumber;
 const retire=()=>{
  if(generation!==workNumber||version!==lastSent||!renderer||renderer.disposed)return;
  if(running||publishing||lastSent!==acknowledged){
   sheetTimer=setTimeout(retire,500);
   return;
  }
  if(edge?.sheet)dropEdge(renderer.backend);
  if(flatEdge?.dense)flatEdge=null;
  postToHost({type:'retirePaper',version});
 };
 sheetTimer=setTimeout(retire,4000);
}
function dropEdge(b,keepReserve=false){
 if(!keepReserve&&b.rasterReserve)dropRasterReserve(b);
 if(flatEdge?.swatches)for(const image of flatEdge.swatches)b.release(image);
 inkEdge=inkCandidate=visibilityEdge=flatEdge=null;
 if(b.inkBack){b.release(b.inkBack);b.inkBack=null;}
 if(b.inkImages){
  for(const image of b.inkImages)if(image)b.release(image);
  b.inkImages=null;
 }
 if(!edge)return;
 // Only detached tiles belong to the cache. Attached ones are still
 // owned by the renderer, including the inactive ping-pong texture.
 for(const t of edge.parked.values())for(const image of t.layer)b.release(image);
 b.release(edge.before);
 if(edge.after)b.release(edge.after);
 edge=null;
}
function copyComposite(b,edge,atlas,restore){
 const g=b.gl,{x:ox=0,y:oy=0}=b.liveTarget;
 g.disable(g.SCISSOR_TEST);
 g.bindFramebuffer(g.READ_FRAMEBUFFER,restore?atlas.f:b.liveTarget.f);
 g.bindTexture(g.TEXTURE_2D,restore?b.liveTarget.t:atlas.t);
 if(edge.rect){
  const {w,h}=edge.rect,x=edge.rect.x-ox,y=edge.rect.y-oy;
  if(restore)g.copyTexSubImage2D(g.TEXTURE_2D,0,x,y,0,0,w,h);
  else g.copyTexSubImage2D(g.TEXTURE_2D,0,0,0,x,y,w,h);
  g.bindFramebuffer(g.FRAMEBUFFER,null);
  return;
 }
 let i=0;
 for(const key of edge.keys){
  const [tx,ty]=key.split(',').map(Number),x=tx*TILE,y=b.height-ty*TILE;
  const w=Math.min(TILE,b.width-x),h=Math.min(TILE,y),u=i%edge.cols*TILE,v=Math.floor(i/edge.cols)*TILE;
  if(restore)g.copyTexSubImage2D(g.TEXTURE_2D,0,x-ox,y-h-oy,u,v,w,h);
  else g.copyTexSubImage2D(g.TEXTURE_2D,0,u,v,x-ox,y-h-oy,w,h);
  i++;
 }
 g.bindFramebuffer(g.FRAMEBUFFER,null);
}
// Projection inventory is complete here: the caller has drained the
// renderer and excluded overlays. Empty/hidden layers above an edit have
// no dependency on it. Adjustment layers can contribute without a tile.
function unobscured(b,surface,keys){
 const order=b.surfaceStack;
 if(order.at(-1)===surface)return true;
 const index=order.indexOf(surface);
 if(index<0)return false;
 const above=new Set();
 for(let i=index+1;i<order.length;i++){
  const key=order[i],style=b.surfaceStyles.get(key);
  if(style?.visible===false||style?.opacity===0)continue;
  if(!style||style.white||style.blend||style.isolation?.length)return false;
  above.add(key);
 }
 if(above.size)for(const t of b.tiles.values()){
  if(above.has(t.surfaceKey)&&keys.has(t.key))return false;
 }
 return true;
}
function coherentForPatch(){
 return !renderer.strokeFrames.size&&!renderer.mailbox.value&&!renderer.backend.overlayHoldIds.size;
}
function residentEdge(b,patch){
 if(!edge||edge.sheet||edge.current!==patch.from||edge.surface!==patch.surfaceId||edge.styles!==b.surfaceStyles||
    edge.stack!==b.surfaceStack||edge.keys.size!==patch.tiles.length||
    !(edge.from===patch.to||edge.to===patch.to)||b.dirtyConfirmed.size||b.previews.size||
    renderer.previewStates.size||renderer.document.jobs.length||renderer.inflight||!coherentForPatch())return false;
 for(const tile of patch.tiles){
  if(!edge.keys.has(tile.key))return false;
  if(!tile.resident)continue;
  const id=patch.surfaceId+'\u0000'+tile.key,t=b.tiles.get(id);
  if(!edge.slots.has(id))return false;
  if(t?edge.slots.get(id)!==t||t.stroke||t.active!=null:!edge.parked.has(id))return false;
 }
 return true;
}
// These are replacement pixels in the layer stack, never input to readTiles,
// checkpoints or history. Both GPU backends sample the same straight RGBA.
function paintTiles(r,{surfaceId,tiles,above=false,clear=false}){
 const b=r.backend,live=b.paintTiles??=new Map(),g=b.gl;
 if(!live.size)dropEdge(b);
 if(clear){
  for(const t of live.values()){
   if(g)b.release(t.layer[0]);else t.layer[0].destroy();
   b.dirtyConfirmed.add(t.key);
  }
  live.clear();
 }
 for(const {key,pixels} of tiles){
  const id=surfaceId+'\0'+key;
  let t=live.get(id);
  const fresh=!t;
  if(fresh){
   // Live wet pixels are sampled only. Creating and checking a render
   // target per tile drains queued work, then clears the very pixels
   // that the full tile upload immediately replaces.
   const image=g?{t:g.createTexture()}:b.texture(TILE,TILE,'rgba8unorm');
   if(g&&!image.t)throw Error('Wet preview texture unavailable');
   t={key,surfaceKey:surfaceId,layer:[image],l:0,active:null,committedId:-1};
   live.set(id,t);
  }
  t.contentVersion={};t.above=above;
  if(g){
   g.bindTexture(g.TEXTURE_2D,t.layer[0].t);
   if(fresh){
    g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MIN_FILTER,g.NEAREST);
    g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MAG_FILTER,g.NEAREST);
    g.texImage2D(g.TEXTURE_2D,0,g.RGBA8,TILE,TILE,0,g.RGBA,g.UNSIGNED_BYTE,pixels);
   }else g.texSubImage2D(g.TEXTURE_2D,0,0,0,TILE,TILE,g.RGBA,g.UNSIGNED_BYTE,pixels);
  }else b.device.queue.writeTexture({texture:t.layer[0]},pixels,{bytesPerRow:TILE*4},[TILE,TILE]);
  b.dirtyConfirmed.add(key);
 }
 if(!b.presentationHeld){r.needsFrame=true;r.requestWork();}
}
function beginEdge(b,patch,keys){
 const g=b.gl;
 if(b.paintTiles?.size||!g||!patch.from||!patch.to||!keys.size||keys.size>128||b.dirtyConfirmed.size||
    b.previews.size||renderer.previewStates.size||renderer.document.jobs.length||renderer.inflight||!coherentForPatch()){
  dropEdge(b,!!patch.storage&&keys.size>128);return null;
 }
 const rect=denseTileRect(keys,b.width,b.height);
 const alloc=()=>b.surface(rect?.w??Math.min(8,keys.size)*TILE,rect?.h??Math.ceil(keys.size/8)*TILE,g.RGBA8,g.UNSIGNED_BYTE);
 if(edge&&edge.current===patch.from&&edge.surface===patch.surfaceId&&edge.styles===b.surfaceStyles&&
    edge.stack===b.surfaceStack&&edge.keys.size===keys.size&&[...keys].every(k=>edge.keys.has(k))&&
    (edge.from===patch.to||edge.to===patch.to)){
  if(!edge.after&&!edge.replay&&edge.current===edge.to){edge.after=alloc();copyComposite(b,edge,edge.after,false);}
  metrics.edgeHits++;edge.current=patch.to;
  return edge.from===patch.to?edge.before:edge.after;
 }
 dropEdge(b);
 metrics.edgeMisses++;edge={parked:new Map,slots:new Map,keys,rect,cols:Math.min(8,keys.size),from:patch.from,to:patch.to,current:patch.to,
  styles:b.surfaceStyles,stack:b.surfaceStack,surface:patch.surfaceId,before:alloc()};
 copyComposite(b,edge,edge.before,false);
 return null;
}
// An exact inverse has already proved the layer stack and stroke ids.
// For a small working window, keep both complete targets and swap their
// references. Larger works keep two 512px atlases instead. Never allocate
// another document-sized canvas for history. Limit extra storage to 4 MiB.
function inkComposite(b,prior,held){
 const g=b.gl,target=b.liveTarget;
 if(!g||!target||b.fence||b.lost)return;
 if(target.w*target.h<=1024*1024){
  // The previous target is the same bound window, including its origin.
  // A pan into a different working window or any intervening paint invalidates it.
  if(b.inkImages){
   for(const image of b.inkImages)if(image)b.release(image);
   b.inkImages=null;
  }
  held.front=target;
  if(prior.front===target&&prior.back&&prior.back===b.inkBack){
   return ()=>{
    b.liveTarget=held.front=b.inkBack;
    b.inkBack=held.back=target;
    b.presentationPyramid.invalidate(held.keys);
    for(const key of held.keys)pendingTiles.add(key);
    metrics.inkWindowSwaps=(metrics.inkWindowSwaps??0)+1;
   };
  }
  for(const key of held.keys){
   const [u,v]=key.split(',').map(Number);
   if(!workTileRect(b,{x:u*TILE,y:v*TILE}))return;
  }
  if(b.inkBack&&(target.w!==b.inkBack.w||target.h!==b.inkBack.h)){
   b.release(b.inkBack);b.inkBack=null;
  }
  const back=b.inkBack??=b.surface(target.w,target.h,g.RGBA8,g.UNSIGNED_BYTE);
  Object.assign(back,{x:target.x,y:target.y,crop:target.crop,exterior:target.exterior});
  g.disable(g.SCISSOR_TEST);
  g.bindFramebuffer(g.READ_FRAMEBUFFER,target.f);
  g.bindTexture(g.TEXTURE_2D,back.t);
  g.copyTexSubImage2D(g.TEXTURE_2D,0,0,0,0,0,target.w,target.h);
  g.bindFramebuffer(g.FRAMEBUFFER,null);
  held.back=back;
  return;
 }
 if(b.inkBack){b.release(b.inkBack);b.inkBack=null;}
 const cache=prior.composite??{rects:[],sides:[]};
 if(!cache.rects.length){
  for(const key of held.keys){
   const [u,v]=key.split(',').map(Number);
   const rect=workTileRect(b,{x:u*TILE,y:v*TILE});
   if(!rect)return;
   cache.rects.push(rect);
  }
  cache.target=target;
 }
 if(cache.target!==target)return;
 const source=Number(prior.undo),dest=1-source;
 const copy=(image,restore)=>{
  g.disable(g.SCISSOR_TEST);
  g.bindFramebuffer(g.READ_FRAMEBUFFER,restore?image.f:target.f);
  g.bindTexture(g.TEXTURE_2D,restore?target.t:image.t);
  let i=0;
  for(const {x,y,w,h} of cache.rects){
   const u=i%4*TILE,v=(i>>2)*TILE;
   if(restore)g.copyTexSubImage2D(g.TEXTURE_2D,0,x,y,u,v,w,h);
   else g.copyTexSubImage2D(g.TEXTURE_2D,0,u,v,x,y,w,h);
   i++;
  }
  g.bindFramebuffer(g.FRAMEBUFFER,null);
 };
 if(!cache.sides[source]){
  const images=b.inkImages??=[];
  const image=images[source]??=b.surface(4*TILE,4*TILE,g.RGBA8,g.UNSIGNED_BYTE);
  copy(image,false);
  cache.sides[source]=image;
 }
 held.composite=cache;
 if(!cache.sides[dest])return;
 return ()=>{
  copy(cache.sides[dest],true);
  g.flush();
  const error=g.getError();
  if(error!==g.NO_ERROR||b.lost||g.isContextLost())throw Error('History composite GL '+error);
  b.presentationPyramid.invalidate(held.keys);
  for(const key of held.keys)pendingTiles.add(key);
  metrics.inkCompositeHits=(metrics.inkCompositeHits??0)+1;
 };
}
function historyComposite(steps,keys){
 const r=renderer,b=r.backend,prior=inkEdge;
 inkEdge=inkCandidate=null;
 if(!unified||directGroups||!steps.length||steps.length>32||!keys.size||keys.size>16||
    b.dirtyConfirmed.size||pendingTiles.size||publishing||lastSent!==acknowledged||
    b.previewGpuPending||b.overlayDirty.size||stamp||b.paintTiles?.size||b.previews.size||
    r.previewStates.size||r.document.jobs.length||!coherentForPatch()||
    steps.some(s=>!Number.isSafeInteger(s.id)||s.direction!==steps[0].direction))return;
 const undo=steps[0].direction==='undo',ids=steps.map(s=>s.id);
 const token=(undo?ids.reverse():ids).join(','),epoch=visibilityEpoch;
 const held={keys,token,undo,stack:b.surfaceStack,styles:b.surfaceStyles};
 const inverse=prior&&prior.displaySequence===acknowledged&&prior.token===token&&prior.undo!==undo&&
  prior.stack===held.stack&&prior.styles===held.styles&&prior.keys.size===keys.size&&[...keys].every(k=>prior.keys.has(k));
 const submit=()=>{
  if(publishing||lastSent!==acknowledged||epoch!==visibilityEpoch||keys.size!==pendingTiles.size||
     ![...keys].every(k=>pendingTiles.has(k)))return;
  inkEdge=held;
  if(!inverse||formalGate||waiting.size||readyTickets.size||sink.layers.size||sink.retired.size||
     sink.changed.size||latestView?.[12]>.5||latestView?.[14]>.5){
   displayEdge=held;return;
  }
  // Exact tiles were already installed and acknowledged. Send only a
  // reversal, through the same sequence, epoch and retry protocol. A
  // rejected receipt requeues the keys for authoritative publication.
  pendingTiles.clear();displayEdge=null;
  const sequence=++serial;documentVersion=lastSent=sequence;viewRequested=true;
  sentPacket={tickets:[],keys:[...keys],retired:[],hold:held,epoch};
  receiptTimer=setTimeout(checkReceipt,2000);
  metrics.publications++;metrics.inkSwaps=(metrics.inkSwaps??0)+1;
  postToHost({type:'picture',directGroups:false,retain:true,sequence,epoch,
    pages:[{swap:true}],layers:[],retired:[],state:stats()});
 };
 if(inverse&&b.gl&&!formalGate&&!waiting.size&&!readyTickets.size&&
     !sink.layers.size&&!sink.retired.size&&!sink.changed.size&&!(latestView?.[12]>.5||latestView?.[14]>.5))
  submit.restore=inkComposite(b,prior,held);
 return submit;
}
// A previous restore proved both the exact revision transition and its
// GL / paper images. No edit, style change or delayed receipt may have
// taken ownership away. Reject before modifying either side on a miss.
async function restoreSheet({patch,geometry,entries,keepIndex,cache}){
 const r=renderer,b=r.backend,s=session,old=flatEdge;
 if(!keepIndex||entries.length||cache||s.active||s.records.length!==records.size||s.redoRecords.length||
    s.pendingInputs.size||r.guardPreparing||r.document.jobs.length||r.inflight||r.previewStates.size||
    !coherent()||!coherentForPatch()||!unified||directGroups||!b.tiledPresentation||
    b.pendingHistory?.length||b.previewGpuPending||b.paintTiles?.size||b.previews.size||
    b.dirtyConfirmed.size||b.imageHistory.gpuBytes||b.lost||b.error||b.fence||
    publishing||pendingTiles.size||lastSent!==acknowledged||patch.sequence!==acknowledged||
    !old?.dense||old.displaySequence!==acknowledged||old.displayEpoch!==visibilityEpoch||
    old.surface!==patch.surfaceId||old.to!==patch.from||old.from!==patch.to||
    !edge?.sheet||!edge.before||!edge.check)return {resend:true};
 r.assertDeviceReady();
 if(edge.check!==b.coverCheck){
  const error=b.gl.getError();if(error)throw Error('Sheet GL '+error);
  edge.check=b.coverCheck={};
 }
 if(!reverseDenseRaster(b,patch,edge))return {resend:true};
 s.hasRasterBase=!!geometry;
 flatEdge=displayEdge={...old,from:patch.from,to:patch.to};
 for(const key of old.keys)pendingTiles.add(key);
 metrics.residentSheets=(metrics.residentSheets??0)+1;
 publishRequested=true;
 await publish();
 await b.presentCurrent();r.proxy?.invalidate();requestPublish();
 return {resumed:true};
}
async function restore({entries,cache,geometry,patch,keepIndex=false,solidWhiteSurfaceKey=null,verifiedKey=null}){
 if(patch?.sequence)return restoreSheet({entries,cache,geometry,patch,keepIndex});
 // Resolve every borrowed command list before changing the projection.
 // A missing or moved slot asks the host to resend the full canonical list.
 if(patch&&!keepIndex)for(let i=0;i<entries.length;i++){
  const entry=entries[i];
  if(!entry.reuse)continue;
  const held=records.get(entry.token);
  if(!held||session.records[i]!==held)return {resend:true};
  entry.record=held;
 }
 const first=freshHost;
 freshHost=false;
 const started=performance.now();
 const stage=name=>{
  if(!diagnostics)return;
  if(solidWhiteSurfaceKey)postToHost({type:'white-seed-stage',stage:name,at:performance.now()});
  if(!patch&&verifiedKey)postToHost({type:'restore-stage',stage:name,elapsed:performance.now()-started,
    ...(name==='seeded'?{records:entries.length,cached:entries.filter(e=>e.cached).length,tiles:renderer.backend.tiles.size}:{})});
 };
 stage('start');
 if(solidWhiteSurfaceKey&&(typeof solidWhiteSurfaceKey!=='string'||!geometry||cache||entries.length))throw Error('Invalid fresh white seed');
 let resumed=false,cover,oldSwatches,upload,checked;
 const r=renderer,s=session,b=r.backend;r.proxy?.setEnabled(!geometry);b.setPresentationHeld(true);
 try{
  // Reset replaces a projection in the SAME display host. Clear every old
  // occupied region as well as seeding the new ones, including removed ink.
  if(!patch)for(const t of b.tiles.values())pendingTiles.add(t.key);for(const v of b.previews.values())for(const key of v.keys??[])pendingTiles.add(key);
  if(b.paintTiles?.size&&!patch?.keepLive)paintTiles(r,{tiles:[],clear:true});
  if(patch){
   // Keep the exact current projection outside changed blocks. Clear history
   // tokens before rebuilding the semantic stroke index for the target head.
   await r.drain(false);
   if(patch.resident){
    if(!residentEdge(b,patch))return {resend:true};
    metrics.residentTransfersSkipped=(metrics.residentTransfersSkipped??0)+patch.tiles.filter(t=>t.resident).length;
   }
   b.imageHistory?.clear();
   for(const id of [...b.historyPatches.keys()])b.historyRelease(id);
   const keys=new Set(patch.tiles.map(t=>t.key));
   const prior=edge,lastFlat=flatEdge;
   oldSwatches=lastFlat?.swatches;
   flatEdge=null;
   // Expand the window only as far as this history edge. The backing
   // store outside the window is still transparent or a proved swatch.
   if(keys.size<=128)b.ensureLiveTarget?.(keys.size?keys:undefined);
   const cached=beginEdge(b,patch,keys);
   const reverse=edge&&edge===prior;
   if(edge)edge.pixels=null;
   const reusable=new Set();
   const style=b.surfaceStyles?.get(patch.surfaceId);
   const canRetain=b.gl&&!b.paintTiles?.size&&coherentForPatch()&&!b.dirtyConfirmed.size&&!b.previews.size&&!r.previewStates.size&&
     style?.visible&&style.opacity===1&&
     !style.clipKey&&!style.mask&&!style.blend&&!b.hasIsolation&&
     !pendingTiles.size&&!publishing&&lastSent===acknowledged;
   const canStamp=canRetain&&unobscured(b,patch.surfaceId,keys);
   if(canStamp&&keys.size>128&&unified&&!directGroups&&!edge&&!patch.resident&&patch.from&&patch.to&&
      !cache&&!r.guardPreparing&&!r.document.jobs.length&&!r.inflight&&entries.every(e=>e.cached)){
    b.bulkTiles=true;
    const paired=lastFlat?.surface===patch.surfaceId?lastFlat:undefined;
    const confirmed=paired&&paired.to===patch.from&&paired.displaySequence===acknowledged&&
      paired.displayEpoch===visibilityEpoch&&paired.styles===b.surfaceStyles&&paired.stack===b.surfaceStack;
    cover=b.prepareSolidCover(patch,keys,paired,!!confirmed);
    // Only a strict reversal of the acknowledged, two-window pair.
    // Each side passed its own GL check before its handles were parked.
    if(cover?.resident&&confirmed&&paired.from===patch.to&&keepIndex&&!entries.length&&
       b.tiledPresentation&&!b.pendingHistory?.length&&!b.previewGpuPending)
     checked=paired.check;
   }
   if(!cover&&keys.size>128)b.ensureLiveTarget?.();
   const overlay=canStamp&&(cover?.overlay??patch.overlay??(!cached&&unified&&!directGroups&&!patch.resident&&patch.from&&patch.to
     ?opaquePatch(patch.tiles,b.width,b.height):null));
   displayEdge=null;
   const stableDisplay=!pendingTiles.size&&!publishing&&lastSent===acknowledged;
   stamp=null;
   // Reuse existing textures on writes. Fully erased tiles must disappear
   // from the inventory as well as the composite.
   const removed=cover?null:new Set(patch.tiles.filter(t=>!t.resident&&(t.solid===undefined?!occupiedTile(t.pixels):!t.solid)).map(t=>t.key));
   if(b.rasterReserve){
    if(!cover&&!overlay&&!cache&&entries.every(e=>e.cached)&&!edge&&canRetain&&unified&&!directGroups&&
       !r.guardPreparing&&!r.document.jobs.length&&!r.inflight)
     edge=retainDenseRaster(b,patch,keys,removed);
    if(edge?.sheet){
     // Mixed groups contain both raw tiles and actual GL composites.
     // Authorize the pair only after drain + exact-key checks below.
     flatEdge={dense:true,from:patch.from,to:patch.to,surface:patch.surfaceId,
       styles:b.surfaceStyles,stack:b.surfaceStack,keys};
     metrics.denseSources=(metrics.denseSources??0)+1;
    }
    dropRasterReserve(b);
   }
   // Only overwriting existing pixels requires a second texture.
   // Keep the previous image in its slot for an exact reverse edge.
   if(b.gl)b.bulkTiles=true;
   // Reversing this exact edge then requires no upload or allocation.
   if(edge&&!edge.sheet){
    const solidKeys=b.gl&&b.imageHistory&&!reverse?
     new Set(patch.tiles.filter(t=>t.solid!==undefined).map(t=>t.key)):null;
    for(const key of keys){
     const id=patch.surfaceId+'\u0000'+key;
     const t=b.tiles.get(id);
     if(!reverse){
      if(t&&!t.stroke&&t.active==null&&!removed.has(key)){
       // A full swatch replacement installs its own immutable handle.
       if(!solidKeys?.has(key))spareLayer(b,t);
       edge.slots.set(id,t);
       t.l=1-t.l;
      }else if(!t&&!removed.has(key))edge.slots.set(id,null);
     }else if(edge.slots.has(id)){
      const original=edge.slots.get(id);
      if(original&&t===original&&!removed.has(key)){
       t.l=1-t.l;t.contentVersion={};t.opaque=false;reusable.add(key);
      }else if(!original&&removed.has(key)&&t&&!t.stroke&&t.active==null){
       b.tiles.delete(id);edge.parked.set(id,t);
      }else if(!t&&edge.parked.has(id)&&!removed.has(key)){
       b.tiles.set(id,edge.parked.get(id));edge.parked.delete(id);reusable.add(key);
      }else edge.slots.delete(id);
     }
    }
   }
   if(removed?.size)b.invalidateTiles(removed,patch.surfaceId);
   if(!cover)for(const key of keys)pendingTiles.add(key);
   const mixed=[],g=b.gl;
   let color,rgba;
   if(!cover)for(const tile of patch.tiles){
    if(removed.has(tile.key)||reusable.has(tile.key))continue;
    if(tile.resident)throw Error('History slot changed during synchronous publication');
    if(tile.solid===undefined){mixed.push(tile);continue;}
    if(!g||tile.clipped&&!b.imageHistory){
     const words=new Uint32Array(TILE*TILE);
     if(tile.clipped){
      const [x,y]=tile.key.split(',').map(n=>Number(n)*TILE);
      const w=Math.min(TILE,b.width-x),h=Math.min(TILE,b.height-y);
      for(let j=0;j<h*TILE;j+=TILE)words.fill(tile.solid,j,j+w);
     }else words.fill(tile.solid);
     mixed.push({key:tile.key,pixels:new Uint8Array(words.buffer)});
     continue;
    }
    if(tile.solid!==color){color=tile.solid;rgba=new Uint8Array(Uint32Array.of(color).buffer);}
    const t=b.tile(tile.key,patch.surfaceId,rgba,tile.clipped);
    t.contentVersion={flatRGBA:tile.solid,clipped:tile.clipped};t.opaque=!tile.clipped&&rgba[3]===255;
    t.committedId=-1;b.dirtyConfirmed.add(tile.key);
    // No blend pass for a proved opaque, normal, topmost layer.
    const style=b.surfaceStyles?.get(patch.surfaceId);
    if(rgba[3]===255&&b.surfaceStack.at(-1)===patch.surfaceId&&style?.visible&&style.opacity===1&&
      !style.clipKey&&!style.mask&&!style.blend&&!b.hasIsolation&&!b.previews.size){
     (b.patchSolids??=new Map).set(tile.key,rgba);
    }
   }
   if(mixed.length)await seed({version:2,layers:[{surfaceId:patch.surfaceId,tiles:mixed}]},true);
   if(unified&&!directGroups&&patch.storage&&stableDisplay&&!cached&&!overlay&&(!edge||edge.sheet)&&
      !b.paintTiles?.size&&!b.previews.size&&!r.previewStates.size&&coherentForPatch()&&
      !r.guardPreparing&&!r.document.jobs.length&&!r.inflight&&entries.every(e=>e.cached)){
    upload=b.opaqueUploads(patch,mixed,removed);
    if(upload){
     upload.styles=b.surfaceStyles;upload.stack=b.surfaceStack;
    }
   }
   b.bulkTiles=null;
   for(const key of reusable)b.dirtyConfirmed.add(key);
   // Keep borrowed edge data even when a complex layer must be composed.
   // No extra copies. Bound retained storage, including array subviews.
   if(edge&&!edge.sheet){
    edge.pixels=new Map();
    let bytes=0;
    for(const t of patch.tiles){
     if(t.resident||removed.has(t.key))continue;
     if(t.solid!==undefined){
      const layer=b.tiles.get(patch.surfaceId+'\0'+t.key);
      if(layer&&reusable.has(t.key))layer.contentVersion={flatRGBA:t.solid,clipped:t.clipped};
     }else if((bytes+=t.pixels.buffer.byteLength)<=4*1024*1024){
      edge.pixels.set(t.key,t.pixels);
     }
    }
   }
   if(cached||overlay){
    if(stableDisplay)displayEdge=edge;
    // A broad uniform repaint can be stamped in either direction. Retain
    // its display edge without allocating two full-resolution GL atlases.
    // A changed head, stack, epoch, or intervening picture invalidates reuse.
    if(overlay&&stableDisplay&&!edge&&keys.size>128&&keys.size<=1024&&
       unified&&!directGroups&&patch.from&&patch.to&&patch.from!==patch.to){
     const inverse=lastFlat&&lastFlat.from===patch.to&&lastFlat.to===patch.from&&
      lastFlat.surface===patch.surfaceId&&lastFlat.styles===b.surfaceStyles&&lastFlat.stack===b.surfaceStack&&
      keys.size===lastFlat.keys.size&&[...keys].every(k=>lastFlat.keys.has(k));
     displayEdge=flatEdge={from:patch.from,to:patch.to,surface:patch.surfaceId,styles:b.surfaceStyles,
      stack:b.surfaceStack,keys,displaySequence:inverse?lastFlat.displaySequence:undefined,
      displayEpoch:inverse?lastFlat.displayEpoch:undefined};
    }
    if(overlay){
     if(edge&&!overlay.details)edge.replay=true;
     if(!cover)stampOpaque(b,overlay,keys,!patch.overlay&&!!overlay.details);
     // Opaque straight RGBA equals the composited result. GL layer rows
     // start at document top, while the composited target starts below.
     if(!cover)for(const t of overlay.details??[]){
      const source=b.tiles.get(patch.surfaceId+'\0'+t.key);
      g.bindFramebuffer(g.READ_FRAMEBUFFER,source.layer[source.l].f);
      g.bindFramebuffer(g.DRAW_FRAMEBUFFER,b.liveTarget.f);
      const x=t.x-(b.liveTarget.x??0),y=b.height-t.y-(b.liveTarget.y??0);
      g.blitFramebuffer(0,0,t.w,t.h,x,y,x+t.w,y-t.h,g.COLOR_BUFFER_BIT,g.NEAREST);
     }
     stamp={keys,overlay,stage:patch.stage};
     if(overlay.details)metrics.opaquePatches=(metrics.opaquePatches??0)+1;
    }else copyComposite(b,edge,cached,true);
    if(!cover)for(const key of keys)b.dirtyConfirmed.delete(key);
    if(!overlay)b.presentationPyramid.invalidate(keys);
   }
  }else{
   dropEdge(b);
   // init has already emptied the new document. A second reset submits
   // an empty, held frame and waits for it before even uploading tile 1.
   const fresh=first&&!s.id&&!s.records.length&&!s.active&&!s.pendingInputs.size&&
     !b.tiles.size&&!b.previews.size&&!b.historyPatches.size&&!b.pendingHistory?.length&&
     !r.guardPreparing&&!r.document.jobs.length&&!r.strokeFrames.size&&!r.previewStates.size&&
     !r.snapshot&&!r.mailbox.value&&!r.historyPreparing;
   if(fresh){
    await r.drain(false);stage('already-empty');
    resumed=resumeWork(b,verifiedKey);
    if(resumed)stage('resident');
   }
   else await r.reset();
  }
  stage('reset');
  if(!keepIndex){
   // Never recycle an input ID after Undo. The host and deferred visibility
   // messages can still refer to the previous journal, including its copies.
   r.retireProjection(s.id);
   records.clear();s.records=[];s.redoRecords=[];s.readReplay=null;
   s.recordSurfaces=new WeakMap;s.recordTiles=new WeakMap;s.recordIds=new WeakMap;
   s.recordOrder=new WeakMap;s.tileRecords=new Map;s.nextRecordOrder=0;
  }
  s.hasRasterBase=!!geometry;
  if(solidWhiteSurfaceKey)seedFreshWhite(solidWhiteSurfaceKey);
  else if(cache&&!resumed)await seed(cache);
  stage('seeded');
  for(const e of entries){const value=remember(e.token,e.record),id=++s.id;s.seedSequence=Math.max(s.seedSequence,value.seed?.[1]??0);s.records.push(value);s.recordIds.set(value,id);s.recordSurfaces.set(value,e.surfaceKey);s.indexRecord(value,e.keys,e.surfaceKey);
  if(value.deferred){
    if(!e.cached||!verifiedKey||cache?.version!==2||cache.verifiedTiles!==true||patch)throw Error('Missing verified stroke checkpoint');
   s.readReplay=readReplay;
    continue;
   }
   compactWorkerReplay(value);
   if(!resumed&&!e.cached){
    const preset=s.presetForRecord(value);
    r.document.append(id,preset,value.commands,new Set(e.keys),e.surfaceKey);r.document.end(id,preset,e.surfaceKey);
    // After unpacking, only keep one batch of jobs, finishing whole strokes
    // in order. Presentation stays held until every batch is complete.
    if(r.document.count>=32768||r.document.jobs?.length>=4096)await r.drain(false);
   }
  }
  stage('indexed');
  // The new cover has already taken ownership of every reusable handle.
  // Retire only the detached, unused side of the old pair now, so these
  // deletes share the same GL validation as the upload. The visible side
  // remains untouched until commit, even if the upload fails.
  if(cover&&oldSwatches?.size)for(const image of oldSwatches){
   oldSwatches.delete(image);b.release(image);
  }
  // A resolved revision already has both its source and liveTarget.
  // Keep WebGL ordering without submitting an empty renderer frame and
  // waiting for its fence. Pixel reads and bitmap capture remain ordered.
  if(upload&&b.dirtyConfirmed.size&&b.gl&&edge?.sheet&&edge.active===b.liveTarget&&
     edge.styles===b.surfaceStyles&&edge.stack===b.surfaceStack&&
     !r.document.jobs.length&&!r.inflight&&!r.guardPreparing&&!r.previewStates.size&&
     coherentForPatch()&&b.composeRasterRemainder(edge.keys))
   metrics.directCompositions=(metrics.directCompositions??0)+1;
  if((resumed||patch)&&b.gl&&!b.dirtyConfirmed.size&&!r.document.jobs.length&&!r.inflight&&
     !r.guardPreparing&&!r.previewStates.size&&!b.previews.size&&coherentForPatch()){
   if(resumed)r.needsFrame=false;
   if(!cover?.resident)b.gl.flush();
   // With no intervening GL commands, exchanging already validated
   // handles is a CPU operation. getError would fence unrelated browser
   // compositing. A real upload, resource retirement or device change
   // cannot reuse the check. Always check for context loss below.
   if(!checked||checked!==b.coverCheck){
    const error=b.gl.getError();if(error)throw Error('Patch GL '+error);
   }else metrics.checkedCoverSwaps=(metrics.checkedCoverSwaps??0)+1;
   if(cover&&flatEdge&&b.tiledPresentation)flatEdge.check=b.coverCheck={};
  }else{r.needsFrame=true;await r.drain();}
  r.assertDeviceReady();
  if(cover){
   const previous=cover.commit(!!flatEdge);
   if(cover.resident)metrics.coverSwaps=(metrics.coverSwaps??0)+1;
   cover=undefined;
   metrics.solidCovers=(metrics.solidCovers??0)+1;
   for(const tile of patch.tiles)pendingTiles.add(tile.key);
   if(flatEdge)Object.assign(flatEdge,previous);
  }
  // Hardware GL may still have to premultiply translucent cells in
  // drain(). Its render clears the display candidate. Only authorize
  // the complete, validated result with precisely the original keys.
  if(edge?.sheet){
   if(flatEdge?.dense&&edge.active===b.liveTarget&&edge.styles===b.surfaceStyles&&edge.stack===b.surfaceStack&&
      !b.dirtyConfirmed.size&&!b.previews.size&&!r.previewStates.size&&coherentForPatch()&&
      !publishing&&lastSent===acknowledged&&pendingTiles.size===edge.keys.size&&
      [...pendingTiles].every(k=>edge.keys.has(k))){
    edge.check=b.coverCheck={};
    displayEdge=flatEdge;
   }else dropEdge(b);
  }
  stage('drained');
 }catch(error){
  if(upload)for(const key of upload.offsets.keys())b.dirtyConfirmed.add(key);
  cover?.cancel();stamp=null;dropEdge(b);throw error;
 }
 finally{
  if(oldSwatches)for(const image of oldSwatches)b.release(image);
  b.clearedRasterTarget=null;b.bulkTiles=null;b.patchSolids=null;b.setPresentationHeld(false);
 }
 // An upload can only serve this publication. A later retry always uses
 // the authoritative GPU composite, including any intervening changes.
 if(upload&&!switching&&coherent()&&coherentForPatch()&&upload.styles===b.surfaceStyles&&
    upload.stack===b.surfaceStack&&!b.dirtyConfirmed.size&&!b.previews.size&&!r.previewStates.size){
  publishRequested=true;
  await publish(upload);
 }
 await b.presentCurrent();r.proxy?.invalidate();requestPublish();stage('publish-requested');return {resumed};
}
async function pixel({x,y,surfaceKey}){const b=renderer.backend,layer=surfaceKey!==null,t=layer?b.tiles.get(surfaceKey+'\u0000'+Math.floor(x/TILE)+','+Math.floor(y/TILE)):null;if(layer&&!t)return [0,0,0,0];
 const sx=layer?x%TILE:x,sy=layer?y%TILE:y;
 if(b.gl){
  const g=b.gl,a=new Uint8Array(4),src=layer?t.layer[t.l]:b.liveTarget;
  if(src){
   const ox=sx-(src.x??0),oy=layer?sy:b.height-1-sy-(src.y??0);
   if(!layer&&src.exterior&&(ox<0||oy<0||ox>=src.w||oy>=src.h))return [...src.exterior];
   g.bindFramebuffer(g.FRAMEBUFFER,src.f);
   g.readPixels(ox,oy,1,1,g.RGBA,g.UNSIGNED_BYTE,a);
  }
  return [...a];
 }
 const d=b.device,buffer=d.createBuffer({size:256,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});try{const e=d.createCommandEncoder();e.copyTextureToBuffer({texture:layer?t.layer[t.l]:b.liveTarget,origin:{x:sx,y:sy}},{buffer,bytesPerRow:256},[1,1]);d.queue.submit([e.finish()]);await buffer.mapAsync(GPUMapMode.READ);const a=new Uint8Array(buffer.getMappedRange()),bgra=!layer&&b.format.startsWith('bgra');return [a[bgra?2:0],a[1],a[bgra?0:2],a[3]];}finally{buffer.destroy();}
}
/** Read a 1/3/5 px sample area in one worker request and at most 4 GPU
 * rectangles, even when the area straddles a 128px layer tile boundary. */
async function pixelArea({x,y,width,height,surfaceKey}){
 const b=renderer.backend,layer=surfaceKey!==null;
 if(![x,y,width,height].every(Number.isSafeInteger)||width<1||height<1||
   width>5||height>5||x<0||y<0||x+width>b.width||y+height>b.height)
  throw Error('invalid eyedropper sample area');
 const output=new Uint8Array(width*height*4);
 if(!layer&&!b.liveTarget)return output;
 for(let row=0;row<height;){
  const sampleY=y+row,blockHeight=layer?Math.min(height-row,TILE-sampleY%TILE):height-row;
  for(let col=0;col<width;){
   const sampleX=x+col,blockWidth=layer?Math.min(width-col,TILE-sampleX%TILE):width-col;
   const tile=layer?b.tiles.get(surfaceKey+'\u0000'+Math.floor(sampleX/TILE)+','+Math.floor(sampleY/TILE)):null;
   if(!layer||tile){
    const originX=layer?sampleX%TILE:sampleX,originY=layer?sampleY%TILE:sampleY;
    let values,stride,flipped=false,bgra=false;
    if(b.gl){
     const g=b.gl,src=new Uint8Array(blockWidth*blockHeight*4);
     g.bindFramebuffer(g.FRAMEBUFFER,layer?tile.layer[tile.l].f:b.liveTarget.f);
     // Restore the exterior explicitly for samples straddling the edge.
     g.readPixels(layer?originX:originX-(b.liveTarget.x??0),
       layer?originY:b.height-originY-blockHeight-(b.liveTarget.y??0),
       blockWidth,blockHeight,g.RGBA,g.UNSIGNED_BYTE,src);
     if(g.getError()!==g.NO_ERROR)throw Error('Eyedropper GPU read failed');
     if(!layer&&b.liveTarget.exterior){
      const target=b.liveTarget,left=originX-target.x,bottom=b.height-originY-blockHeight-target.y;
      for(let j=0;j<blockHeight;j++)for(let i=0;i<blockWidth;i++){
       if(left+i<0||bottom+j<0||left+i>=target.w||bottom+j>=target.h)
        src.set(target.exterior,(j*blockWidth+i)*4);
      }
     }
     values=src;stride=blockWidth*4;flipped=!layer;
    }else{
     const device=b.device,buffer=device.createBuffer({
       size:Math.ceil(blockWidth*4/256)*256*blockHeight,
       usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ
     });
     try{
      stride=Math.ceil(blockWidth*4/256)*256;
      const encoder=device.createCommandEncoder();
      encoder.copyTextureToBuffer({
        texture:layer?tile.layer[tile.l]:b.liveTarget,
        origin:{x:originX,y:originY}
      },{buffer,bytesPerRow:stride},[blockWidth,blockHeight]);
      device.queue.submit([encoder.finish()]);
      await buffer.mapAsync(GPUMapMode.READ);
      values=new Uint8Array(buffer.getMappedRange().slice(0));
      buffer.unmap();
      bgra=!layer&&b.format.startsWith('bgra');
     }finally{buffer.destroy();}
    }
    for(let dy=0;dy<blockHeight;dy++)for(let dx=0;dx<blockWidth;dx++){
      const p=(flipped?blockHeight-1-dy:dy)*stride+dx*4;
      const q=((row+dy)*width+col+dx)*4;
      output[q]=values[p+(bgra?2:0)];
      output[q+1]=values[p+1];
      output[q+2]=values[p+(bgra?0:2)];
      output[q+3]=values[p+3];
    }
   }
   col+=blockWidth;
  }
  row+=blockHeight;
 }
 return output;
}
// Acknowledgements are already ordered on the worker's message port. Let
// the final receipt wake the projection immediately, including concurrent
// drains. A rejected frame is requeued before this check. Never resolve a
// drain while a replacement or an ink packet is still being prepared.
const settlements=new Set;
function notifySettled(){
 if(!settlements.size)return;
 try{renderer.assertDeviceReady();}
 catch(error){
  for(const waiter of settlements)waiter.reject(error);
  settlements.clear();return;
 }
 if(inkInFlight||inkQueued||publishing||publishRequested||pendingTiles.size||
    sink.changed.size||sink.retired.size||lastSent>acknowledged)return;
 for(const waiter of settlements)waiter.resolve();
 settlements.clear();
}
async function settlePictures(){
 renderer.assertDeviceReady();
 if(switching)throw Error('Document is switching');
 requestPublish();
 await new Promise((resolve,reject)=>settlements.add({resolve,reject}));
}
const visibilityReads=new Set(['progress','view','styles','stack','pictureAck','drain','read','readTiles','captureStack','readViewport',
 'pixel','pixelArea','layerThumbnail','layerOutline','layerHits','discardRedo','stats']);
async function command(method,a,request){const r=renderer,s=session;
 // Idle history preparation suspends only the stroke overlay. An empty
 // drain(false) likewise issues no GL commands. render(), surface() and
 // release() invalidate the check independently of this command filter.
 const quiet=(method==='prepareHistory'||method==='drain'&&a===false)&&
  !r.inflight&&!r.guardPreparing&&!r.document.jobs.length&&!r.backend.dirtyConfirmed.size;
 if(r.backend.coverCheck&&!quiet&&method!=='pictureAck'&&method!=='resumeHistory'&&method!=='overlayEnabled'&&
    !(method==='restore'&&a?.keepIndex&&a.patch&&!a.cache))r.backend.coverCheck=null;
 // Replays may touch the whole page. Patches and wet replacement tiles
 // resolve their own bounds. readViewport reconstructs the exterior on
 // the CPU without resizing or disturbing the live GL window.
 if(method==='restore'){
  r.assertDeviceReady();
  // A fresh sparse GL projection can size its first composite from the
  // occupied tiles in fitComposite. A parked work needs its original target.
  const sparse=freshHost&&unified&&r.backend.windowedComposite&&a?.verifiedKey&&
   !recentWorks.has(a.verifiedKey)&&a.cache?.verifiedTiles&&a.cache.version===2&&
   a.entries.every(e=>e.cached)&&!r.backend.liveTarget;
  if(!a?.patch&&!sparse)r.backend.ensureLiveTarget?.();
 }
 if(visibilityEdge&&!visibilityReads.has(method))visibilityEdge=null;
 switch(method){
 case 'readyForInk':{
  r.assertDeviceReady();
  if(s.errors.length)throw Error('Stroke worker failed');
  const b=r.backend;
  if(a?.blank)reserveComposite(b);
  // Unified GL displays blank paper independently. A restored work already
  // drained the raster queue and waited for its display receipt in restore().
  // GL orders later strokes after setup. Do not fence unrelated GPU work a
  // second time. Keep the full barrier for unfinished or split rendering.
  const ordered=unified&&b.gl&&!r.inflight&&!r.guardPreparing&&!r.document.jobs.length&&
    !b.pending&&!b.presentationHeld&&!b.dirtyConfirmed.size&&!s.active&&!s.pendingInputs.size&&
    !pendingTiles.size&&!publishing&&lastSent===acknowledged&&
    (a?.blank?!b.tiles.size&&!documentVersion:!freshHost);
  if(ordered)b.gl.flush();
  await Promise.all([canonicalReady(s.worker),ordered?undefined:readyForInk(b)]);
  r.assertDeviceReady();
  if(s!==session||s.errors.length||switching)throw Error('Stroke worker unavailable');
  return true;
 }
 case 'begin':{
  dropEdge(r.backend);
  let mask=null;
  if(a.selection){
   const {id,width,height,alpha}=a.selection;
   if(!Number.isSafeInteger(id)||width!==r.document.width||height!==r.document.height)
    throw Error('Selection preview dimensions do not match document');
   if(alpha!==undefined){
    if(!(alpha instanceof Uint8Array)||alpha.length!==width*height)
      throw Error('Invalid selection preview payload');
    previewMaskId=id;previewMask={width,height,alpha};
   }else if(previewMaskId!==id||!previewMask||
      previewMask.width!==width||previewMask.height!==height)
    throw Error('Selection preview cache is no longer valid');
   mask=previewMask;
  }
  if(mask&&r.proxy?.enabled===false)r.proxy.setEnabled(true);
  const id=s.begin(a.preset,a.fast,a.context,a.surfaceKey,a.showPreview!==false,mask);
  if(id!==a.id)throw Error('Drawing worker stroke sequence mismatch');
  if(unified&&!directGroups&&!mask&&!r.backend.paintTiles?.size&&coherent()&&coherentForPatch()&&
     !r.document.jobs.length&&!r.backend.dirtyConfirmed.size&&!r.previewStates.size&&!r.backend.previews.size&&
     !waiting.size&&!readyTickets.size&&!pendingTiles.size&&!publishing&&lastSent===acknowledged)
   inkCandidate={id,stack:r.backend.surfaceStack,styles:r.backend.surfaceStyles,epoch:visibilityEpoch};
  return id;
 }
 case 'samples':{const first=s.active?.raw.length===0;s.prediction=a.prediction!==false;for(const sample of a.samples)s.accept(sample,false);s.predictions(a.predictions??[],false);s.flush();s.updateLive(performance.now());
  // Give the first contact one bounded slice in this input task.
  if(first&&r.proxy?.pending.has(s.active?.id))r.proxy.safeFlush();
  return;
 }
 case 'end':{r.releaseInteractiveUntil=performance.now()+280;const value=await s.end(a.release);if(value)remember(a.token,value);return value;}
 case 'commit':{
  a.additional.forEach((value,i)=>remember(a.token+':copy:'+i,value));
  const primary=record(a.token),ids=s.commitRecord(primary,a.additional,a.surfaceKey);
  // Only compact our private copy after the journal has acknowledged receipt.
  if(!a.additional.length)groupCommit(request,primary,ids,a.surfaceKey);
  else tailGroup=null;
  compactWorkerReplay(primary);
  for(const copy of a.additional)compactWorkerReplay(copy);
  // Off-canvas copies enqueue no jobs. Only await IDs actually submitted.
  return a.wait?waitForPresentation(ids,request):ids;
 }
 case 'commitUndone':{
  a.additional.forEach((value,i)=>remember(a.token+':copy:'+i,value));
  const primary=record(a.token);
  s.commitUndoneRecord(primary,a.additional,a.surfaceKey);
  compactWorkerReplay(primary);
  for(const copy of a.additional)compactWorkerReplay(copy);
  return;
 }
 case 'forget':s.forgetStaged(record(a.token));records.delete(a.token);return;
 case 'discardUncommitted':await s.discardUncommitted(record(a.token));records.delete(a.token);return;
 case 'cancel':return s.cancel();
 case 'discardRedo':{
  if(!s.redoRecords.length)return;
  const tokens=s.redoRecords.map(tokenFor).filter(Boolean);
  s.discardRedo();
  for(const token of tokens)records.delete(token);
  if(tokens.length)postToHost({type:'forgetTokens',tokens});
  return;
 }
 case 'navigate':{
  inkCandidate=null;if(edge)dropEdge(r.backend);
  try{
   if(a.length&&!r.historyPreparing)await r.prepareHistory();
   return await s.navigateDerived(a.map(({suffix,token,...step})=>{
    if(!suffix)return {...step,record:record(token)};
    if(records.has(token)||step.direction!=='redo')throw Error('Invalid redo record');
    compactWorkerReplay(suffix);
    return {...step,record:remember(token,suffix),suffix:true};
   }));}
  catch(error){dropEdge(r.backend);throw error;}
 }
 case 'restore':{const result=await restore(a);if(result?.resend)return {resend:true};if(a.solidWhiteSurfaceKey&&diagnostics)postToHost({type:'white-seed-stage',stage:'settling'});await settlePictures();if(a.solidWhiteSurfaceKey&&diagnostics)postToHost({type:'white-seed-stage',stage:'settled'});// Large packed Core transfers are used only for immediate GL uploads.
  // A display stamp or reversible detail always owns a separate buffer.
  const storage=a.patch?.storage;
  const residentSheet=edge?.sheet&&flatEdge?.dense&&flatEdge.displaySequence===acknowledged?acknowledged:undefined;
  return {...stats(true),resumed:!!result?.resumed,residentSheet,...(storage?.byteLength?{storage}:{})};
 }
 case 'pictureAck':
  if(a.sequence!==lastSent||!sentPacket)return;
  clearTimeout(receiptTimer);
  for(const t of sentPacket.tickets){
   if(a.accepted)t.resolve();
   else readyTickets.add(t);
  }
  if(edge?.sheet){
   if(a.accepted&&a.retained&&sentPacket.hold===flatEdge&&flatEdge?.dense)retireSheetLater(a.sequence);
   else dropEdge(r.backend);
  }
  if(a.accepted&&a.retained&&sentPacket?.hold&&a.sequence===lastSent){
   sentPacket.hold.displaySequence=a.sequence;sentPacket.hold.displayEpoch=sentPacket.epoch;
  }
  acknowledged=Math.max(acknowledged,a.sequence);if(!a.accepted&&sentPacket){for(const key of sentPacket.keys)pendingTiles.add(key);sink.resend();requestInk();for(const id of sentPacket.retired)sink.retired.add(id);}sentPacket=null;if(readyTickets.size||publishRequested||pendingTiles.size||sink.changed.size||sink.retired.size)requestPublish();notifySettled();return;
 case 'waitStroke':return waitForPresentation(a);
 case 'progress':collectFinished();requestPublish();r.requestWork();return;
 case 'drain':await r.drain(a);await settlePictures();return stats(true);
 case 'read':
  if(!r.backend.dirtyConfirmed.size&&!r.backend.previews.size&&!r.previewStates.size&&coherentForPatch()&&
     !r.inflight&&!r.document.jobs.length&&!r.guardPreparing&&!r.historyPreparing&&!r.backend.presentationHeld&&!r.errors.length)
    return r.backend.read(a);
  return r.read(a);
 case 'captureStack':
  // Capture inventory and pixels together. A superseding input or projection
  // must never enter the isolated drawing that is returned to the host.
  if(!unified||switching||s.active||r.inflight||r.document.jobs.length||r.guardPreparing||r.backend.pendingHistory?.length||
     r.historyPreparing||r.previewStates.size||!coherent()||!coherentForPatch()||r.errors.length)return;
  return r.backend.captureStack?.(a);
 case 'readViewport':await r.drain();return r.backend.readViewport();
 case 'paintTiles':return paintTiles(r,a);
 case 'readTiles':return a.optional?readTiles(a.requests,true):readTiles(a);
 case 'pixel':return pixel(a);
 case 'pixelArea':return pixelArea(a);
 case 'layerThumbnail':return layerThumbnail(a.surfaceKey,a.white);
 case 'layerOutline':{
  const {surfaceKey}=a,b=r.backend,style=b.surfaceStyles?.get(surfaceKey);
  if(!style?.visible||!style.opacity)return null;
  const width=b.width,height=b.height,scale=Math.min(1,512/Math.max(width,height));
  const w=Math.max(1,Math.round(width*scale)),h=Math.max(1,Math.round(height*scale));
  const pixels=style.white?null:await r.read(surfaceKey);
  const source=style.clipKey&&b.surfaceStyles.get(style.clipKey);
  const clipped=source&&b.surfaceStack.includes(style.clipKey)?await r.read(style.clipKey):null;
  const alpha=new Uint8Array((w+2)*(h+2)),stride=w+2;
  const visible=(x,y)=>{
   if(pixels&&!pixels[(y*width+x)*4+3])return false;
   if(!layerMaskCoverage(style.mask,x,y))return false;
   return !source||(source.visible&&source.opacity&&(!clipped||clipped[(y*width+x)*4+3])&&layerMaskCoverage(source.mask,x,y));
  };
  const dx=width/w,dy=height/h;
  for(let y=0;y<h;y++){
   const y0=Math.floor((y+.25)*dy),y1=Math.floor((y+.75)*dy);
   for(let x=0;x<w;x++){
    const x0=Math.floor((x+.25)*dx),x1=Math.floor((x+.75)*dx);
    if(visible(x0,y0)||visible(x1,y0)||visible(x0,y1)||visible(x1,y1))alpha[(y+1)*stride+x+1]=1;
   }
  }
  const data=new Uint8ClampedArray(w*h*4);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
   const slot=(y+1)*stride+x+1;
   const edge=alpha[slot]
    ?!(alpha[slot-1]&&alpha[slot+1]&&alpha[slot-stride]&&alpha[slot+stride])
    :alpha[slot-1]||alpha[slot+1]||alpha[slot-stride]||alpha[slot+stride];
   if(edge)data.set([58,209,255,255],(y*w+x)*4);
  }
  return {data,width:w,height:h};
 }
 case 'layerHits':{
  if(!Array.isArray(a.layers))throw Error('Invalid layer hit request');
  const ids=[];
  for(const layer of a.layers){
   const {x,y}=a,style=r.backend.surfaceStyles?.get(layer.key);
   if(!layerMaskCoverage(style?.mask,x,y))continue;
   if(style?.clipKey){
    const source=r.backend.surfaceStyles.get(style.clipKey);
    if(!source?.visible||!source.opacity||!layerMaskCoverage(source.mask,x,y))continue;
    if(r.backend.surfaceStack.includes(style.clipKey)&&!(await pixel({x,y,surfaceKey:style.clipKey}))[3])continue;
   }
   if(layer.white||(await pixel({x,y,surfaceKey:layer.key}))[3]>0)ids.push(layer.id);
  }
  return ids;
 }
 case 'view':{
  latestView=a;viewRequested=true;
  // A blank unified viewport writes backend.viewTransform. Initialize the
  // preview first, otherwise the transform equality check can skip it until
  // a second resize and every pen sample takes the formal GPU path.
  if(!initialView){
   initialView=true;
   r.setViewTransform(a);r.syncOverlayView();
   if(!r.proxy?.view)r.proxy?.setView(a);
  }else r.proxy?.setView(a);
  presentView();return;
 }
 case 'stack':r.setSurfaceStack(a);if(edge&&edge.stack!==r.backend.surfaceStack||visibilityEdge&&visibilityEdge.stack!==r.backend.surfaceStack)dropEdge(r.backend);return;
 case 'styles':applyStyles(r,a);return;
 case 'seamless':r.setSeamlessPreview(a);return;
 case 'clearSeamless':r.clearSeamlessPreviews(a);return;
 case 'hide':visibilityEpoch=a.epoch;r.hideStrokePreview(a.id);sink.resend();requestInk();requestPublish();return;
 case 'show':visibilityEpoch=a.epoch;r.restoreStrokePreview(a.id);sink.resend();requestInk();requestPublish();return;
 case 'prepareRaster':{
  // A second released pose can arrive before the idle timer. Reclaim
  // only a fully acknowledged inverse, never the current document.
  if(edge?.sheet&&flatEdge?.dense&&flatEdge.displaySequence===acknowledged&&
     lastSent===acknowledged&&!publishing&&!pendingTiles.size&&!s.active&&coherent()&&coherentForPatch()){
   clearTimeout(sheetTimer);
   dropEdge(r.backend);
   postToHost({type:'retirePaper',version:lastSent});
  }
  if(unified&&!directGroups&&!edge&&!flatEdge&&!s.active&&!s.pendingInputs.size&&
     !r.guardPreparing&&!r.document.jobs.length&&!r.previewStates.size&&coherent()&&coherentForPatch()&&
     !publishing&&!pendingTiles.size&&acknowledged===lastSent&&reserveRaster(r.backend,a))
   metrics.sheetReserves=(metrics.sheetReserves??0)+1;
  return;
 }
 case 'prepareHistory':return r.prepareHistory();
 case 'resumeHistory':return r.resumeHistory();
 case 'prepare':r.proxy?.prepare(a);return;
 case 'overlayEnabled':r.proxy?.setEnabled(a);return;
 case 'overlayInvalidate':r.proxy?.invalidate();return;
 case 'measure':r.setPerformanceEnabled(a);return;
 case 'recordGate':if(!diagnostics)throw Error('Diagnostics are disabled');recordGate=!!a;if(!a){const receive=session.worker.onmessage;for(const event of heldRecords.splice(0))receive(event);}return;
 case 'gate':if(!diagnostics)throw Error('Diagnostics are disabled');if(a){if(!formalGate){let release;const promise=new Promise(ok=>release=ok);formalGate={promise,release,stage:a==='picture'?'picture':'formal',held:null};}}else{formalGate?.release();formalGate=null;}return;
 case 'inspect':return stats(true);
 case 'destroy':clearTimeout(sheetTimer);clearTimeout(receiptTimer);dropEdge(r.backend);s.destroy();close();return;
 default:throw Error('Unknown drawing worker command: '+method);
 }
}
self.onmessage=({data:m})=>{
 if(m.method==='mirrorAck'){
  if(m.args===mirrorFlight)mirrorFlight=0;
  return;
 }
 if(m.method==='inkAck'){
  if(m.args===inkInFlight){inkInFlight=0;requestInk();notifySettled();}
  return;
 }
 if(m.method==='prime'&&!workNumber){primeStroke(m.canonicalUrl);prime??=primeDevice(m.backend).catch(()=>null);return;}
 if(m.method==='primeBlank'){
  const {width,height}=m;
  if(!workNumber&&prime&&[width,height].every(v=>Number.isSafeInteger(v)&&v>0&&v<=8192)){
   // Make the reservation before the editor's first frame can queue
   // additional GPU work. Ignore raced hints after a host takes ownership.
   const hint=++blankHint;
   void prime.then(b=>{
    if(hint!==blankHint||workNumber||!b?.gl||b.lost||b.error||b.gl.isContextLost())return;
    if(width===b.width&&height===b.height)return;
    reserveBlankWindow(b,width,height);
    b.gl.flush();
   }).catch(()=>{}); // Opportunistic only. readyForInk still checks the device.
  }
  return;
 }
 if(invalidatesThumbnail.has(m.method))thumbnailGeneration++;
 const generation=m.method==='init'?m.args.workNumber:workNumber;running++;if(m.method!=='init')scheduleFrame();Promise.resolve().then(()=>m.method==='init'?init(m.args):command(m.method,m.args,m.request)).then(result=>{scheduleFrame();if(m.request&&m.method==='commit'&&m.args.wait)return commitReply(m.request,result,generation);if(m.request){const transfer=m.method==='captureStack'&&result?[result.bitmap]:result instanceof Uint8Array||result instanceof Uint8ClampedArray?[result.buffer]:m.method==='readTiles'?result.map(t=>t.pixels.buffer):m.method==='restore'&&result?.storage?[result.storage]:[];postToHost({type:'reply',request:m.request,result,state:m.method==='restore'&&!result?.resend?undefined:stats(m.method==='drain',m.method==='navigate'?m.args:null)},transfer,generation);}}).catch(error=>m.request?postToHost({type:'reply',request:m.request,error:String(error),state:stats()},[],generation):fail(error)).finally(()=>{running--;});};
