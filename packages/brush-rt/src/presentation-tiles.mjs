import {TILE} from '@rt/model';

// Transport is independent of viewport, brush, layers and history. Each atlas
// is immutable and completely initialized before ownership is transferred.
// The raster queue never renders into the window's retained display textures.
export const ATLAS_SIZE=512,ATLAS_TILES=(ATLAS_SIZE/TILE)**2;
// One bit per 128px cell of a retained 512px group. Only full cell
// replacement gives permission to discard the previous content. Partial
// overlays are deliberately conservative, including those spanning groups.
export function replacedCells(t,width,height){
 if(ATLAS_TILES>31||t.x%TILE||t.y%TILE||
   t.w!==Math.min(TILE,width-t.x)||t.h!==Math.min(TILE,height-t.y))return 0;
 return 1<<((t.y%ATLAS_SIZE)/TILE*(ATLAS_SIZE/TILE)+(t.x%ATLAS_SIZE)/TILE);
}
// A run must cover the group's full width. Grow a continuous interval
// from the top. An out-of-order run can only miss this optimization.
// Never infer a flat colour from a bounding box or a count of pixels.
export function coversGroup({x,y,w,h},runs,details){
 if(details?.some(t=>t.x<x+w&&t.x+t.w>x&&t.y<y+h&&t.y+t.h>y))return false;
 let next=y;
 for(let i=0;i<runs.length;i+=5){
  if(runs[i+4]!==255||runs[i]>x||runs[i]+runs[i+2]<x+w||runs[i+1]>next)continue;
  next=Math.max(next,runs[i+1]+runs[i+3]);
  if(next>=y+h)return true;
 }
 return false;
}
// Large blank GL documents have no composited pixels. Grow a window around
// changed tiles, preserving document coordinates and RGBA8 blending exactly.
// A direct read, complex blend or special viewport can request full extent.
// x and y are GL bottom-left offsets, including partial document edge tiles.
function span(size,lo,hi,origin=0,length=0){
 const from=length?Math.min(lo,origin):lo,to=length?Math.max(hi,origin+length):hi;
 if(length&&from===origin&&to===origin+length)return [origin,length];
 const extent=Math.min(size,Math.max(TILE*8,length*2,to-from));
 return [Math.max(0,Math.min(size-extent,Math.floor((from+to-extent)/2))),extent];
}
// Allocate the first bounded window without guessing where the pen will land.
// The transparent reservation is never installed until the dirty bounds exist.
export function reserveComposite(b){
 if(!b.windowedComposite||b.liveTarget||!b.gl)return;
 reserveBlankWindow(b,b.width,b.height);
}
// Before attachment, the 512px transport atlas still owns liveTarget.
// Do not resize it or publish the scratch window as a real document.
export function reserveBlankWindow(b,width,height){
 const w=Math.min(width,TILE*8),h=Math.min(height,TILE*8);
 if(b.blankTarget?.w===w&&b.blankTarget.h===h)return;
 if(b.blankTarget)b.release(b.blankTarget);
 b.blankTarget=null;
 b.blankTarget=b.surface(w,h,b.gl.RGBA8,b.gl.UNSIGNED_BYTE);
}
export function fitComposite(b,dirty){
 const g=b.gl,old=b.liveTarget;
 if(old&&!old.crop)return;
 let x=0,y=0,w=b.width,h=b.height;
 if(dirty&&b.windowedComposite&&!b.hasIsolation&&
    ![...b.surfaceStyles.values()].some(s=>s.blend||s.clipKey)){
  let left=w,right=0,bottom=h,top=0;
  for(const key of dirty){
   const [tx,ty]=key.split(',').map(Number),px=tx*TILE,py=h-ty*TILE;
   left=Math.min(left,px);right=Math.max(right,Math.min(w,px+TILE));
   bottom=Math.min(bottom,Math.max(0,py-TILE));top=Math.max(top,py);
  }
  [x,w]=span(w,left,right,old?.x,old?.w);
  [y,h]=span(h,bottom,top,old?.y,old?.h);
  if(old&&old.w===w&&old.h===h)return;
 }
 g.disable(g.SCISSOR_TEST);
 const spare=b.blankTarget;b.blankTarget=null;
 const fits=spare?.w===w&&spare.h===h;
 if(spare&&!fits)b.release(spare);
 const next=fits?spare:b.surface(w,h,g.RGBA8,g.UNSIGNED_BYTE);
 if(old){
  const dx=old.x-x,dy=old.y-y;
  g.bindFramebuffer(g.DRAW_FRAMEBUFFER,next.f);
  if(old.exterior){
   const [red,green,blue]=old.exterior;
   g.clearColor(red/255,green/255,blue/255,1);g.clear(g.COLOR_BUFFER_BIT);
   g.clearColor(0,0,0,0);
  }
  g.bindFramebuffer(g.READ_FRAMEBUFFER,old.f);
  g.blitFramebuffer(0,0,old.w,old.h,dx,dy,dx+old.w,dy+old.h,g.COLOR_BUFFER_BIT,g.NEAREST);
  g.bindFramebuffer(g.FRAMEBUFFER,next.f);
  if(g.getError()!==g.NO_ERROR){b.release(next);throw Error('Cannot expand composited image');}
  b.release(old);
 }
 const crop=w!==b.width||h!==b.height;
 b.liveTarget=Object.assign(next,{x,y,crop,exterior:crop?old?.exterior:undefined});
 b.presentationPyramid.clear();
}

