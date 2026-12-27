import {TILE} from '@rt/model';
import {HistoryArchive,HISTORY_BYTES,historyYield,newHistoryImage,copyHistoryImage,releaseHistoryImage,readHistoryImages,uploadHistoryImage} from '@rt/history-io';

// Keep ownership of a logical layer slot separate from ownership of its
// GL resource. A uniform tile is immutable. Same RGBA and same transparent
// padding can share one attachment. The final owner retires it immediately.
// Legacy in-place undo and WebGPU never enter this path.
export function solidSlot(b,t,pixels){
 if(!b.imageHistory?.attached||!b.gl||!pixels)return null;
 const full=pixels.length===4;
 const width=full?TILE:Math.min(TILE,b.width-t.x);
 const height=full?TILE:Math.min(TILE,b.height-t.y);
 if(width<=0||height<=0)return null;
 const packed=(pixels[0]|pixels[1]<<8|pixels[2]<<16|pixels[3]<<24)>>>0;
 if(!full){
  // At the document edge accept only a proved rectangle with all-zero
  // padding. Check hidden colour channels as well as alpha.
  if(!b.bulkTiles||width===TILE&&height===TILE||pixels.length!==TILE*TILE*4||pixels.byteOffset%4)return null;
  const words=new Uint32Array(pixels.buffer,pixels.byteOffset,TILE*TILE),first=words[0];
  for(let j=0;j<TILE;j++){
   const row=j*TILE,last=j<height?width:0;
   for(let i=0;i<last;i++)if(words[row+i]!==first)return null;
   for(let i=last;i<TILE;i++)if(words[row+i]!==0)return null;
  }
 }
 const key=packed+':'+width+':'+height;
 const table=b.solidSlots??=new Map();
 let record=table.get(key);
 if(!record){
  if(table.size>=64)return null;
  const g=b.gl,image=b.surface(TILE,TILE,g.RGBA8,g.UNSIGNED_BYTE,false,pixels);
  if(full){
   g.bindFramebuffer(g.FRAMEBUFFER,image.f);
   g.disable(g.SCISSOR_TEST);
   g.clearColor(pixels[0]/255,pixels[1]/255,pixels[2]/255,pixels[3]/255);
   g.clear(g.COLOR_BUFFER_BIT);
  }
  const word=new Uint32Array(Uint8Array.of(pixels[0],pixels[1],pixels[2],pixels[3]).buffer)[0];
  record={key,image,word,width,height,count:0};
  table.set(key,record);
 }
 record.count++;
 return {...record.image,solidOwner:record};
}

// Every token handed to TileHistory is unique, even when it samples the
// same resource. Return true if the caller must skip GL deletion.
export function retainSolidResource(b,slot){
 const owner=slot.solidOwner;
 if(!owner)return false;
 if(slot.released)return true;
 slot.released=true;
 if(--owner.count)return true;
 b.solidSlots.delete(owner.key);
 return false;
}

const qualified=(surface,key)=>surface+'\u0000'+key;
// The current slot is always materialized. The alternate only needs
// storage when a previous image must remain readable during a new write.
// Never store the shared transparent texture as a writable slot.
export function spareLayer(b,t){
 // The next render target may still belong to an older immutable version.
 const next=1-t.l;
 b.imageHistory?.detachSlot?.(t,next);
 // A detached history version can still point at an immutable resource.
 // A writable spare target must always be private to this slot.
 if(t.layer[next]?.solidOwner){
  b.release(t.layer[next]);
  t.layer[next]=null;
 }
 return t.layer[next]??=newHistoryImage(b);
}
export function strokeLayers(b,t,id){
 const current=t.layer[t.l];
 if(t.uncommittedOwner===id&&!t.layer[1-t.l]){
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
  this.readback=null;
  if(this.attached)for(const v of this.resident)if(this.attached.delete(v.gpu)){
   // A bounded archive read may still have a pin when a work is closed.
   // The document owns this texture. The canceled read must never delete it.
   this.gpuBytes-=HISTORY_BYTES;this.resident.delete(v);v.gpu=null;
  }
  this.slots=new WeakMap;this.epoch++;this.drop([...this.patches.keys()]);for(const state of this.current.values())this.release(state.version);this.current.clear();}
 summary(){return {...this.metrics,readHits:this.readback?.hits??0,cacheBytes:this.readback?.bytes??0,gpuBytes:this.gpuBytes,gpuBudget:this.gpuBudget,peakGpuBytes:this.peakGpuBytes,readbackBytes:this.readbackBytes,patches:this.patches.size,versions:this.versions.size,pressure:this.pressure,archive:this.archive.metrics};}
 destroy(){this.closed=true;this.clear();void Promise.resolve(this.maintenance).finally(()=>this.archive.destroy());}
}
