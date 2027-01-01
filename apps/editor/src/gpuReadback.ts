import {TILE} from '@illustro/brush-rt';
import type {CoreDocument,LayerNode} from '@illustro/core';
export type TileReadRequest={surfaceId:string;key:string};
const bytes=TILE*TILE*4;

// For a frozen revision a materialized Core block is already the exact
// straight RGBA used to seed the GPU. Only live brush tiles need readback.
// Every returned buffer belongs to this batch, so it can be transferred.
export function resolvedTileSource(doc:CoreDocument,layers:readonly LayerNode[]){
 const revision=doc.head,colors=new Map<number,Uint8Array>();
 const readers=new Map<string,ReturnType<CoreDocument['resolvedRasterReader']>>(layers.map(l=>[l.surface.descriptor.surfaceId,doc.resolvedRasterReader(l.id,revision)] as const));
 return ({surfaceId,key}:TileReadRequest)=>{
  const read=readers.get(surfaceId);
  if(!read)return;
  const [u=0,v=0]=key.split(',').map(Number);
  const value=read(u,v);
  if(typeof value!=='number')return new Uint8Array(value.buffer,value.byteOffset,value.byteLength);
  let pixels=colors.get(value);
  if(!pixels){
   pixels=new Uint8Array(new Uint32Array(TILE*TILE).fill(value).buffer);
   colors.set(value,pixels);
  }
  return pixels;
 };
}
/** One bounded transfer (at most 1 MiB), without allocating absent GPU tiles. */
export async function readGpuTiles(backend:any,requests:readonly TileReadRequest[],valid:()=>boolean,optional=false){
 if(requests.length>16)throw new Error('GPU readback batch exceeds 1 MiB');
 if(!valid())throw new Error('Projection checkpoint capture is stale');
 // The raster worker owns its GPU resources. Preserve the same bounded
 // changed-tile checkpoint protocol without exposing its textures to window.
 if(typeof backend.readTiles==='function'){
  const result=await backend.readTiles(requests,optional);
  if(!valid())throw new Error('Projection checkpoint capture is stale');
  if(!Array.isArray(result)||result.length!==requests.length)throw new Error('Invalid remote tile batch');
  for(let i=0;i<requests.length;i++)if(result[i]?.surfaceId!==requests[i]!.surfaceId||result[i]?.key!==requests[i]!.key||!(result[i]?.pixels instanceof Uint8Array)||result[i].pixels.byteLength!==bytes)throw new Error('Invalid remote tile image');
  return result as Array<TileReadRequest&{pixels:Uint8Array}>;
 }
 const result=requests.map(r=>({...r,pixels:new Uint8Array(bytes)}));
 const occupied=result.map((r,i)=>({i,t:backend.tiles.get(r.surfaceId+'\u0000'+r.key)})).filter(x=>x.t);
 if(!occupied.length)return result;
 if(backend.gl){
  const gl=backend.gl as WebGL2RenderingContext,pbo=gl.createBuffer();if(!pbo)throw new Error('GPU readback buffer unavailable');let fence:WebGLSync|null=null;
  try{
   gl.bindBuffer(gl.PIXEL_PACK_BUFFER,pbo);gl.bufferData(gl.PIXEL_PACK_BUFFER,occupied.length*bytes,gl.STREAM_READ);
   for(const [index,{t}]of occupied.entries()){gl.bindFramebuffer(gl.FRAMEBUFFER,t.layer[t.l].f);gl.readPixels(0,0,TILE,TILE,gl.RGBA,gl.UNSIGNED_BYTE,index*bytes);}
   fence=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);gl.bindBuffer(gl.PIXEL_PACK_BUFFER,null);gl.flush();if(!fence)throw new Error('GPU readback fence unavailable');
   const started=performance.now();
   while(true){await new Promise<void>(resolve=>setTimeout(resolve,0));if(!valid())throw new Error('Projection checkpoint capture is stale');
    const status=gl.clientWaitSync(fence,0,0);if(status===gl.ALREADY_SIGNALED||status===gl.CONDITION_SATISFIED)break;
    if(status===gl.WAIT_FAILED||performance.now()-started>30000)throw new Error('GPU readback fence failed or timed out');}
   gl.bindBuffer(gl.PIXEL_PACK_BUFFER,pbo);
   const array=new Uint8Array(occupied.length*bytes);gl.getBufferSubData(gl.PIXEL_PACK_BUFFER,0,array);
   for(const [index,{i}]of occupied.entries())result[i]!.pixels.set(array.subarray(index*bytes,(index+1)*bytes));
  }finally{gl.bindBuffer(gl.PIXEL_PACK_BUFFER,null);if(fence)gl.deleteSync(fence);gl.deleteBuffer(pbo);}
 }else if(backend.device){
  const d=backend.device,gpu=globalThis as any,b=d.createBuffer({size:occupied.length*bytes,usage:gpu.GPUBufferUsage.COPY_DST|gpu.GPUBufferUsage.MAP_READ});
  try{const encoder=d.createCommandEncoder();for(const [index,{t}]of occupied.entries())encoder.copyTextureToBuffer({texture:t.layer[t.l]},{buffer:b,offset:index*bytes,bytesPerRow:TILE*4},[TILE,TILE]);
   d.queue.submit([encoder.finish()]);await b.mapAsync(gpu.GPUMapMode.READ);
   if(!valid())throw new Error('Projection checkpoint capture is stale');const array=new Uint8Array(b.getMappedRange());
   for(const [index,{i}]of occupied.entries())result[i]!.pixels.set(array.subarray(index*bytes,(index+1)*bytes));
  }finally{b.destroy();}
 }else throw new Error('Projection checkpoint readback backend unsupported');
 if(!valid())throw new Error('Projection checkpoint capture is stale');return result;
}

/** One optional read ahead. Observe rejections immediately even if a later
 * fence resolves first. Never leave a read in flight over a work switch. */
export async function orderedReads<I,R>(batches:Iterable<I>,overlap:boolean,
 read:(batch:I)=>Promise<R>,install:(batch:I,result:R)=>void|Promise<void>){
 const start=(batch:I)=>({batch,done:read(batch).then(value=>({value}),error=>({error}))});
 const pending:ReturnType<typeof start>[]=[],limit=overlap?2:1;
 const queue=batches[Symbol.iterator]();
 let started=performance.now();
 try{
  for(;;){
   while(pending.length<limit){
    const {value,done}=queue.next();
    if(done)break;
    pending.push(start(value));
   }
   const next=pending.shift();
   if(!next)return;
   const result=await next.done;
   if('error' in result)throw result.error;
   await install(next.batch,result.value);
   if(performance.now()-started>=6){
    if(!pending.length){
     const {value,done}=queue.next();
     if(done)return;
     pending.push(start(value));
    }
    await new Promise<void>(resolve=>setTimeout(resolve,0));
    started=performance.now();
   }
  }
 }finally{
  if(pending.length)await Promise.all(pending.map(item=>item.done));
 }
}