export function tilePages(keys,width,height){
 const pages=[];let page=[];
 for(const key of keys){const [tx,ty]=key.split(',').map(Number),x=tx*TILE,y=ty*TILE,w=Math.min(TILE,width-x),h=Math.min(TILE,height-y);
  if(x<0||y<0||w<=0||h<=0)continue;
  const i=page.length;page.push({key,x,y,w,h,sx:i%(ATLAS_SIZE/TILE)*TILE,sy:Math.floor(i/(ATLAS_SIZE/TILE))*TILE});
  if(page.length===ATLAS_TILES){pages.push(page);page=[];}
 }if(page.length)pages.push(page);return pages;
}
// Complete rectangular sets can be backed up and restored in one copy.
// A single missing cell must retain the ordinary sparse layout. Coordinates
// here are relative to the lower left corner of the GL composite.
export function denseTileRect(keys,width,height){
 if(keys.size<2)return;
 let u0=Infinity,v0=Infinity,u1=-1,v1=-1;
 for(const key of keys){
  const [u,v]=key.split(',').map(Number);
  if(!(u>=0&&v>=0&&u*TILE<width&&v*TILE<height))return;
  u0=Math.min(u0,u);v0=Math.min(v0,v);
  u1=Math.max(u1,u);v1=Math.max(v1,v);
 }
 if((u1-u0+1)*(v1-v0+1)!==keys.size)return;
 const x=u0*TILE,y=Math.max(0,height-(v1+1)*TILE);
 return {x,y,w:Math.min(width,(u1+1)*TILE)-x,h:height-v0*TILE-y};
}

