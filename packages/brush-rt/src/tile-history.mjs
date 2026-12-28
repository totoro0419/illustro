import {TILE} from '@rt/model';
import {forgetReadbacks,HistoryArchive,HISTORY_BYTES,historyYield,newHistoryImage,copyHistoryImage,releaseHistoryImage,readHistoryImages,uploadHistoryImage} from '@rt/history-io';

const qualified=(surface,key)=>surface+'\u0000'+key;
// The current slot is always materialized. The alternate only needs
// storage when a previous image must remain readable during a new write.
// Never store the shared transparent texture as a writable slot.
export function spareLayer(b,t){
 // The next render target may still belong to an older immutable version.
 const next=1-t.l;
 b.imageHistory?.detachSlot?.(t,next);
 // A writable render target must never point at a shared colour. An
 // attached history version above kept its own handle when detached.
 if(t.layer[next]?.swatch){
  b.release(t.layer[next]);
  t.layer[next]=null;
 }
 return t.layer[next]??=newHistoryImage(b);
}
export function strokeLayers(b,t,id){
 const current=t.layer[t.l];
 if(t.uncommittedOwner===id&&!t.layer[1-t.l]&&!current.swatch){
  return {source:b.zeroLayer,target:current,next:t.l};
 }
 return {source:current,target:spareLayer(b,t),next:1-t.l};
}
export function publicationLayer(b,t){
 if(!t)return b.zeroLayer;
 return b.overlayHoldIds?.has(t.committedId)?t.layer[1-t.l]??b.zeroLayer:t.layer[t.l];
}
/** Immutable, shared tile versions. A patch owns only changed tiles; its before
 * version is the previous patch's after version. GPU eviction never deletes a
 * patch. Only an explicit archive failure may use the canonical recovery path. */
