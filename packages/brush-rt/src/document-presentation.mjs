import {viewAffine,toDocument} from '@rt/stroke-overlay';
import {publishDocumentGroupsAtomically} from '@rt/atomic-document-groups';

// One document-space group per 512px region. The drawing/history system still
// works in exact 128px tiles; only the *display* groups tiles together.
// The worker owns composition. The final display copies only changed regions.
export class DocumentPresentation {
 constructor(source,width,height,{mirror=false,compact=false}={}){
  this.source=source;this.tiles=new Map;this.bytes=0;this.peakBytes=0;
  this.view=[width,height,width,height,width,height,1,0,0,0,1,1,0,0,0,0];
  this.element=document.createElement('div');this.element.className='illustro-document-presentation';this.element.setAttribute('aria-hidden','true');
  Object.assign(this.element.style,{position:'absolute',left:source.offsetLeft+'px',top:source.offsetTop+'px',width:width+'px',height:height+'px',transformOrigin:'0 0',pointerEvents:'none',overflow:'hidden',background:'#fff'});source.before(this.element);
  this.mirror=mirror;this.dirty=new Map;
  this.compact=compact&&!mirror&&width*height>2*1024*1024&&width*height<=MAX_PIXELS;
  // These bitmaps are retained for Undo, context restore and view changes.
  // Never filter them independently, including during a two-finger gesture.
  this.groupRoot=document.createElement('div');
  Object.assign(this.groupRoot.style,{position:'absolute',inset:'0',display:'none'});
  // Plane rendering only needs the canvases as bitmap sources. Keeping
  // their owner detached avoids invalidating :has() on the whole editor
  // on every tile exchange, even when a hidden group is swapped on undo.
 }
 // Only the worker which proved the GPU history edge may request a swap.
 // The inverse is display-only. Only proved, dense reversals may
 // exceed the ordinary limit of sixteen bitmap groups.
 swap(){
  if(!this.prior)throw Error('Missing display revision');
  const ready=this.compact&&this.plane&&!this.dirty.size;
  for(const [key,other] of this.prior){
   const here=this.tiles.get(key);
   this.prior.set(key,here);
   this.dirty.set(key,other??here);
   if(here&&other)here.element.replaceWith(other.element);
   else if(here){here.element.remove();this.bytes-=here.element.width*here.element.height*4;}
   else if(other){this.groupRoot.append(other.element);this.bytes+=other.element.width*other.element.height*4;}
   if(other)this.tiles.set(key,other);else this.tiles.delete(key);
  }
  if(ready&&this.alternate&&(this.densePair||this.plane.canvas.width*this.plane.canvas.height<=1024*1024)&&
     !this.alternate.context.isContextLost?.()){
   const shown=this.plane,next=this.alternate;
   this.alternate=shown;this.plane=next;
   this.element.style.background=next.color;
   shown.canvas.style.opacity='0';next.canvas.style.opacity='1';
   this.dirty.clear();
  }else if(!ready)this.releaseAlternate();
  else this.keepForSwap();
  return true;
 }
 keepForSwap(){
  const old=this.plane;
  this.releaseAlternate();
  // Small strokes only keep tight crops. The dense path is opt-in,
  // pixel bounded, and released on the next edit or idle timeout.
  if(!this.compact||!old||!this.densePair&&old.canvas.width*old.canvas.height>1024*1024)return;
  if(this.densePair)old.canvas.style.willChange='opacity';
  old.canvas.style.opacity='0';
  this.alternate=old;this.plane=null;
 }
 releaseAlternate(){
  const spare=this.alternate;if(!spare)return;
  this.alternate=null;
  spare.canvas.oncontextlost=null;spare.canvas.remove();spare.canvas.width=spare.canvas.height=1;
 }
 retirePaper(){
  if(!this.densePair)return;
  this.densePair=false;this.prior=null;
  this.releaseAlternate();
  if(this.plane&&this.plane.canvas.width*this.plane.canvas.height>1024*1024)
   this.plane.canvas.style.willChange='';
 }
 apply(groups,background='transparent'){
  this.retirePaper();this.releaseAlternate();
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
   // A single-group update reuses its canvas. Gallery downsampling must see
   // this change too. Atomic replacements already have a new group identity.
   group.paintSerial=(group.paintSerial??0)+1;
   this.dirty.set(data.key,group);
  }
 }
 // Even a first batch can span multiple tasks. Keep it detached while a
 // gesture or a preview retirement may ask for a fresh display.
 async applyCooperatively(groups,isCurrent,retain=false,dense=false){
  this.prior=null;
  if(!retain&&groups.length<=1&&!groups[0]?.flat){
   if(isCurrent&&!isCurrent()){for(const group of groups)group.bitmap?.close?.();return false;}
   this.apply(groups);return true;
  }
  const applied=await publishDocumentGroupsAtomically(this,groups,isCurrent,retain,dense);
  if(applied){
   if(this.densePair&&!dense&&this.plane&&this.plane.canvas.width*this.plane.canvas.height>1024*1024)
    this.plane.canvas.style.willChange='';
   this.densePair=!!(dense&&this.prior&&this.view[4]*this.view[5]<=9*1024*1024);
   if(this.densePair&&this.plane&&!this.plane.context.isContextLost?.())this.keepForSwap();
   else this.releaseAlternate();
  }
  return applied;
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
   this.releasePlane();this.releaseAlternate();this.element.style.background='#fff';
   this.bounds=null;this.windowed=false;this.dirty.clear();return;
  }
  // A cropped texture can shift nearest-neighbour rounding by one pixel
  // at a fractional, rotated origin. Match the full paper in pixel mode.
  const nearest=this.compact&&view[13]>.5;
  if(this.plane&&this.plane.nearest!==nearest)this.releaseAlternate();
  if(!this.dirty.size&&this.plane&&!this.windowed&&this.plane.nearest===nearest)return;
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
  const rect=this.windowed?paperWindow(view,this.plane):this.compact&&!nearest?
   compactPaper(width,height,this.tiles,this.plane):{...b,step:1};
  if(!rect)return;
  const {x,y,r,b:bottom,step}=rect;
  const old=this.plane;
  const color=rect.color??'#fff';
  const rebuild=!old||old.nearest!==nearest||old.x!==x||old.y!==y||old.r!==r||old.b!==bottom||old.step!==step;
  if(!rebuild&&!this.dirty.size)return;
  try{
   const canvas=rebuild?document.createElement('canvas'):old.canvas;
   if(rebuild){
    canvas.width=Math.ceil((r-x)/step);canvas.height=Math.ceil((bottom-y)/step);
    Object.assign(canvas.style,{position:'absolute',left:x+'px',top:y+'px',
     width:canvas.width*step+'px',height:canvas.height*step+'px',imageRendering:'inherit',
     background:'transparent',pointerEvents:'none'});
    if(this.compact&&(this.densePair||canvas.width*canvas.height<=1024*1024))canvas.style.willChange='opacity';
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
    this.plane={...rect,canvas,context,color,nearest};
    canvas.oncontextlost=()=>{
     if(this.plane?.canvas===canvas)this.fallback();
     else if(this.alternate?.canvas===canvas)this.releaseAlternate();
    };
    this.element.append(canvas);
    if(this.groupRoot.style.display!=='none'){
     this.groupRoot.style.display='none';this.groupRoot.remove();
    }
   }
   if(this.compact){
    this.plane.color=color;
    this.element.style.background=color;
    canvas.style.background=color==='#fff'?'transparent':'#fff';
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
 fallback(){
  this.releasePlane();this.releaseAlternate();this.element.style.background='#fff';
  if(this.groupRoot.style.display!=='block'){
   this.groupRoot.style.display='block';this.element.append(this.groupRoot);
  }
 }
 destroy(){
  this.releasePlane();this.releaseAlternate();this.prior=null;this.dirty.clear();
  for(const group of this.tiles.values())group.element.width=group.element.height=1;
  this.tiles.clear();this.element.remove();this.bytes=0;
 }
}

// At most 64 MiB of contiguous display pixels even on an 8192px square.
// When the visible extent fits, keep native resolution and a pan margin.
// A distant overview uses integer-aligned 2:1 filter blocks, never rounded
// CSS tile rectangles. Source tiles, saved artwork and history stay exact.
const MAX_PIXELS=4096*4096;
// Trim only a proven constant exterior. The entire non-flat interior is
// filtered as ONE native-resolution texture with a guard band. Origins and
// guard widths are integral multiples of 64, including fractional zoom.
// This changes no artwork pixels and never uses the crop as an input tile.
export function compactPaper(width,height,tiles,old){
 const full={x:0,y:0,r:width,b:height,step:1,color:'#fff'};
 if(tiles.size>128)return full;
 const colors=new Map();
 let area=0,dominant=0,color='#fff';
 for(const t of tiles.values()){
  const w=t.element.width,h=t.element.height;
  if(t.x%512||t.y%512||w!==Math.min(512,width-t.x)||h!==Math.min(512,height-t.y))return full;
  area+=w*h;
  if(t.flat){
   const count=(colors.get(t.flat)??0)+w*h;colors.set(t.flat,count);
   if(count>dominant){dominant=count;color=t.flat;}
  }
 }
 if(area!==width*height||dominant<width*height/2)color='#fff';
 let x=width,y=height,r=0,b=0;
 for(const t of tiles.values()){
  if(t.flat===color)continue;
  x=Math.min(x,t.x);y=Math.min(y,t.y);
  r=Math.max(r,t.x+t.element.width);b=Math.max(b,t.y+t.element.height);
 }
 if(!r)return {x:0,y:0,r:1,b:1,step:1,color};
 const pad=64;
 x=Math.max(0,x-pad);y=Math.max(0,y-pad);
 r=Math.min(width,r+pad);b=Math.min(height,b+pad);
 if((r-x)*(b-y)>width*height*.65)return full;
 if(old&&old.x<=x&&old.y<=y&&old.r>=r&&old.b>=b&&(old.r-old.x)*(old.b-old.y)<=2*(r-x)*(b-y))
  return {x:old.x,y:old.y,r:old.r,b:old.b,step:1,color};
 return {x,y,r,b,step:1,color};
}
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