// For a flat fill beneath ink, the final colour on the stroke can differ
// from the requested colour. Prove opacity from actual RGBA, not the tool
// name. Keep up to eight mixed tiles (512 KiB) for exact line details.
// Transparent padding outside a partial edge tile is never displayed.
export function opaquePatch(tiles,width,height){
 // A large, flat repaint can bypass both the GPU blend pass and the
 // bitmap readback. Keep the proof bounded even for fully textured art.
 if(!tiles.length||tiles.length>4096)return;
 let color,inspected=0;
 const rows=tiles.length>128?new Map():null;
 const runs=[],details=[];
 for(const {key,solid,pixels} of tiles){
  const [x,y]=key.split(',').map(n=>Number(n)*TILE),w=Math.min(TILE,width-x),h=Math.min(TILE,height-y);
  if(w<=0||h<=0)return;
  let value=solid;
  if(value===undefined){
   if(++inspected>128||!pixels||pixels.byteLength!==TILE*TILE*4||pixels.byteOffset%4||pixels.buffer.byteLength!==pixels.byteLength)return;
   const words=new Uint32Array(pixels.buffer);
   value=words[0];
   for(let v=0;v<h;v++)for(let i=v*TILE;i<v*TILE+w;i++){
    if(pixels[i*4+3]!==255)return;
    if(words[i]!==value)value=null;
   }
   if(value===null){
    if(details.length>=8)return;
    details.push({key,x,y,w,h,pixels});
    continue;
   }
  }
  if(color!==undefined&&color!==value)return;
  color=value;
  if(rows){
   let row=rows.get(y);
   if(!row)rows.set(y,row=[]);
   row.push(x);
  }else runs.push(x,y,w,h,255);
 }
 if(color===undefined)return;
 // Compact adjacent cells even for block-ordered edits. Never bridge a
 // missing tile or a detail tile, and clip the last row and column.
 if(rows)for(const [y,xs] of rows){
  xs.sort((a,b)=>a-b);
  for(let i=0;i<xs.length;){
   const start=xs[i++];
   let end=start+TILE;
   while(i<xs.length&&xs[i]===end){i++;end+=TILE;}
   runs.push(start,y,Math.min(end,width)-start,Math.min(TILE,height-y),255);
  }
 }
 const rgba=new Uint8Array(Uint32Array.of(color).buffer);
 if(rgba[3]!==255)return;
 return {runs:Uint32Array.from(runs),rgb:[...rgba.subarray(0,3)],details};
}