export class TileHistory {
 constructor(backend,options={}){
  this.backend=backend;this.archive=options.archive??new HistoryArchive(options);this.patches=new Map;this.current=new Map;this.versions=new Map;this.resident=new Set;this.nextId=0;this.gpuBytes=0;this.peakGpuBytes=0;this.gpuBudget=options.gpuBudget??16*1024*1024;this.busy=false;this.closed=false;this.epoch=0;this.readbackBytes=0;
  this.slots=new WeakMap;
  // The GL backend can install a resident image directly. One texture can
  // belong to the document and one history version at the same time.
  // An archive eviction drops only the history reference while attached.
  this.attached=backend.tileFromHistory?new WeakMap:null;
  this.metrics={sharedImages:0,installedImages:0,slotHits:0,copies:0,sharedBefore:0,spilled:0,hotTiles:0,coldTiles:0,emptyTiles:0,restores:0,recoveryFallbacks:0,storageErrors:0,maxSliceMs:0};
 }
 retain(v){if(v)v.refs++;return v;}
 release(v){if(!v||--v.refs>0)return;this.versions.delete(v.id);v.evict=true;this.evict(v);if(v.archived)this.archive.drop([v.id]);}
 detachSlot(t,i){
  const image=t.layer[i];
  if(!image||!this.attached?.delete(image))return;
  // History owns the only remaining reference. Never write into it.
  t.layer[i]=null;
 }
 detachTile(t){
  if(t&&this.attached){this.detachSlot(t,0);this.detachSlot(t,1);}
 }
 snapshot(source,encoder){
  if(this.attached){
   const known=this.attached.get(source);
   if(known)return known;
   const v=this.track(source);
   this.attached.set(source,v);this.metrics.sharedImages++;
   return v;
  }
  const gpu=newHistoryImage(this.backend);copyHistoryImage(this.backend,source,gpu,encoder);
  this.metrics.copies++;return this.track(gpu);
 }
 track(gpu){
  const v={id:++this.nextId,refs:0,gpu,archived:false,pins:0};this.versions.set(v.id,v);this.resident.add(v);this.gpuBytes+=HISTORY_BYTES;this.peakGpuBytes=Math.max(this.peakGpuBytes,this.gpuBytes);return v;
 }
 state(t,v){return {version:v,committedId:t.committedId??-1,preset:t.preset,archiveId:this.backend.layered?undefined:this.backend.archiveIds.get(t.key)};}
 before(id,key,t,preset,encoder){
  if(this.backend.presentationHeld)return;
  let patch=this.patches.get(id);if(!patch)this.patches.set(id,patch={state:'applied',tiles:new Map});
  const q=qualified(t.surfaceKey,key);if(patch.tiles.has(q))return;
  let previous=this.current.get(q);
  if(!previous||previous.committedId!==(t.committedId??-1)){
   if(previous)this.release(previous.version);
   const v=t.uncommittedOwner===id?null:this.snapshot(t.layer[t.l],encoder);
   previous=this.state(t,this.retain(v));this.current.set(q,previous);
  }else this.metrics.sharedBefore++;
  // An overwrite leaves the current slot intact. Remember its version
  // without pinning it. A newly created tile has no previous version.
  this.slots.set(t.layer[t.l],previous.version?.id);
  this.slots.delete(t.layer[1-t.l]);
  patch.tiles.set(q,{surfaceKey:t.surfaceKey,key,before:{...previous,version:this.retain(previous.version)},after:null,afterPreset:preset});
 }
 after(id,key,t,encoder){
  const q=qualified(t.surfaceKey,key),p=this.patches.get(id)?.tiles.get(q);if(!p||p.after)return;
  this.slots.delete(t.layer[t.l]);
  const v=this.snapshot(t.layer[t.l],encoder);p.after=this.state(t,this.retain(v));
  this.release(this.current.get(q)?.version);this.current.set(q,{...p.after,version:this.retain(v)});
 }
 get pressure(){return this.gpuBytes>this.gpuBudget+8*HISTORY_BYTES;}
 schedule(){if(this.closed||this.busy||this.maintenance)return;if(this.gpuBytes<=this.gpuBudget)return;
  this.maintenance=this.trim().catch(()=>{this.metrics.storageErrors++;}).finally(()=>{this.maintenance=null;});
 }
 async trim(){
  while(!this.closed&&!this.busy&&this.gpuBytes>this.gpuBudget){
   // The archive can span hours. Only resident versions need eviction.
   const victims=[];
   for(const v of this.resident){
    if(v.pins)continue;
    victims.push(v);if(victims.length===8)break;
   }
   if(!victims.length)return;
   const epoch=this.epoch;for(const v of victims)v.pins++;
   try{
    const pending=victims.filter(v=>!v.archived);this.readbackBytes=pending.length*HISTORY_BYTES;
    const pixels=await readHistoryImages(this.backend,pending.map(v=>v.gpu));
    if(!this.busy&&epoch===this.epoch&&pending.length){
     // The archive worker serializes alias changes. Send the bounded
     // readback together instead of eight separate message round trips.
     const results=this.archive.putMany?
      await this.archive.putMany(pending.map(v=>v.id),pixels):
      await Promise.all(pending.map((v,i)=>this.archive.put(v.id,pixels[i])));
     for(const [i,v] of pending.entries()){
      v.archived=results[i].available;v.archiveFailed=!v.archived;this.metrics.spilled++;
     }
    }
    if(epoch!==this.epoch)return;
   }catch(error){for(const v of victims)v.archiveFailed=true;this.metrics.storageErrors++;
   }finally{this.readbackBytes=0;for(const v of victims){v.pins--;v.evict=!!(v.archived||v.archiveFailed||!v.refs);this.evict(v);if(!v.refs&&v.archived)this.archive.drop([v.id]);}}
   await historyYield();
  }
 }
 evict(v){if(v.gpu&&!v.pins&&v.evict){if(!this.attached?.delete(v.gpu))releaseHistoryImage(this.backend,v.gpu);this.gpuBytes-=HISTORY_BYTES;this.resident.delete(v);v.gpu=null;}}
 complete(plan){for(const v of plan?.pinned??[]){v.pins--;this.evict(v);}this.busy=false;}
 // A stopped stroke may have no GPU work, coverage only, or a committed subset.
 // Its before states are authoritative; its after states are not a complete Redo.
 interrupt(id){let patch=this.patches.get(id);if(!patch)this.patches.set(id,patch={state:'applied',tiles:new Map});patch.incomplete=true;}
 async plan(steps){
  const states=new Map,tiles=new Map;let slice=performance.now();
  for(const {id,direction}of steps){const patch=this.patches.get(id),state=states.get(id)??patch?.state;
   if(!patch||state!==(direction==='undo'?'applied':'undone')||direction==='redo'&&patch.incomplete)return null;
   for(const [q,p]of patch.tiles){const target=direction==='undo'?p.before:p.after;if(!target||direction==='redo'&&!p.after)return null;tiles.set(q,{...p,target});if(performance.now()-slice>6){await historyYield();slice=performance.now();}}
   states.set(id,direction==='undo'?'undone':'applied');
  }
  return {states,tiles};
 }
 /** Prepare in the unused document ping-pong slots. Neither the displayed
  * composite nor authoritative layer slots change until every read succeeds. */
 async prepare(steps){
  this.busy=true;const plan=await this.plan(steps);if(!plan){this.busy=false;return null;}
  plan.pinned=[...new Set([...plan.tiles.values()].map(p=>p.target.version).filter(v=>v?.gpu))];for(const v of plan.pinned)v.pins++;
  const staged=[];let complete=false,slice=performance.now();try{
   const entries=[];
   let additions=0;
   for(const [q,p]of plan.tiles){
    const t=this.backend.tiles.get(q),state=p.target;
    if(!state.version){staged.push({q,t,state});this.metrics.emptyTiles++;continue;}
    if(!t&&++additions+this.backend.tiles.size>4096)return null;
    if(this.attached&&state.version.gpu){
     // No visible or inactive slot is modified during prepare. A failure
     // loading a different, cold tile still leaves the old image intact.
     staged.push({q,t:t??this.backend.tileFromHistory(p.key,p.surfaceKey),state,install:true});
    }else entries.push([q,p]);
   }
   for(let offset=0;offset<entries.length;offset+=8){
    const batch=entries.slice(offset,offset+8),cold=new Map;
    // Fetch and validate the whole small batch before issuing any GPU copies.
    const missing=batch.filter(([,p])=>p.target.version&&!p.target.version.gpu);
    if(missing.some(([,p])=>!p.target.version.archived)){this.metrics.recoveryFallbacks++;return null;}
    const loaded=!missing.length?[]:this.archive.getMany?await this.archive.getMany(missing.map(([,p])=>p.target.version.id)):await Promise.all(missing.map(([,p])=>this.archive.get(p.target.version.id)));
    for(let i=0;i<missing.length;i++){const [q,p]=missing[i],result=loaded[i];if(result.missing){p.target.version.archived=false;this.metrics.recoveryFallbacks++;return null;}cold.set(q,result.pixels);}
    if(missing.length)slice=performance.now(); // Worker I/O already admitted UI tasks.
    const b=this.backend,start=performance.now();let encoder;
    for(const [q,p]of batch){const t=b.tiles.get(q)??b.tile(p.key,p.surfaceKey),target=spareLayer(b,t),v=p.target.version;
     // Only trust a resident version. Evicted data still goes through
     // archive validation. Invalidate before a write, even on failure.
     if(v.gpu&&this.slots.get(target)===v.id){this.metrics.slotHits++;}
     else if(v.gpu){this.slots.delete(target);encoder??=b.device?.createCommandEncoder();copyHistoryImage(b,v.gpu,target,encoder);this.metrics.hotTiles++;}
     else{this.slots.delete(target);uploadHistoryImage(b,cold.get(q),target);this.metrics.coldTiles++;}
     staged.push({q,t,state:p.target});
    }
    if(encoder)b.device.queue.submit([encoder.finish()]);this.metrics.maxSliceMs=Math.max(this.metrics.maxSliceMs,performance.now()-start);if(performance.now()-slice>=4){await historyYield();slice=performance.now();}
   }
   complete=true;return {...plan,staged};
  }catch(error){this.metrics.storageErrors++;return null;}finally{if(!complete){if(this.backend.device)await this.backend.device.queue.onSubmittedWorkDone();this.complete(plan);}}
 }
 publish(plan){
  for(const {q,t,state,install}of plan.staged){
   if(!state.version){if(t){this.detachTile(t);for(const image of t.layer)if(image)releaseHistoryImage(this.backend,image);if(t.stroke)for(const image of t.stroke)releaseHistoryImage(this.backend,image);this.backend.tiles.delete(q);}}
   else if(install){
    const image=state.version.gpu;
    if(t.layer[t.l]!==image){
     const next=1-t.l;
     if(t.layer[next]===image)this.metrics.slotHits++;
     else{
      this.detachSlot(t,next);
      if(t.layer[next])releaseHistoryImage(this.backend,t.layer[next]);
      t.layer[next]=image;
     }
     t.l=next;
    }
    this.attached.set(image,state.version);
    this.backend.tiles.set(q,t);
    t.contentVersion={};t.opaque=false;t.committedId=state.committedId;t.preset=state.preset;t.active=null;
    this.metrics.installedImages++;
   }else{
    const current=this.current.get(q);
    const previous=current?.committedId===(t.committedId??-1)?current?.version:null;
    this.slots.set(t.layer[t.l],previous?.id);
    this.slots.delete(t.layer[1-t.l]);
    t.contentVersion={};t.opaque=false;t.l=1-t.l;t.committedId=state.committedId;t.preset=state.preset;t.active=null;}
   if(!this.backend.layered){const key=q.slice(q.indexOf('\u0000')+1);if(state.archiveId===undefined)this.backend.archiveIds.delete(key);else this.backend.archiveIds.set(key,state.archiveId);}
   this.release(this.current.get(q)?.version);this.current.set(q,{...state,version:this.retain(state.version)});
  }
  for(const [id,state]of plan.states)this.patches.get(id).state=state;this.metrics.restores++;
 }
 drop(ids){for(const id of ids){const patch=this.patches.get(id);if(!patch)continue;for(const p of patch.tiles.values()){this.release(p.before.version);this.release(p.after?.version);}this.patches.delete(id);}}
 invalidate(surface,keys){for(const key of keys){const q=qualified(surface,key),state=this.current.get(q);this.detachTile(this.backend.tiles.get(q));if(state)this.release(state.version);this.current.delete(q);}}
 clear(){
  forgetReadbacks(this);
  if(this.attached)for(const v of this.resident)if(this.attached.delete(v.gpu)){
   // A bounded archive read may still have a pin when a work is closed.
   // The document owns this texture. The canceled read must never delete it.
   this.gpuBytes-=HISTORY_BYTES;this.resident.delete(v);v.gpu=null;
  }
  this.slots=new WeakMap;this.epoch++;this.drop([...this.patches.keys()]);for(const state of this.current.values())this.release(state.version);this.current.clear();}
 summary(){return {...this.metrics,gpuBytes:this.gpuBytes,gpuBudget:this.gpuBudget,peakGpuBytes:this.peakGpuBytes,readbackBytes:this.readbackBytes,patches:this.patches.size,versions:this.versions.size,pressure:this.pressure,archive:this.archive.metrics};}
 destroy(){this.closed=true;this.clear();void Promise.resolve(this.maintenance).finally(()=>this.archive.destroy());}
}

