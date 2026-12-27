import {TILE} from '@rt/model';

export const HISTORY_BYTES=TILE*TILE*4;
// A normal task also admits native GPU completion messages. Repeated boosted
// scheduler.yield continuations can starve those messages while polling a fence.
export const historyYield=()=>new Promise(resolve=>setTimeout(resolve,0));

/** Read immutable snapshots, not mutable document tiles. At most 512 KiB per
 * transfer. Fence polling/mapAsync yields; readPixels never waits on the CPU. */
export async function readHistoryImages(b,images,abandoned=null,strip=false){
 if(images.length>8)throw Error('History transfer exceeds 512 KiB');
 if(!images.length)return [];
 if(abandoned?.())throw Error('Projection checkpoint capture is stale');
 if(b.gl&&images.some(image=>image.swatch)){
  if(b.lost)throw Error('History GPU context lost');
  const missing=[],indices=[],output=new Array(images.length);
  for(let i=0;i<images.length;i++){
   const entry=images[i].swatch;
   if(!entry){indices.push(i);missing.push(images[i]);continue;}
   // Fill exact native RGBA including hidden RGB. Padding stays zero.
   const {word,width,height}=entry,words=new Uint32Array(TILE*TILE);
   if(width===TILE)words.fill(word,0,width*height);
   else for(let j=0;j<height;j++)words.fill(word,j*TILE,j*TILE+width);
   output[i]=new Uint8Array(words.buffer);
  }
  if(missing.length){
   const pixels=await readHistoryImages(b,missing,abandoned,strip);
   for(let i=0;i<indices.length;i++)output[indices[i]]=pixels[i];
  }
  return output;
 }
 const result=images.map(()=>new Uint8Array(HISTORY_BYTES));
 if(b.gl){
  const g=b.gl,pbo=g.createBuffer();let fence;
  try{
   g.bindBuffer(g.PIXEL_PACK_BUFFER,pbo);g.bufferData(g.PIXEL_PACK_BUFFER,images.length*HISTORY_BYTES,g.STREAM_READ);
   const packed=strip&&images.length>=3&&b.readImageStrip;
   if(packed)b.readImageStrip(images);
   else images.forEach((image,i)=>{g.bindFramebuffer(g.FRAMEBUFFER,image.f);g.readPixels(0,0,TILE,TILE,g.RGBA,g.UNSIGNED_BYTE,i*HISTORY_BYTES);});
   fence=g.fenceSync(g.SYNC_GPU_COMMANDS_COMPLETE,0);g.bindBuffer(g.PIXEL_PACK_BUFFER,null);g.flush();
   const start=performance.now();
   for(;;){await historyYield();if(abandoned?.())throw Error('Projection checkpoint capture is stale');if(b.lost)throw Error('History GPU context lost');const status=g.clientWaitSync(fence,0,0);
    if(status===g.ALREADY_SIGNALED||status===g.CONDITION_SATISFIED)break;
    if(status===g.WAIT_FAILED||performance.now()-start>30000)throw Error('History read fence failed');}
   if(packed&&(g.isContextLost()||g.getError()!==g.NO_ERROR))throw Error('Layer strip read failed');
   g.bindBuffer(g.PIXEL_PACK_BUFFER,pbo);
   // One GPU process round trip per fence. The archive and callers each
   // transfer ownership of their own buffers, so return independent arrays.
   if(result.length===1)g.getBufferSubData(g.PIXEL_PACK_BUFFER,0,result[0]);
   else{
    const packed=new Uint8Array(result.length*HISTORY_BYTES);
    g.getBufferSubData(g.PIXEL_PACK_BUFFER,0,packed);
    result.forEach((pixels,i)=>pixels.set(packed.subarray(i*HISTORY_BYTES,(i+1)*HISTORY_BYTES)));
   }
  }finally{g.bindBuffer(g.PIXEL_PACK_BUFFER,null);if(fence)g.deleteSync(fence);g.deleteBuffer(pbo);}
 }else{
  const d=b.device,buffer=d.createBuffer({size:images.length*HISTORY_BYTES,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
  try{
   const e=d.createCommandEncoder();images.forEach((texture,i)=>e.copyTextureToBuffer({texture},{buffer,offset:i*HISTORY_BYTES,bytesPerRow:TILE*4},[TILE,TILE]));
   d.queue.submit([e.finish()]);await buffer.mapAsync(GPUMapMode.READ);
   if(abandoned?.())throw Error('Projection checkpoint capture is stale');
   const mapped=new Uint8Array(buffer.getMappedRange());result.forEach((pixels,i)=>pixels.set(mapped.subarray(i*HISTORY_BYTES,(i+1)*HISTORY_BYTES)));
  }finally{buffer.destroy();}
 }
 return result;
}

// A thumbnail, fill and checkpoint may ask for the same stroke images.
// Only cache immutable history versions, never a writable texture handle,
// tile coordinate, or a layer ID. The worker can transfer every returned
// buffer without detaching a retained image. 32 tiles = 2 MiB per renderer.
const recentImages=new WeakMap;
const READBACK_LIMIT=32;
export function forgetReadbacks(history){
 recentImages.delete(history);
 history.metrics.readbackCacheBytes=0;
}

// Retain each immutable stroke as native RGBA runs. Count all four bytes,
// including hidden RGB at zero alpha. Never keep a view of the large input
// on a cropped entry. Dense entries are private to the shared batch.
function rememberPixels(state,version,pixels){
 if(state.cache.has(version))return;
 const stride=TILE*4,words=new Uint32Array(pixels.buffer,pixels.byteOffset,pixels.length>>>2);
 let data=pixels;
 if(!(words[0]&&words[words.length-1])){
  // Two bytes per row (start, length) and tightly packed colour data.
  const rows=new Uint8Array(TILE*2);
  let bytes=rows.length;
  for(let y=0;y<TILE&&bytes<HISTORY_BYTES*.8;y++){
   const at=y*TILE;
   let left=0,right=TILE;
   while(left<right&&!words[at+left])left++;
   while(right>left&&!words[at+right-1])right--;
   rows[2*y]=left;
   rows[2*y+1]=right-left;
   bytes+=4*(right-left);
  }
  if(bytes<HISTORY_BYTES*.8){
   data=new Uint8Array(bytes);
   data.set(rows);
   for(let y=0,at=rows.length;y<TILE;y++){
    const length=rows[2*y+1]*4;
    if(!length)continue;
    const start=y*stride+4*rows[2*y];
    data.set(pixels.subarray(start,start+length),at);
    at+=length;
   }
  }
 }

 state.cache.set(version,data);
 state.bytes+=data.length;
 while(state.bytes>READBACK_LIMIT*HISTORY_BYTES||state.cache.size>256){
  const key=state.cache.keys().next().value;
  state.bytes-=state.cache.get(key).length;
  state.cache.delete(key);
 }
}

function restorePixels(data){
 if(data.length===HISTORY_BYTES)return data.slice();
 const tile=new Uint8Array(HISTORY_BYTES);
 for(let y=0,at=TILE*2;y<TILE;y++){
  const length=4*data[2*y+1];
  if(!length)continue;
  tile.set(data.subarray(at,at+length),4*(y*TILE+data[2*y]));
  at+=length;
 }
 return tile;
}

async function captureBatch(b,history,state,batch,images,versions){
 // An optional checkpoint may be superseded while a required fill is
 // waiting for the very same fence. Only discard a wholly unwanted batch.
 const unused=()=>{
  for(const abandoned of batch.readers)if(!abandoned?.())return false;
  batch.cancelled=true;
  return true;
 };
 try{
  batch.pixels=await readHistoryImages(b,images,unused,true);
  for(let i=0;i<versions.length;i++){
   const version=versions[i];
   if(!version||history.attached.get(images[i])!==version)continue;
   rememberPixels(state,version,batch.pixels[i]);
   history.metrics.readbackCacheBytes=state.bytes;
  }
 }finally{
  batch.readers.clear();
  for(const version of versions)if(state.pending.get(version)?.batch===batch)state.pending.delete(version);
 }
}

export async function readLayerImages(b,images,abandoned=null){
 const history=b.imageHistory;
 if(!history?.attached)return readHistoryImages(b,images,abandoned);
 if(abandoned?.())throw Error('Projection checkpoint capture is stale');
 let state=recentImages.get(history);
 if(!state){state={cache:new Map,pending:new Map,bytes:0};recentImages.set(history,state);}
 const found=[],missing=[],versions=[],wait=new Set;
 const own={readers:new Set([abandoned])};
 for(const image of images){
  const version=image.swatch?undefined:history.attached.get(image);
  const value=version&&state.cache.get(version);
  if(value){
   found.push(restorePixels(value));
   continue;
  }
  const active=version&&state.pending.get(version);
  if(active&&!active.batch.cancelled&&active.batch.readers.size<READBACK_LIMIT){
   active.batch.readers.add(abandoned);
   wait.add(active.batch);
   found.push(active);
  }else{
   const slot={batch:own,index:missing.length,version};
   found.push(slot);missing.push(image);versions.push(version);
   if(version&&!active&&state.pending.size<READBACK_LIMIT)state.pending.set(version,slot);
  }
 }
 // Submit all new reads before awaiting any other fence. An unattached
 // image is writable and must be captured here, never after a yield.
 if(missing.length){
  own.ready=captureBatch(b,history,state,own,missing,versions);
  wait.add(own);
 }
 if(wait.size===1)await wait.values().next().value.ready;
 else if(wait.size>1){
  // A work switch may dispose the renderer as soon as this request ends.
  // A failed fence must not leave another owned buffer still in flight.
  const completed=await Promise.allSettled(Array.from(wait,batch=>batch.ready));
  const failure=completed.find(result=>result.status==='rejected');
  if(failure)throw failure.reason;
 }
 const reused=images.length-missing.length;
 if(reused)history.metrics.pixelReuse=(history.metrics.pixelReuse??0)+reused;
 if(!wait.size)return found;
 if(abandoned?.())throw Error('Projection checkpoint capture is stale');
 return found.map(slot=>{
  if(!slot.batch)return slot;
  const pixels=slot.batch.pixels[slot.index];
  return slot.version?pixels.slice():pixels;
 });
}

// At most two 512 KiB transfers. Submit both before waiting for the
// worker event loop: from a caller's point of view even mutable slots
// are read at one instant. A failed fence cannot outlive a work switch.
export async function readLayerGroup(b,images,abandoned=null){
 if(images.length<=8)return readLayerImages(b,images,abandoned);
 if(images.length>16)throw Error('Layer transfer exceeds 1 MiB');
 const parts=await Promise.allSettled([
  readLayerImages(b,images.slice(0,8),abandoned),
  readLayerImages(b,images.slice(8),abandoned)
 ]);
 for(const part of parts)if(part.status==='rejected')throw part.reason;
 return parts[0].value.concat(parts[1].value);
}

export function copyHistoryImage(b,source,target,encoder){
 if(encoder)encoder.copyTextureToTexture({texture:source},{texture:target},[TILE,TILE]);else b.copySurface(source,target);
}
export function newHistoryImage(b){return b.gl?b.surface(TILE,TILE,b.gl.RGBA8,b.gl.UNSIGNED_BYTE):b.texture(TILE,TILE,'rgba8unorm');}
export function releaseHistoryImage(b,image){if(b.gl)b.release(image);else image.destroy();}
export function uploadHistoryImage(b,pixels,target){
 if(b.gl){const g=b.gl;g.bindTexture(g.TEXTURE_2D,target.t);g.texSubImage2D(g.TEXTURE_2D,0,0,0,TILE,TILE,g.RGBA,g.UNSIGNED_BYTE,pixels);}
 else b.device.queue.writeTexture({texture:target},pixels,{bytesPerRow:TILE*4},[TILE,TILE]);
}

/** Session cache only. The document journal remains the crash-recovery source. */
export class HistoryArchive {
 constructor(options={}){
  this.sequence=0;this.pending=new Map;this.metrics={};this.closed=false;
  this.worker=new Worker(new URL('./history.worker.mjs',import.meta.url),{type:'module'});
  this.worker.onmessage=({data:m})=>{this.metrics=m.metrics??this.metrics;const p=this.pending.get(m.request);if(!p)return;this.pending.delete(m.request);clearTimeout(p.timer);m.error?p.reject(Error(m.error)):p.resolve(m);};
  this.worker.onerror=e=>this.fail(Error(e.message||'History worker failed'));
  this.ready=this.call('init',{memoryBudget:options.memoryBudget,diskBudget:options.diskBudget,storageDisabled:options.storageDisabled});
  this.ready.catch(()=>{});
 }
 call(type,values={},transfer=[]){
  if(this.closed)return Promise.reject(Error('History archive closed'));
  const request=++this.sequence;
  return new Promise((resolve,reject)=>{const timer=setTimeout(()=>{this.pending.delete(request);reject(Error('History archive timeout'));},30000);this.pending.set(request,{resolve,reject,timer});this.worker.postMessage({type,request,...values},transfer);});
 }
 async put(id,pixels){await this.ready;return this.call('put',{id,pixels},[pixels.buffer]);}
 async putMany(ids,pixels){
  await this.ready;
  return (await this.call('put-many',{ids,pixels},pixels.map(p=>p.buffer))).results;
 }
 async get(id){await this.ready;return this.call('get',{id});}
 async getMany(ids){await this.ready;return (await this.call('get-many',{ids})).tiles;}
 drop(ids){if(ids.length)void this.ready.then(()=>this.call('drop',{ids})).catch(()=>{});}
 fail(error){for(const p of this.pending.values()){clearTimeout(p.timer);p.reject(error);}this.pending.clear();this.closed=true;this.worker.terminate();}
 destroy(){if(this.closed)return;void this.call('close').finally(()=>this.fail(Error('History archive disposed'))).catch(()=>{});}
}