// A proven opaque top-layer edit replaces the same document pixels on
// both GPUs. Rectangles are in document coordinates, with integer edges.
export function stampOpaque(b,{runs,rgb},keys,covered=false){
 const g=b.gl,{x:ox=0,y:oy=0}=b.liveTarget;
 // Only a proof over every tile (and a following blit of every mixed
 // detail) allows clearing across gaps between the solid rectangles.
 // A caller replaying arbitrary selection runs must keep the holes intact.
 const rect=covered&&runs.length>5&&denseTileRect(keys,b.width,b.height);
 if(rect){
  g.bindFramebuffer(g.FRAMEBUFFER,b.liveTarget.f);
  if(rect.w===b.width&&rect.h===b.height)g.disable(g.SCISSOR_TEST);
  else{g.enable(g.SCISSOR_TEST);g.scissor(rect.x-ox,rect.y-oy,rect.w,rect.h);}
  g.clearColor(rgb[0]/255,rgb[1]/255,rgb[2]/255,1);
  g.clear(g.COLOR_BUFFER_BIT);
  g.disable(g.SCISSOR_TEST);g.clearColor(0,0,0,0);
  b.presentationPyramid.invalidate(keys);return;
 }
 // Avoid cold compilation of two separate instancing shaders for the
 // common small fills. Larger and irregular boundaries stay instanced.
 if(runs.length<=1280){
  g.bindFramebuffer(g.FRAMEBUFFER,b.liveTarget.f);g.enable(g.SCISSOR_TEST);
  g.clearColor(rgb[0]/255,rgb[1]/255,rgb[2]/255,1);
  for(let i=0;i<runs.length;i+=5){
   g.scissor(runs[i]-ox,b.height-runs[i+1]-runs[i+3]-oy,runs[i+2],runs[i+3]);
   g.clear(g.COLOR_BUFFER_BIT);
  }
  g.disable(g.SCISSOR_TEST);g.clearColor(0,0,0,0);
  b.presentationPyramid.invalidate(keys);return;
 }
 if(!b.fillStamp){
  const program=b.program(`#version 300 es
   layout(location=0) in vec4 rect;
   uniform vec2 size;
   void main(){
    vec2 corner=vec2(gl_VertexID&1,gl_VertexID>>1);
    vec2 p=(rect.xy+corner*rect.zw)/size;
    gl_Position=vec4(2.*p.x-1.,1.-2.*p.y,0.,1.);
   }`,`#version 300 es
   precision highp float;
   uniform vec3 ink; out vec4 color;
   void main(){color=vec4(ink,1.);}`);
  const vao=g.createVertexArray(),buffer=g.createBuffer();
  g.bindVertexArray(vao);g.bindBuffer(g.ARRAY_BUFFER,buffer);
  g.enableVertexAttribArray(0);g.vertexAttribPointer(0,4,g.FLOAT,false,20,0);g.vertexAttribDivisor(0,1);
  b.fillStamp={program,vao,buffer};
 }
 const {program,vao,buffer}=b.fillStamp;
 g.bindFramebuffer(g.FRAMEBUFFER,b.liveTarget.f);g.viewport(-ox,-oy,b.width,b.height);
 g.disable(g.SCISSOR_TEST);g.disable(g.DEPTH_TEST);g.disable(g.BLEND);
 g.bindVertexArray(vao);g.bindBuffer(g.ARRAY_BUFFER,buffer);
 g.bufferData(g.ARRAY_BUFFER,new Float32Array(runs),g.STREAM_DRAW);
 g.useProgram(program);g.uniform2f(b.uniformLocation(program,'size'),b.width,b.height);
 g.uniform3f(b.uniformLocation(program,'ink'),rgb[0]/255,rgb[1]/255,rgb[2]/255);
 g.drawArraysInstanced(g.TRIANGLE_STRIP,0,4,runs.length/5);
 g.bindVertexArray(b.vao);b.presentationPyramid.invalidate(keys);
}
export function captureTilePages(b,keys,mirror=false){
 const pages=[];
 const batches=tilePages(keys,b.width,b.height);
 // Receipt retries can ask for keys beyond a compact opaque window.
 // Materialize only when an ordinary bitmap copy actually needs them.
 if(b.liveTarget?.exterior&&batches.some(page=>page.some(t=>!workTileRect(b,t))))fitComposite(b,keys);
 // Pending composite updates go straight to bitmaprenderer. Use the
 // established texture copy shader here too: blitting into an opaque canvas
 // with a different underlying format can raise INVALID_OPERATION.
 const groups=mirror?batches.flat().map(t=>[{...t,sx:0,sy:0}]):batches;
 for(const tiles of groups){
  const {x,y,w,h}=tiles[0],width=mirror?w:ATLAS_SIZE;
  // Every consumer addresses (sx,sy,w,h) from the top. Keep the row pitch
  // stable but send no unused rows for the common short stroke / small Undo.
  const height=mirror?h:tiles.at(-1).sy+TILE;
  // transferToImageBitmap replaces the canvas bitmap. Always acquire and
  // populate a NEW atlas, including transparent holes and edge padding.
  if(b.canvas.width!==width)b.canvas.width=width;if(b.canvas.height!==height)b.canvas.height=height;
  if(b.gl){const g=b.gl;
   b.tileCopy??=b.program(`#version 300 es
   void main(){vec2 p=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2));gl_Position=vec4(p*2.-1.,0.,1.);}`,
   `#version 300 es
   precision highp float;uniform sampler2D source;uniform ivec4 region;out vec4 color;
   void main(){color=texelFetch(source,ivec2(gl_FragCoord.xy)-region.zw+region.xy,0);}`);
   g.bindFramebuffer(g.FRAMEBUFFER,null);g.viewport(0,0,width,height);g.disable(g.SCISSOR_TEST);g.disable(g.BLEND);g.disable(g.DEPTH_TEST);g.clearColor(0,0,0,0);g.clear(g.COLOR_BUFFER_BIT);g.bindVertexArray(b.vao);g.useProgram(b.tileCopy);g.activeTexture(g.TEXTURE0);g.bindTexture(g.TEXTURE_2D,b.liveTarget.t);g.bindSampler(0,null);g.uniform1i(b.uniformLocation(b.tileCopy,'source'),0);g.enable(g.SCISSOR_TEST);
   for(const t of tiles){const dy=height-t.sy-t.h;g.scissor(t.sx,dy,t.w,t.h);g.uniform4i(b.uniformLocation(b.tileCopy,'region'),t.x-(b.liveTarget.x??0),b.height-t.y-t.h-(b.liveTarget.y??0),t.sx,dy);g.drawArrays(g.TRIANGLES,0,3);}g.disable(g.SCISSOR_TEST);
   // transferToImageBitmap submits this page. Check the batch once below.
  }else{const d=b.device,e=d.createCommandEncoder(),target=b.context.getCurrentTexture();e.beginRenderPass({colorAttachments:[{view:target.createView(),loadOp:'clear',storeOp:'store',clearValue:{r:0,g:0,b:0,a:0}}]}).end();
   for(const t of tiles)e.copyTextureToTexture({texture:b.liveTarget,origin:[t.x,t.y]},{texture:target,origin:[t.sx,t.sy]},[t.w,t.h]);d.queue.submit([e.finish()]);
  }
  const bitmap=b.canvas.transferToImageBitmap();
  pages.push(mirror?{key:x+','+y,x,y,w,h,bitmap}:{tiles,bitmap});
 }
 if(b.gl&&pages.length){
  const error=b.gl.getError();
  if(error){for(const page of pages)page.bitmap.close();throw Error('Tile capture GL '+error);}
 }
 return pages;
}
export function uploadTilePages(b,pages){
 const keys=new Set;
 for(const {tiles,bitmap,overlay}of pages){
  if(overlay){
   for(const t of tiles)keys.add(t.key);
   stampOpaque(b,overlay,keys);continue;
  }
  try{
   if(b.gl){const g=b.gl,texture=g.createTexture();g.bindTexture(g.TEXTURE_2D,texture);g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MIN_FILTER,g.NEAREST);g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MAG_FILTER,g.NEAREST);
    g.texImage2D(g.TEXTURE_2D,0,g.RGBA8,g.RGBA,g.UNSIGNED_BYTE,bitmap);
    const fb=g.createFramebuffer();g.bindFramebuffer(g.READ_FRAMEBUFFER,fb);g.framebufferTexture2D(g.READ_FRAMEBUFFER,g.COLOR_ATTACHMENT0,g.TEXTURE_2D,texture,0);g.bindFramebuffer(g.DRAW_FRAMEBUFFER,b.liveTarget.f);g.disable(g.SCISSOR_TEST);
    // ImageBitmap row zero is top-left. WebGL uploads it into the lower row;
    // flip the source rectangle once while copying to the document texture.
    for(const t of tiles){g.blitFramebuffer(t.sx,t.sy+t.h,t.sx+t.w,t.sy,t.x,b.height-t.y-t.h,t.x+t.w,b.height-t.y,g.COLOR_BUFFER_BIT,g.NEAREST);keys.add(t.key);}
    g.deleteFramebuffer(fb);g.deleteTexture(texture);
   }else{for(const t of tiles){b.device.queue.copyExternalImageToTexture({source:bitmap,origin:[t.sx,t.sy]},{texture:b.liveTarget,origin:[t.x,t.y],premultipliedAlpha:true},[t.w,t.h]);keys.add(t.key);}}
  }finally{bitmap.close();}
 }
 if(b.gl&&pages.length){const error=b.gl.getError();if(error)throw Error('Tile upload GL '+error);}
 b.presentationPyramid.invalidate(keys);return keys;
}