// Park only the edited surface. Other layers keep their live tiles,
// including their stroke scratch, and are never freed with the inverse.
// The spare target receives untouched regions if needed and never
// owns a journal revision. Keep the inactive layer AND the composite
// within the existing device history budget.
function denseCapacity(b,layer,reserving=false){
 const target=b.liveTarget,style=b.surfaceStyles?.get(layer);
 const bytes=b.width*b.height*4;
 if(!b.gl||!b.tiledPresentation||!b.imageHistory||(!reserving&&b.imageHistory.gpuBytes)||!b.historyBudget||
    Math.ceil(b.width/512)*Math.ceil(b.height/512)>36||bytes>36*1024*1024||b.lost||b.error||b.fence||!target||target.crop||target.w!==b.width||target.h!==b.height||
    b.hasIsolation||!style?.visible||style.opacity!==1||style.white||style.mask||style.clipKey||style.blend||
    !b.surfaceStack.includes(layer)||!b.tiles.size||bytes>=b.historyBudget||
    b.pendingHistory?.length||b.previewGpuPending||b.paintTiles?.size||b.previews.size||b.dirtyConfirmed.size)return;
 for(const key of b.surfaceStack){
  const s=b.surfaceStyles.get(key);
  if(!s||s.blend||s.clipKey||s.mask||s.isolation?.length)return;
 }
 const max=Math.floor((b.historyBudget-bytes)/HISTORY_BYTES);
 let count=0;
 for(const cell of b.tiles.values()){
  if(cell.surfaceKey!==layer)continue;
  if(++count>max||cell.stroke||cell.active!=null||cell.uncommittedOwner!=null||
     !cell.layer[cell.l]||cell.layer[1-cell.l]||cell.layer[cell.l].released)return;
 }
 return {count,max};
}

