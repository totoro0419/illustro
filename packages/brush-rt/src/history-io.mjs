import {TILE} from '@rt/model';

export const HISTORY_BYTES=TILE*TILE*4;
// A normal task also admits native GPU completion messages. Repeated boosted
// scheduler.yield continuations can starve those messages while polling a fence.
export const historyYield=()=>new Promise(resolve=>setTimeout(resolve,0));

const READBACK_LIMIT=32;

// Retain each immutable stroke as native RGBA runs. Count all four bytes,
// including hidden RGB at zero alpha. Never keep a view of the large input
// on a cropped entry. Do not pin a dense read when the caller transfers it.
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
 // Never retain a caller-owned buffer. It will often be transferred
 // to another worker as soon as readHistoryImages resolves.
 if(data===pixels)data=pixels.slice();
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

/** Read immutable snapshots, not mutable document tiles. At most 512 KiB per
 * transfer. Fence polling/mapAsync yields; readPixels never waits on the CPU. */
export async function readHistoryImages(b,images,abandoned=null){
 if(images.length>8)throw Error('History transfer exceeds 512 KiB');
 if(!images.length)return [];
 if(abandoned?.())throw Error('Projection checkpoint capture is stale');
 const history=b.gl&&b.imageHistory,attached=history?.attached;
 if(attached||b.gl&&images.some(image=>image.solidOwner)){
  if(b.lost)throw Error('History GPU context lost');
  // Immutable swatches already have exact CPU data, including the
  // right and bottom padding. Do not fence on them or return a shared
  // buffer: each archive or readback may transfer its own bytes.
  // A slot can be recycled. Only a pinned immutable history version
  // (never a texture handle, layer ID or tile coordinate) is a key.
  const memo=attached&&(history.readback??={cache:new Map(),bytes:0,hits:0});
  const missing=[],indices=[],versions=[],result=new Array(images.length);
  for(let i=0;i<images.length;i++){
   const owner=images[i].solidOwner;
   if(!owner){
    const v=attached?.get(images[i]),data=v&&memo.cache.get(v);
    if(data){
     result[i]=restorePixels(data);memo.hits++;
    }else{
     indices.push(i);missing.push(images[i]);versions.push(v);
    }
    continue;
   }
   const {word,width,height}=owner;
   const words=new Uint32Array(TILE*TILE);
   if(width===TILE)words.fill(word,0,TILE*height);
   else for(let j=0;j<height;j++)words.fill(word,j*TILE,j*TILE+width);
   result[i]=new Uint8Array(words.buffer);
  }
  if(missing.length){
   const pixels=await readSnapshots(b,missing,abandoned);
   for(let i=0;i<missing.length;i++){
    result[indices[i]]=pixels[i];
    const version=versions[i];
    if(version&&history.readback===memo&&attached.get(missing[i])===version)
     rememberPixels(memo,version,pixels[i]);
   }
  }
  return result;
 }
 return readSnapshots(b,images,abandoned);
}
async function readSnapshots(b,images,abandoned){
 const result=images.map(()=>new Uint8Array(HISTORY_BYTES));
 if(b.gl){
  const g=b.gl,pbo=g.createBuffer();let fence;
  try{
   g.bindBuffer(g.PIXEL_PACK_BUFFER,pbo);g.bufferData(g.PIXEL_PACK_BUFFER,images.length*HISTORY_BYTES,g.STREAM_READ);
   images.forEach((image,i)=>{g.bindFramebuffer(g.FRAMEBUFFER,image.f);g.readPixels(0,0,TILE,TILE,g.RGBA,g.UNSIGNED_BYTE,i*HISTORY_BYTES);});
   fence=g.fenceSync(g.SYNC_GPU_COMMANDS_COMPLETE,0);g.bindBuffer(g.PIXEL_PACK_BUFFER,null);g.flush();
   const start=performance.now();
   for(;;){await historyYield();if(abandoned?.())throw Error('Projection checkpoint capture is stale');if(b.lost)throw Error('History GPU context lost');const status=g.clientWaitSync(fence,0,0);
    if(status===g.ALREADY_SIGNALED||status===g.CONDITION_SATISFIED)break;
    if(status===g.WAIT_FAILED||performance.now()-start>30000)throw Error('History read fence failed');}
   g.bindBuffer(g.PIXEL_PACK_BUFFER,pbo);
   if(result.length===1)g.getBufferSubData(g.PIXEL_PACK_BUFFER,0,result[0]);
   else{
    // One browser/driver crossing for the signalled fence. Return
    // separate backing stores so each tile can change owner on its own.
    const whole=new Uint8Array(result.length*HISTORY_BYTES);
    g.getBufferSubData(g.PIXEL_PACK_BUFFER,0,whole);
    result.forEach((pixels,i)=>pixels.set(whole.subarray(i*HISTORY_BYTES,(i+1)*HISTORY_BYTES)));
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
