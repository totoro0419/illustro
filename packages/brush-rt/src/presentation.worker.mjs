import {GpuRenderer} from '@rt/renderer';
import {TILE} from '@rt/model';
import {uploadTilePages,ATLAS_SIZE,replacedCells,coversGroup} from '@rt/presentation-tiles';

// The display worker owns both high-resolution GPU rendering and retained
// 512px document groups. Never create one DOM canvas or transferable bitmap
// for every 128px history tile on the input thread.
let retainedOnly=false,renderer,view,epoch=0,running=false,again=false,version=0,documentWidth=0,documentHeight=0,refreshTimer=null;
let prior=null;
const groups=new Map,metrics={uploads:0,uploadCpuMaxMs:0,renderCpuMaxMs:0,frames:0,displayGroups:0};
const fail=error=>postMessage({type:'fault',error:String(error)});
function refresh(){
 if(refreshTimer!==null)clearTimeout(refreshTimer);
 // Seamless wrapping and reference views cannot use the retained-paper
 // fallback. Refresh those precise images immediately, without the debounce.
 if(view&&(view[12]>.5||view[14]>.5)){refreshTimer=null;void draw();return;}
 refreshTimer=setTimeout(()=>{refreshTimer=null;void draw();},120);
}
async function draw(){
 if(running||!renderer||!view)return;running=true;
 try{do{again=false;const b=renderer.backend,v=Array.from(view),generation=version,contentEpoch=epoch;
  b.setViewTransform(v);b.navigationPresentation=false;
  const started=performance.now(),done=b.presentCurrent(true);metrics.renderCpuMaxMs=Math.max(metrics.renderCpuMaxMs,performance.now()-started);
  // Take ownership of the completed backing before yielding a WebGPU task.
  const bitmap=b.canvas.transferToImageBitmap();try{await done;}catch(error){bitmap.close();throw error;}metrics.frames++;
  postMessage({type:'image',bitmap,view:v,epoch:contentEpoch,version:generation,performance:{...metrics}},[bitmap]);
 }while(again);
 }catch(error){fail(error);}finally{running=false;}
}
function position(t){
 const x=Math.floor(t.x/ATLAS_SIZE)*ATLAS_SIZE,y=Math.floor(t.y/ATLAS_SIZE)*ATLAS_SIZE;
 return {key:x+','+y,x,y};
}
function allocate({key,x,y}){
 const w=Math.min(ATLAS_SIZE,documentWidth-x),h=Math.min(ATLAS_SIZE,documentHeight-y);
 if(w<=0||h<=0)throw Error('Document group outside bounds');
 // Flat groups are pure colour metadata until another edit needs pixels.
 let canvas,context;
 return {key,x,y,w,h,cells:0,
  get canvas(){return canvas??=new OffscreenCanvas(w,h);},
  get context(){
   if(!context){
    context=this.canvas.getContext('2d',{alpha:true});
    if(!context)throw Error('Retained document 2D context unavailable');
    context.imageSmoothingEnabled=false;
   }
   return context;
  }
 };
}
function groupFor(t){
 const p=position(t);
 if(!groups.has(p.key)){groups.set(p.key,allocate(p));metrics.displayGroups=groups.size;}
 return groups.get(p.key);
}
// A flat group is a complete replacement. Keep its colour until
// another edit needs the old backdrop. Both sides of a swap retain it.
function copyGroup(dest,source){
 if(source.flat){
  dest.context.fillStyle=source.flat;
  dest.context.fillRect(0,0,source.w,source.h);
 }else dest.context.drawImage(source.canvas,0,0);
}
function expand(g){
 if(!g.flat)return;
 copyGroup(g,g);
 g.flat=null;
}
function paint(g,{runs,rgb,details}){
 g.cells=-1;
 const flat='rgb('+rgb.join(',')+')';
 // Larger paper may use the 2:1 window sampler for odd edge tiles.
 if(retainedOnly&&documentWidth*documentHeight<=4096*4096&&coversGroup(g,runs,details)){
  g.flat=flat;
  return;
 }
 expand(g);
 g.context.fillStyle=flat;
 for(let i=0;i<runs.length;i+=5){
  const x=runs[i]-g.x,y=runs[i+1]-g.y,w=runs[i+2],h=runs[i+3];
  if(x<g.w&&y<g.h&&x+w>0&&y+h>0)g.context.fillRect(x,y,w,h);
 }
 for(const t of details??[]){
  const dx=t.x-g.x,dy=t.y-g.y;
  if(dx<0||dy<0||dx>=g.w||dy>=g.h)continue;
  g.context.putImageData(new ImageData(new Uint8ClampedArray(t.pixels.buffer),128,128),dx,dy,0,0,t.w,t.h);
 }
}
const snapshot=async g=>({key:g.key,x:g.x,y:g.y,w:g.w,h:g.h,...(g.flat?{flat:g.flat}:{bitmap:await createImageBitmap(g.canvas)})});
let candidate=null,stageNumber=0;
function discard(){
 const old=candidate;candidate=null;
 if(old)void old.ready.then(tiles=>{for(const t of tiles??[])t.bitmap?.close();});
}
function prepareStamp(m){
 discard();
 if(!retainedOnly||version!==m.version||epoch!==m.epoch)return;
 const affected=new Map();
 for(const key of m.keys){
  const [x,y]=key.split(',').map(Number),p=position({x:x*128,y:y*128});
  affected.set(p.key,p);
 }
 if(!affected.size||affected.size>16)return;
 const staged=new Map();
 for(const p of affected.values()){
  const g=allocate(p),base=groups.get(p.key);
  if(base)copyGroup(g,base);
  paint(g,m.overlay);
  staged.set(g.key,g);
 }
 const ready=Promise.allSettled([...staged.values()].map(snapshot)).then(values=>{
  if(values.every(item=>item.status==='fulfilled'))return values.map(item=>item.value);
  for(const item of values)if(item.status==='fulfilled')item.value.bitmap?.close();
  return null;
 });
 const stage=m.stage;
 candidate={stage,version,epoch,staged,ready};
 // An aborted drawing transaction may never send a publication.
 const scheduled=++stageNumber;
 setTimeout(()=>{if(stageNumber===scheduled)discard();},1500);
}
function publish(m,tiles,flags){
 const storage=m.pages.find(p=>p.storage)?.storage;
 const transfers=tiles.filter(t=>t.bitmap).map(t=>t.bitmap);
 if(storage)transfers.push(storage);
 postMessage({type:'document',...flags,tiles,epoch,version,request:m.request,storage},transfers);
}
self.onmessage=({data:m})=>{Promise.resolve().then(async()=>{
 if(m.method==='init'){
  if(retainedOnly){
   if(!m.retainedOnly||renderer||running)throw Error('Cannot reset active display');
   discard();
   if(refreshTimer!==null)clearTimeout(refreshTimer);
   prior=null;view=null;epoch=version=0;refreshTimer=null;again=false;
   for(const g of groups.values())g.canvas.width=g.canvas.height=1;
   groups.clear();
   for(const key of Object.keys(metrics))metrics[key]=0;
  }
  documentWidth=m.documentWidth;documentHeight=m.documentHeight;
  retainedOnly=m.retainedOnly;
  if(retainedOnly){postMessage({type:'ready',stampSupported:true});return;}
  renderer=await GpuRenderer.create(new OffscreenCanvas(m.width,m.height),documentWidth,documentHeight,m.backend,{strokeHandoff:true,tileHistory:false});
  postMessage({type:'ready',info:renderer.info,stampSupported:!!renderer.backend.gl});
 }else if(m.method==='view'){view=m.view;again=true;if(refreshTimer!==null){clearTimeout(refreshTimer);refreshTimer=null;}void draw();}
 else if(m.method==='retirePaper'){
  if(m.version===version)prior=null;
 }
 else if(m.method==='prepareStamp'){
  try{prepareStamp(m);}catch{discard();}
 }
 else if(m.method==='tiles'){
  // Every intervening publication invalidates the staged base. A missing
  // authorization or a staging failure takes the ordinary exact path.
  if(candidate&&m.stage===candidate.stage&&m.retain&&m.pages.length===1&&m.pages[0].overlay&&
     version===candidate.version&&epoch===candidate.epoch&&epoch===m.epoch){
   const {ready,staged}=candidate;candidate=null;
   const tiles=await ready;
   if(tiles){
    prior=new Map();
    for(const [key,g] of staged){prior.set(key,groups.get(key));groups.set(key,g);}
    version=m.version;metrics.displayGroups=groups.size;
    publish(m,tiles,{prepared:true,retain:true});
    return;
   }
  }else discard();
  const started=performance.now(),changed=new Map;
  // One reversible GPU transition. Mirror its exact group identities in the
  // worker and the host; never send the same bitmap back on Undo or Redo.
  if(m.pages[0]?.swap){
   if(!retainedOnly||!prior)throw Error('Missing retained revision');
   for(const [key,previous] of prior){
    prior.set(key,groups.get(key));
    if(previous)groups.set(key,previous);else groups.delete(key);
   }
   epoch=m.epoch;version=m.version;
   if(!m.mirrorSwap)publish(m,[],{swap:true});
   return;
  }
  prior=null;
  if(retainedOnly&&m.retain){
   const affected=new Map();
   for(const page of m.pages)for(const t of page.tiles){
    const {key}=position(t);
    let update=affected.get(key);
    if(!update)affected.set(key,update={t,mask:0,overlay:false});
    if(page.overlay)update.overlay=true;
    else update.mask|=replacedCells(t,documentWidth,documentHeight);
   }
   // Additional solid groups cost only a colour and an origin. Keep the
   // same limit on bitmap payloads as a small history transition.
   const flat=m.pages.length===1&&m.pages[0].overlay;
   const large=flat&&affected.size<=64&&
    [...affected.keys()].filter(k=>groups.has(k)&&!groups.get(k).flat).length<=16&&
    [...affected.values()].filter(({t})=>{
     const p=position(t);
     return !coversGroup({...p,w:Math.min(ATLAS_SIZE,documentWidth-p.x),h:Math.min(ATLAS_SIZE,documentHeight-p.y)},flat.runs,flat.details);
    }).length<=16;
   if(affected.size<=16||large||m.dense&&affected.size<=36){
    prior=new Map();
    for(const [key,{t,mask,overlay}] of affected){
     const old=groups.get(key);
     prior.set(key,old);
     if(old){
      groups.delete(key);
      // Keep the entire old object available for a zero-copy Undo.
      // Avoid drawing it into the new canvas only when nothing can survive.
      if(overlay?(!flat||!coversGroup(old,flat.runs)):(old.cells&~mask)!==0){
       const next=groupFor(t);
       copyGroup(next,old);next.cells=old.cells;
      }
     }
    }
   }
  }
  // Copy only the changed 128px areas into persistent 512px groups.
  // Unchanged pixels survive; clearing each changed rectangle also preserves erasure.
  for(const page of m.pages){
   if(page.overlay){
    for(const t of page.tiles){const g=groupFor(t);changed.set(g.key,g);}
    for(const g of changed.values())paint(g,page.overlay);
    continue;
   }
   for(const t of page.tiles){
   const g=groupFor(t),dx=t.x-g.x,dy=t.y-g.y;
   expand(g);
   g.cells|=replacedCells(t,documentWidth,documentHeight)||-1;
   if(page.storage){
    if(!retainedOnly)throw Error('Packed uploads require a unified display');
    if(t.offset===-1)g.context.clearRect(dx,dy,t.w,t.h);
    else{
     const rgba=new Uint8ClampedArray(page.storage,t.offset,TILE*TILE*4);
     g.context.putImageData(new ImageData(rgba,TILE,TILE),dx,dy,0,0,t.w,t.h);
    }
   }else{
    g.context.clearRect(dx,dy,t.w,t.h);
    g.context.drawImage(page.bitmap,t.sx,t.sy,t.w,t.h,dx,dy,t.w,t.h);
   }
   changed.set(g.key,g);
   }
  }
  if(retainedOnly){
   // Only the drawing worker samples liveTarget. This worker packs changed
   // regions for the DOM without allocating a second document-sized target.
   for(const page of m.pages)page.bitmap?.close();
  }else{uploadTilePages(renderer.backend,m.pages);metrics.uploads+=m.pages.length;}
  const tiles=await Promise.all([...changed.values()].map(snapshot));
  metrics.uploadCpuMaxMs=Math.max(metrics.uploadCpuMaxMs,performance.now()-started);epoch=m.epoch;version=m.version;
  publish(m,tiles,{retain:!!prior,dense:!!(prior&&m.dense)});
  // Ordinary paper already displays the exact retained groups. A view
  // change or special mode still requests the high-resolution viewport.
  if(retainedOnly)return;
  if(m.retainedOnly&&view&&view[12]<.5&&view[14]<.5){
   if(refreshTimer!==null)clearTimeout(refreshTimer);
   refreshTimer=null;
  }else{again=true;refresh();}
 }else if(m.method==='read'){
  const pixels=await renderer.backend.readViewport();postMessage({type:'read',request:m.request,pixels},[pixels.buffer]);
 }else if(m.method==='destroy'){discard();if(refreshTimer!==null)clearTimeout(refreshTimer);for(const g of groups.values())g.canvas.width=g.canvas.height=1;groups.clear();renderer?.destroy();close();}
 else throw Error('Unknown presentation method');
 }).catch(fail);};