export function dropRasterReserve(b){
 const spare=b.rasterReserve;
 if(!spare)return;
 b.rasterReserve=null;
 clearTimeout(spare.timer);
 b.release(spare.target);
 for(const item of spare.tiles)b.release(item);
}

export function reserveRaster(b,layer){
 if(b.rasterReserve||b.tiles.size<=128)return;
 const capacity=denseCapacity(b,layer,true);
 if(!capacity||capacity.count<=128)return;
 // Stroke history is still alive until the actual raster transition.
 const slots=capacity.max-Math.ceil(b.imageHistory.gpuBytes/HISTORY_BYTES);
 if(slots<0)return;
 const g=b.gl;
 if(g.getError())throw Error('GPU state unavailable before transform');
 const spare=b.rasterReserve={target:null,tiles:[],layer};
 const allocate=(w,h)=>{
  const t=g.createTexture(),f=g.createFramebuffer();
  if(!t||!f){
   if(t)g.deleteTexture(t);
   if(f)g.deleteFramebuffer(f);
   return;
  }
  g.bindTexture(g.TEXTURE_2D,t);
  g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MIN_FILTER,g.NEAREST);
  g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MAG_FILTER,g.NEAREST);
  g.texStorage2D(g.TEXTURE_2D,1,g.RGBA8,w,h);
  g.bindFramebuffer(g.FRAMEBUFFER,f);
  g.framebufferTexture2D(g.FRAMEBUFFER,g.COLOR_ATTACHMENT0,g.TEXTURE_2D,t,0);
  return {t,f,w,h,x:0,y:0};
 };
 b.coverCheck=null;
 spare.target=allocate(b.width,b.height);
 if(spare.target){
  g.disable(g.SCISSOR_TEST);
  g.clearColor(0,0,0,0);
  g.clear(g.COLOR_BUFFER_BIT);
  for(let i=0;i<Math.min(slots,capacity.count);i++){
   const tile=allocate(TILE,TILE);
   if(!tile)break;
   spare.tiles.push(tile);
  }
 }
 g.bindFramebuffer(g.FRAMEBUFFER,null);
 const error=g.getError();
 if(error||!spare.target||g.isContextLost()){
  dropRasterReserve(b);
  return;
 }
 spare.timer=setTimeout(()=>dropRasterReserve(b),2000);
 return true;
}