// Final, document-aligned groups from the composited target. No intermediate
// packed atlas, display texture, 2D group backing or second GL context.
export function captureDocumentGroups(b,keys){
 const g=b.gl,groups=new Map(),pages=[];
 for(const key of keys){
  const [tx,ty]=key.split(',').map(Number);
  const x=Math.floor(tx*TILE/ATLAS_SIZE)*ATLAS_SIZE,y=Math.floor(ty*TILE/ATLAS_SIZE)*ATLAS_SIZE;
  const w=Math.min(ATLAS_SIZE,b.width-x),h=Math.min(ATLAS_SIZE,b.height-y);
  if(x<0||y<0||w<=0||h<=0)continue;
  const id=x+','+y;
  if(!groups.has(id))groups.set(id,{key:id,x,y,w,h});
 }
 try{
  g.disable(g.SCISSOR_TEST);
  for(const group of groups.values()){
   const {x,y,w,h}=group;
   if(b.canvas.width!==w)b.canvas.width=w;
   if(b.canvas.height!==h)b.canvas.height=h;
   g.bindFramebuffer(g.READ_FRAMEBUFFER,b.liveTarget.f);
   g.bindFramebuffer(g.DRAW_FRAMEBUFFER,null);
   g.blitFramebuffer(x,b.height-y-h,x+w,b.height-y,0,0,w,h,g.COLOR_BUFFER_BIT,g.NEAREST);
   pages.push({...group,bitmap:b.canvas.transferToImageBitmap()});
  }
  if(pages.length){const error=g.getError();if(error)throw Error('Document capture GL '+error);}
  return pages;
 }catch(error){for(const page of pages)page.bitmap.close();throw error;}
}

