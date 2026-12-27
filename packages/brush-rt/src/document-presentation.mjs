import {viewAffine,toDocument} from '@rt/stroke-overlay';
import {publishDocumentGroupsAtomically} from '@rt/atomic-document-groups';

// One document-space group per 512px region. The drawing/history system still
// works in exact 128px tiles; only the *display* groups tiles together.
// The worker owns composition. The final display copies only changed regions.
export class DocumentPresentation {
 constructor(source,width,height,{mirror=false}={}){
  this.source=source;this.tiles=new Map;this.bytes=0;this.peakBytes=0;
  this.view=[width,height,width,height,width,height,1,0,0,0,1,1,0,0,0,0];
  this.element=document.createElement('div');this.element.className='illustro-document-presentation';this.element.setAttribute('aria-hidden','true');
  Object.assign(this.element.style,{position:'absolute',left:source.offsetLeft+'px',top:source.offsetTop+'px',width:width+'px',height:height+'px',transformOrigin:'0 0',pointerEvents:'none',overflow:'hidden',background:'#fff'});source.before(this.element);
  this.mirror=mirror;this.dirty=new Map;
  // These bitmaps are retained for Undo, context restore and view changes.
  // Never filter them independently, including during a two-finger gesture.
  this.groupRoot=document.createElement('div');
  Object.assign(this.groupRoot.style,{position:'absolute',inset:'0',display:'none'});
  this.element.append(this.groupRoot);
 }
 // Only the worker which proved the GPU history edge may request a swap.
 // The previous set is bounded by bitmap count and never used as source artwork.
 swap(){
  if(!this.prior)throw Error('Missing display revision');
  for(const [key,other] of this.prior){
   const here=this.tiles.get(key);
   this.prior.set(key,here);
   this.dirty.set(key,other??here);
   if(here&&other)here.element.replaceWith(other.element);
   else if(here){here.element.remove();this.bytes-=here.element.width*here.element.height*4;}
   else if(other){this.groupRoot.append(other.element);this.bytes+=other.element.width*other.element.height*4;}
   if(other)this.tiles.set(key,other);else this.tiles.delete(key);
  }
  return true;
 }
 apply(groups,background='transparent'){
  for(const data of groups){let group=this.tiles.get(data.key);if(!group){
    const element=document.createElement('canvas'),context=element.getContext('bitmaprenderer');
    if(!context){data.bitmap.close();throw Error('Document group presentation unavailable');}
    Object.assign(element.style,{position:'absolute',left:data.x+'px',top:data.y+'px',width:data.w+'px',height:data.h+'px',pointerEvents:'none',background,imageRendering:'inherit'});
    element.width=data.w;element.height=data.h;group={element,context,x:data.x,y:data.y};
    this.groupRoot.append(element);this.tiles.set(data.key,group);this.bytes+=data.w*data.h*4;this.peakBytes=Math.max(this.peakBytes,this.bytes);
   }
   if(group.element.width!==data.bitmap.width||group.element.height!==data.bitmap.height){data.bitmap.close();throw Error('Document group size changed');}
   if(group.flat){
    group.context??=group.element.getContext('bitmaprenderer');
    if(!group.context){data.bitmap.close();throw Error('Document group presentation unavailable');}
    group.element.style.background='transparent';group.flat=null;
   }
   group.context.transferFromImageBitmap(data.bitmap);
   this.dirty.set(data.key,group);
  }
 }
 // Even a first batch can span multiple tasks. Keep it detached while a
 // gesture or a preview retirement may ask for a fresh display.
 async applyCooperatively(groups,isCurrent,retain=false){
  this.prior=null;
  if(!retain&&groups.length<=1&&!groups[0]?.flat){
   if(isCurrent&&!isCurrent()){for(const group of groups)group.bitmap?.close?.();return false;}
   this.apply(groups);return true;
  }
  return publishDocumentGroupsAtomically(this,groups,isCurrent,retain);
 }
 update(view,navigating=false){
  if(!view)return;
  const hidden=view[12]>.5||view[14]>.5;
  const matrix=viewAffine(this.view,view);
  this.element.style.display=hidden?'none':'block';
  this.element.style.imageRendering=view[13]>.5?'pixelated':'auto';
  this.element.style.transform='matrix('+matrix.join(',')+')';
  if(!navigating)this.liveView=null;
  if(!hidden)this.present(this.liveView??view);
 }
 moveView(view){
  this.liveView=view;
  // A normal gesture changes only the parent transform. Exceptionally
  // large surfaces may pan outside their bounded source window.
  if(this.windowed)this.present(view);
 }
 present(view){
  if(!this.tiles.size){
   this.releasePlane();this.bounds=null;this.windowed=false;this.dirty.clear();return;
  }
  if(!this.dirty.size&&this.plane&&!this.windowed)return;
  // Keep the paper's sampling origin and texture dimensions independent of
  // the stroke bounds. Resizing when a distant group arrives changes the
  // browser's minification of pre-existing lines. Allocate only after ink.
  const width=this.view[4],height=this.view[5];
  const b=this.bounds??=(this.mirror?{x:width,y:height,r:0,b:0}:{x:0,y:0,r:width,b:height});
  // A short-lived eraser mirror only owns a sparse patch. Pad in aligned
  // blocks so its outer pixels remain transparent when magnified.
  if(this.mirror)for(const {x,y,element} of this.dirty.values()){
   b.x=Math.min(b.x,Math.max(0,x-32));b.y=Math.min(b.y,Math.max(0,y-32));
   b.r=Math.max(b.r,Math.min(width,x+element.width+32));
   b.b=Math.max(b.b,Math.min(height,y+element.height+32));
  }
  this.windowed=(b.r-b.x)*(b.b-b.y)>MAX_PIXELS;
  const rect=this.windowed?paperWindow(view,this.plane):{...b,step:1};
  if(!rect)return;
  const {x,y,r,b:bottom,step}=rect;
  const old=this.plane;
  const rebuild=!old||old.x!==x||old.y!==y||old.r!==r||old.b!==bottom||old.step!==step;
  if(!rebuild&&!this.dirty.size)return;
  try{
   const canvas=rebuild?document.createElement('canvas'):old.canvas;
   if(rebuild){
    canvas.width=Math.ceil((r-x)/step);canvas.height=Math.ceil((bottom-y)/step);
    Object.assign(canvas.style,{position:'absolute',left:x+'px',top:y+'px',
     width:canvas.width*step+'px',height:canvas.height*step+'px',imageRendering:'inherit',
     background:'transparent',pointerEvents:'none'});
   }
   const context=rebuild?canvas.getContext('2d',{alpha:true}):old.context;
   if(!context||context.isContextLost?.())throw Error('Paper surface unavailable');
   context.imageSmoothingEnabled=step>1;
   // Integer copies, with no transformation or blending across tile edges.
   // Erasures and the absent side of a history swap must clear old pixels.
   for(const [key,t] of rebuild?this.tiles:this.dirty){
    const left=(t.x-x)/step,top=(t.y-y)/step;
    const w=t.element.width/step,h=t.element.height/step;
    if(left>=canvas.width||top>=canvas.height||left+w<=0||top+h<=0)continue;
    if(t.flat&&this.tiles.has(key)){
     context.fillStyle=t.flat;
     context.fillRect(left,top,w,h);
     continue;
    }
    if(!rebuild)context.clearRect(left,top,Math.ceil(w),Math.ceil(h));
    if(!this.tiles.has(key))continue;
    if(this.mirror){context.fillStyle='#fff';context.fillRect(left,top,w,h);}
    context.drawImage(t.element,left,top,w,h);
   }
   if(rebuild){
    this.releasePlane();
    this.plane={...rect,canvas,context};
    canvas.oncontextlost=()=>{if(this.plane?.canvas===canvas)this.fallback();};
    this.element.append(canvas);
    this.groupRoot.style.display='none';
   }
   this.dirty.clear();
  }catch{
   // Even if a device refuses a large canvas, preserve the exact current
   // revision. Retry on the next update, using the retained originals.
   this.fallback();
  }
 }
 releasePlane(){
  const canvas=this.plane?.canvas;
  if(!canvas)return;
  canvas.oncontextlost=null;canvas.remove();canvas.width=canvas.height=1;
  this.plane=null;
 }
 fallback(){this.releasePlane();this.groupRoot.style.display='block';}
 destroy(){
  this.releasePlane();this.prior=null;this.dirty.clear();
  for(const group of this.tiles.values())group.element.width=group.element.height=1;
  this.tiles.clear();this.element.remove();this.bytes=0;
 }
}