export function retainDenseRaster(b,patch,keys,removed){
 const {surfaceId:layer,from,to,tiles,storage}=patch;
 if(!b.rasterReserve?.target||!storage||!from||!to||from===to||keys.size!==tiles.length||
    keys.size<=128||keys.size>1024||b.rasterReserve.layer!==layer)return;
 const capacity=denseCapacity(b,layer);
 if(!capacity||keys.size-removed.size>capacity.max||
    b.tiles.size-capacity.count+keys.size-removed.size>4096)return;
 const parked=new Map();
 let copyOutside=false;
 for(const [id,cell] of b.tiles){
  if(cell.surfaceKey===layer){
   if(!keys.has(cell.key))return;
   parked.set(id,cell);
  }else if(!keys.has(cell.key))copyOutside=true;
 }
 for(const t of tiles)if(t.solid!==0&&
    (!t.pixels||t.pixels.buffer!==storage||t.pixels.byteLength!==HISTORY_BYTES))return;
 const pair={sheet:true,parked,stack:b.surfaceStack,styles:b.surfaceStyles,
    keys,surface:layer,current:to,previous:from,before:b.liveTarget,active:b.rasterReserve.target};
 // Every key in the patch is overwritten or recomposed, including
 // deletions. A neighbouring layer may also extend beyond that patch.
 if(copyOutside){
  const g=b.gl,w=b.width,h=b.height;
  g.disable(g.SCISSOR_TEST);
  g.bindFramebuffer(g.READ_FRAMEBUFFER,pair.before.f);
  g.bindFramebuffer(g.DRAW_FRAMEBUFFER,pair.active.f);
  g.blitFramebuffer(0,0,w,h,0,0,w,h,g.COLOR_BUFFER_BIT,g.NEAREST);
  g.bindFramebuffer(g.FRAMEBUFFER,null);
 }
 b.liveTarget=pair.active;
 if(!copyOutside)b.clearedRasterTarget=pair.active;
 b.rasterReserve.target=null;
 for(const id of parked.keys())b.tiles.delete(id);
 for(const key of keys){
  if(removed.has(key))continue;
  const image=b.rasterReserve.tiles.pop();
  if(!image)break;
  const cell=b.tileFromHistory(key,layer);
  cell.layer[0]=image;
  b.tiles.set(qualified(layer,key),cell);
 }
 b.presentationPyramid.invalidate(keys);
 return pair;
}

export function reverseDenseRaster(b,patch,pair){
 if(!pair?.sheet||pair.current!==patch.from||pair.previous!==patch.to||pair.surface!==patch.surfaceId||
    pair.active!==b.liveTarget||pair.stack!==b.surfaceStack||pair.styles!==b.surfaceStyles||
    !denseCapacity(b,patch.surfaceId))return false;
 const current=new Map();
 for(const [id,t] of b.tiles)if(t.surfaceKey===pair.surface){
  if(!pair.keys.has(t.key))return false;
  current.set(id,t);
 }
 for(const id of current.keys())b.tiles.delete(id);
 for(const [id,t] of pair.parked)b.tiles.set(id,t);
 pair.parked=current;
 pair.previous=patch.from;pair.current=patch.to;
 const previous=pair.before;
 pair.before=pair.active;pair.active=b.liveTarget=previous;
 b.presentationPyramid.invalidate(pair.keys);
 return true;
}