// Cached tiles use document top-left coordinates. GL copies use bottom-left
// coordinates relative to the current composite, including short edge tiles.
export function workTileRect(b,t){
 const w=Math.min(TILE,b.width-t.x),h=Math.min(TILE,b.height-t.y);
 const target=b.liveTarget;
 if(!target)return null;
 const x=t.x-(target.x??0),y=b.height-t.y-h-(target.y??0);
 return x>=0&&y>=0&&x+w<=target.w&&y+h<=target.h?{x,y,w,h}:null;
}

const lowRed=new Uint8Array(Uint32Array.of(1).buffer)[0]===1;
// Bulk software-WebGL projection. Input cells are straight RGBA, first
// row at document top. The live composite is premultiplied RGBA8, first
// row at the bottom. Never borrow an unproved neighbour to fill a gap.
export function writeCompositeRows(b,cells){
 const g=b.gl,limit=8;
 const bytes=new Uint8Array(limit*TILE*TILE*4);
 const words=new Uint32Array(bytes.buffer);
 const touched=new Set();
 cells.sort((a,b)=>a.y-b.y||a.x-b.x);
 g.bindTexture(g.TEXTURE_2D,b.liveTarget.t);
 for(let i=0;i<cells.length;){
  const {x,y}=cells[i];
  let j=i+1;
  while(j<cells.length&&j-i<limit&&cells[j].y===y&&cells[j].x===x+(j-i)*TILE)j++;
  const w=Math.min((j-i)*TILE,b.width-x),h=Math.min(TILE,b.height-y);
  for(;i<j;i++){
   const {key,pixels,opaque,x:left}=cells[i],n=Math.min(TILE,b.width-left)*4;
   const source=pixels&&!opaque&&lowRed&&!(pixels.byteOffset%4)
    ?new Uint32Array(pixels.buffer,pixels.byteOffset,TILE*TILE):null;
   let end=((h-1)*w+left-x)*4;
   for(let k=0;k<h*TILE*4;k+=TILE*4,end-=w*4){
    if(!pixels)bytes.fill(0,end,end+n);
    else if(opaque)bytes.set(pixels.subarray(k,k+n),end);
    else if(source){
     // A partly covered cell usually has many fully opaque or empty
     // pixels. For the rest, multiply R and B in independent 16-bit
     // lanes. For 0 <= p <= 255², (p+128+((p+128)>>8))>>8 is
     // round(p/255). Even at 255² neither lane can overflow.
     for(let p=k>>>2,q=end>>>2;p<((k+n)>>>2);p++,q++){
      const pixel=source[p],a=pixel>>>24;
      if(a===255){words[q]=pixel;continue;}
      if(!a){words[q]=0;continue;}
      const rb=(pixel&0xff00ff)*a+0x800080,green=((pixel>>>8)&255)*a+128;
      words[q]=(((rb+((rb>>>8)&0xff00ff))>>>8)&0xff00ff)|
       ((green+(green>>>8))&0xff00)|(pixel&0xff000000);
     }
    }
    else{
     for(let p=k,q=end;p<k+n;p+=4,q+=4){
      const a=pixels[p+3];
      // Exact round-to-nearest on bytes. 255 is odd so no ties.
      bytes[q]=((pixels[p]*a+127)/255)|0;
      bytes[q+1]=((pixels[p+1]*a+127)/255)|0;
      bytes[q+2]=((pixels[p+2]*a+127)/255)|0;
      bytes[q+3]=a;
     }
    }
   }
   touched.add(key);
  }
  g.texSubImage2D(g.TEXTURE_2D,0,x,b.height-y-h,w,h,g.RGBA,g.UNSIGNED_BYTE,bytes.subarray(0,w*h*4));
 }
 for(const key of touched)b.dirtyConfirmed.delete(key);
 b.presentationPyramid.invalidate(touched);
}
