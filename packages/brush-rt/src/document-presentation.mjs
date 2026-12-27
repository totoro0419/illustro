import {viewAffine,toDocument} from '@rt/stroke-overlay';
import {publishDocumentGroupsAtomically} from '@rt/atomic-document-groups';

// One document-space group per 512px region. The drawing/history system still
// works in exact 128px tiles; only the *display* groups tiles together.
// All bitmap painting happens in the display worker, never in this input thread.
export class DocumentPresentation {
 constructor(source,width,height,{mirror=false}={}){
  this.source=source;this.tiles=new Map;this.bytes=0;this.peakBytes=0;
  this.view=[width,height,width,height,width,height,1,0,0,0,1,1,0,0,0,0];
  this.element=document.createElement('div');this.element.className='illustro-document-presentation';this.element.setAttribute('aria-hidden','true');
  Object.assign(this.element.style,{position:'absolute',left:source.offsetLeft+'px',top:source.offsetTop+'px',width:width+'px',height:height+'px',transformOrigin:'0 0',pointerEvents:'none',overflow:'hidden',background:'#fff'});source.before(this.element);
  // The paper and temporary stroke mirrors must stay outside the compositing
  // group. Only disjoint, retained document tiles share pixel coverage.
  this.groupRoot=this.element;this.joined=false;
  if(!mirror&&(width>512||height>512)){
   this.groupRoot=document.createElement('div');
   Object.assign(this.groupRoot.style,{position:'absolute',inset:'0'});
   this.element.append(this.groupRoot);
  }
 }
 // Only the worker which proved the GPU history edge may request a swap.
 // The previous set is bounded to 16 groups and never used as source artwork.
 swap(){
  if(!this.prior)throw Error('Missing display revision');
  for(const [key,other] of this.prior){
   const here=this.tiles.get(key);
   this.prior.set(key,here);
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
    Object.assign(element.style,{position:'absolute',left:data.x+'px',top:data.y+'px',width:data.w+'px',height:data.h+'px',pointerEvents:'none',background,imageRendering:'inherit',mixBlendMode:'var(--illustro-tile-blend, normal)'});
    element.width=data.w;element.height=data.h;group={element,context};
    this.groupRoot.append(element);this.tiles.set(data.key,group);this.bytes+=data.w*data.h*4;this.peakBytes=Math.max(this.peakBytes,this.bytes);
   }
   if(group.element.width!==data.bitmap.width||group.element.height!==data.bitmap.height){data.bitmap.close();throw Error('Document group size changed');}
   group.context.transferFromImageBitmap(data.bitmap);
  }
 }
 // For a newly opened canvas there are no OLD image tiles to protect.
 // Fill this first scene directly, without duplicating all display canvases.
 // This also preserves the earlier low-allocation startup path.
 async applyCooperatively(groups,isCurrent,retain=false){
  this.prior=null;
  if(retain)return publishDocumentGroupsAtomically(this,groups,isCurrent,true);
  if(groups.length<=1){
   if(isCurrent&&!isCurrent()){for(const group of groups)group.bitmap?.close?.();return false;}
   this.apply(groups);return true;
  }
  if(this.tiles.size===0){
   let consumed=0,lastYield=performance.now();
   try{
    for(;consumed<groups.length;consumed++){
     if(isCurrent&&!isCurrent())return false;
     this.apply([groups[consumed]]);
     if(consumed+1<groups.length&&performance.now()-lastYield>=8){
      await new Promise(resolve=>setTimeout(resolve,0));
      lastYield=performance.now();
     }
    }
    return true;
   }finally{
    // A stale packet may be superseded while its next group has not been
    // installed. Close only unconsumed transfers.
    for(let i=consumed;i<groups.length;i++)groups[i]?.bitmap?.close?.();
   }
  }
  // History and other changes to a displayed document stay atomic. Each
  // replacement is prepared offscreen and the full set is swapped at once.
  return publishDocumentGroupsAtomically(this,groups,isCurrent);
 }
 // At fractional zoom two edge samples cover complementary fractions of a
 // screen pixel. Source-over would reveal white between them. Add only these
 // coverages in a transparent group, then composite once over the paper.
 setJoined(joined){
  if(this.groupRoot===this.element||joined===this.joined)return;
  this.joined=joined;
  this.groupRoot.style.isolation=joined?'isolate':'auto';
  this.groupRoot.style.setProperty('--illustro-tile-blend',joined?'plus-lighter':'normal');
 }
 update(view,navigating=false){
  if(!view)return;
  const hidden=view[12]>.5||view[14]>.5,pixelated=view[13]>.5;
  const matrix=viewAffine(this.view,view);
  if(this.detailSource)this.scheduleDetail(hidden||navigating?null:view);
  this.element.style.display=hidden?'none':'block';
  this.element.style.imageRendering=pixelated?'pixelated':'auto';
  this.element.style.transform='matrix('+matrix.join(',')+')';
  // A rotated edge does not reliably have complementary coverage. Gestures
  // also rotate the outer scene independently of this local transform.
  this.setJoined(!navigating&&!hidden&&!pixelated&&this.tiles.size>1&&
   Math.abs(matrix[1])+Math.abs(matrix[2])<1e-8);
 }
 // Keep independent groups throughout gestures. When the view settles,
 // ask the display worker for one bounded, 1:1 crop before CSS rotation.
 // Different groups no longer anti-alias against the paper at internal edges.
 clearDetail(){
  if(!this.detail)return;
  clearTimeout(this.detail.timer);
  if(this.detail.canvas){
   this.groupRoot.style.visibility='';
   this.detail.canvas.remove();
   this.detail.canvas.width=this.detail.canvas.height=1;
  }
  this.detail=null;
 }
 currentCrop(){
  const d=this.detail;
  if(!d?.canvas)return;
  const {x,y,w,h,request}=d;
  return {x,y,w,h,request};
 }
 // Called in the same task as the group swap, before overlay retirement.
 // A pan, rotation or work switch invalidates the old request.
 refreshCrop(bitmap,request,epoch,version){
  const d=this.detail;
  if(!d?.canvas||d.request!==request||bitmap.width!==d.w||bitmap.height!==d.h){
   bitmap.close();return;
  }
  try{
   d.context.transferFromImageBitmap(bitmap);
   d.key=[epoch,version,d.x,d.y,d.w,d.h].join(':');
  }catch{bitmap.close();}
 }
 scheduleDetail(view){
  const rect=view&&this.tiles.size>1&&detailBounds(view);
  if(!rect){this.clearDetail();return;}
  const {epoch,version,workNumber,send}=this.detailSource();
  const {x,y,w,h}=rect;
  const key=[epoch,version,x,y,w,h].join(':');
  if(this.detail?.key===key)return;
  this.clearDetail();
  const request=this.detailRequest=(this.detailRequest??0)+1;
  const timer=setTimeout(()=>send({method:'detail',...rect,workNumber,request,epoch,version}),85);
  this.detail={key,request,timer,x,y,w,h};
 }
 acceptDetail(message){
  const {bitmap,request,epoch,version,workNumber}=message;
  const d=this.detail,source=this.detailSource?.();
  if(!d||!source||d.request!==request||source.epoch!==epoch||source.version!==version||
     source.workNumber!==workNumber||bitmap.width!==d.w||bitmap.height!==d.h||d.canvas){
   bitmap.close();return;
  }
  const canvas=document.createElement('canvas');
  canvas.width=d.w;canvas.height=d.h;
  Object.assign(canvas.style,{position:'absolute',left:d.x+'px',top:d.y+'px',
    width:d.w+'px',height:d.h+'px',imageRendering:'inherit',pointerEvents:'none'});
  const context=canvas.getContext('bitmaprenderer');
  if(!context){bitmap.close();return;}
  try{context.transferFromImageBitmap(bitmap);}catch{bitmap.close();return;}
  this.element.append(canvas);d.canvas=canvas;d.context=context;
  this.groupRoot.style.visibility='hidden';
 }
 destroy(){this.clearDetail();this.prior=null;for(const group of this.tiles.values())group.element.width=group.element.height=1;this.tiles.clear();this.element.remove();this.bytes=0;}
}

// Document pixels, independent of device pixel ratio. Include filter taps
// outside the visible area. Never allocate a whole large document to zoom it.
export function detailBounds(view){
 if(view[6]<2&&Math.abs(Math.sin(view[7]))<1e-6)return null;
 const points=[[0,0],[view[2],0],[0,view[3]],[view[2],view[3]]].map(([x,y])=>toDocument(view,x,y));
 const xs=points.map(p=>p.x),ys=points.map(p=>p.y);
 const x=Math.max(0,Math.floor(Math.min(...xs))-2),y=Math.max(0,Math.floor(Math.min(...ys))-2);
 const right=Math.min(view[4],Math.ceil(Math.max(...xs))+2),bottom=Math.min(view[5],Math.ceil(Math.max(...ys))+2);
 const w=right-x,h=bottom-y;
 if(!(w>0&&h>0&&w*h<=1024*1024&&w<=2048&&h<=2048))return null;
 if((x>>9)===((right-1)>>9)&&(y>>9)===((bottom-1)>>9))return null;
 return {x,y,w,h};
}