// At most 64 MiB of contiguous display pixels even on an 8192px square.
// When the visible extent fits, keep native resolution and a pan margin.
// A distant overview uses integer-aligned 2:1 filter blocks, never rounded
// CSS tile rectangles. Source tiles, saved artwork and history stay exact.
const MAX_PIXELS=4096*4096;
export function paperWindow(view,old){
 const corners=[[0,0],[view[2],0],[0,view[3]],[view[2],view[3]]].map(([x,y])=>toDocument(view,x,y));
 const xs=corners.map(p=>p.x),ys=corners.map(p=>p.y);
 const width=view[4],height=view[5];
 const x=Math.max(0,Math.floor(Math.min(...xs))-4),y=Math.max(0,Math.floor(Math.min(...ys))-4);
 const r=Math.min(width,Math.ceil(Math.max(...xs))+4),b=Math.min(height,Math.ceil(Math.max(...ys))+4);
 if(x>=r||y>=b)return null;
 const step=(r-x)*(b-y)>MAX_PIXELS?2:1;
 if(old&&old.step===step&&x>=old.x&&y>=old.y&&r<=old.r&&b<=old.b)return old;
 if(step===2)return {x:0,y:0,r:width,b:height,step};
 for(const pad of [512,256,128,64,0]){
  const rect={x:Math.max(0,x-pad),y:Math.max(0,y-pad),r:Math.min(width,r+pad),b:Math.min(height,b+pad),step};
  if((rect.r-rect.x)*(rect.b-rect.y)<=MAX_PIXELS)return rect;
 }
}
