import {viewAffine} from '@rt/stroke-overlay';
import {DocumentPresentation} from '@rt/document-presentation';
import {ViewportScene} from '@rt/viewport-scene';
import {transferReplayCommands} from '@rt/renderer';
import {validateRecord} from '@rt/model';


// Window-side port: no brush reconstruction, pixel evaluation or GPU commands.
// One current view transforms all immutable pictures, including old pictures
// arriving after a more recent pan/zoom/rotation. Worker messages never own it.
// A single immediate handoff per canvas. The DOM, requests, stroke port,
// presentation and selection are always new, even for equal-size works.
const handoffs=new WeakMap();
let workNumber=0;
export class DrawingHost {
 static async create(canvas,width,height,backend,options,workerUrl,canonicalUrl,diagnostics=false,presentationUrl,abortSignal=null,takePrimed=null){
  if(abortSignal?.aborted)throw Error('Cancelled canvas initialization');
  const prior=handoffs.get(canvas);
  if(prior){clearTimeout(prior.timer);handoffs.delete(canvas);}
  const reuse=prior?.backend===backend&&prior?.url===workerUrl;
  if(prior&&!reuse)prior.worker.terminate();
  const retained=reuse&&prior.presentationUrl===presentationUrl?prior.presentation:null;
  if(!retained)prior?.presentation?.terminate();
  const host=new DrawingHost(canvas,workerUrl,presentationUrl,reuse?prior.worker:takePrimed?.(workerUrl,backend));
  host.diagnostics=diagnostics;host.presentationUrl=presentationUrl;host.requestedBackend=backend;host.workerUrl=workerUrl;host.documentPresentation=new DocumentPresentation(canvas,width,height,{compact:true});host.documentVersion=0;
  // Download and evaluate the display module alongside the GPU worker. Its
  // init message still depends on the actual selected renderer.
  const abort=()=>{host.presentationReject(Error('Canvas preparation cancelled'));host.destroy();};
  host.presentationReady.catch(()=>{});
  abortSignal?.addEventListener('abort',abort,{once:true});
  const expiry=setTimeout(abort,18000);
  let parallelDisplay=false;
  try{
   const mode=new URLSearchParams(location.search).get('engine'),unified=mode!=='split';
   // A retained-only worker has no device and no unfinished tile replies
   // at handoff. Drop its old canvases while the painter changes document.
   const prepareDisplay=(worker,retainedOnly)=>{
    const start=performance.now();
    host.presentation=worker;
    worker.onmessage=host.receiveDisplay;
    worker.onerror=e=>{host.presentationReject(Error(e.message));host.fault(e.message);};
    worker.postMessage({method:'init',width:canvas.width,height:canvas.height,documentWidth:width,documentHeight:height,backend,retainedOnly});
    return host.presentationReady.then(()=>{
     if(diagnostics)performance.measure('illustro-canvas:display-worker',{start});
    });
   };
   if(!retained&&mode!=='direct'){
    const warmed=host.worker.earlyDisplay;
    delete host.worker.earlyDisplay;
    if(warmed&&host.worker.displayUrl!==presentationUrl)warmed.terminate();
    const early=warmed&&host.worker.displayUrl===presentationUrl?warmed:new Worker(presentationUrl,{type:'module'});
    host.usedEarlyDisplay=early===warmed;
    early.onerror=e=>host.presentationReject(Error(e.message));
    host.presentation=early;
   }
   const ready=host.call('init',{workNumber:host.workNumber,reuse,parkKey:prior?.parkKey,width:canvas.width,height:canvas.height,documentWidth:width,documentHeight:height,backend,options,canonicalUrl,diagnostics,timeOrigin:performance.timeOrigin,unified,directGroups:mode==='direct'});
   // A primed WebGL worker has already reported the actual device.
   // The unified display needs no device of its own, so load its empty
   // tile map in parallel with stroke/session initialization.
   parallelDisplay=!!(!reuse&&unified&&host.presentation&&host.worker.primedWebGL);
   const display=retained||(parallelDisplay?host.presentation:null);
   const state=display?(await Promise.all([ready,prepareDisplay(display,true)]))[0]:await ready;
   if(diagnostics)performance.mark(reuse?'illustro-canvas:device-reused':'illustro-canvas:device-created');
   host.unified=state.info.unified;
   if(host.unified)host.display.backend.readViewport=()=>host.call('readViewport');
   if(display&&(!host.unified||state.info.directGroups))throw Error('Presentation mode changed');
   if(state.info.directGroups){
    host.stampSupported=true;
    host.presentationResolve();
   }else if(!display)await prepareDisplay(host.presentation??new Worker(presentationUrl,{type:'module'}),host.unified);
   if(abortSignal?.aborted||host.disposed)throw Error('Cancelled canvas initialization');
   host.update(state);return host;
  }catch(error){
   if(diagnostics&&reuse)performance.mark('illustro-canvas:device-retry',{detail:String(error)});
   host.destroy();
   // A device loss or an outstanding old read prevents reuse. Never
   // substitute a partially reset document or skip backend selection.
   if((reuse||parallelDisplay||host.usedEarlyDisplay)&&!abortSignal?.aborted)return DrawingHost.create(canvas,width,height,backend,options,workerUrl,canonicalUrl,diagnostics,presentationUrl,abortSignal);
   throw error;
  }
  finally{clearTimeout(expiry);abortSignal?.removeEventListener('abort',abort);}
 }
 constructor(canvas,url,presentationUrl,worker=null){this.remote=true;this.workNumber=++workNumber;
  // Split retained document uploads into browser tasks in the real editor.
  // The temporary stroke stays visible until all exact tiles are installed.
  // This must not be gated on a QA URL: real touch inputs need CPU time while
  // the previous stroke is still waiting for formal GPU presentation.
  this.inputFirstProbe=true;
  this.pendingDocumentInstall=Promise.resolve();
  this.preferRetainedDocument=false;
  this.canvas=canvas;this.context=canvas.getContext('bitmaprenderer');if(!this.context)throw Error('ImageBitmap presentation unavailable');this.uploadSamples=[];this.viewportScene=new ViewportScene(canvas);
  this.presentation=null;this.presentationRequests=new Map;this.presentationRequestId=0;this.presentationVersion=0;this.preciseWaiters=[];this.uncoveredVersion=0;this.pendingCoverage=new Map;this.pendingRetirements=new Map;
  this.display={backend:{readViewport:()=>new Promise((resolve,reject)=>{const request=++this.presentationRequestId;this.presentationRequests.set(request,{resolve,reject,read:true});this.presentation.postMessage({method:'read',request});})}};
  this.presentationReady=new Promise((resolve,reject)=>{this.presentationResolve=resolve;this.presentationReject=reject;});
  this.receiveDisplay=({data:m})=>{
   if(this.disposed){m.bitmap?.close();for(const t of m.tiles??[])t.bitmap?.close();return;}
   if(m.type==='ready'){this.stampSupported=!!m.stampSupported;this.presentationResolve();return;}
   if(m.type==='fault'){this.presentationReject(Error(m.error));this.fault(m.error);return;}
   if(m.type==='document'){
    if(m.storage&&this.session&&typeof WeakRef==='function')this.session.rasterSpare=new WeakRef(m.storage);
    const accepted=m.epoch===this.epoch&&m.version>=this.documentVersion;
    const complete=(applied=accepted)=>{
     const current=applied&&!this.disposed&&m.epoch===this.epoch&&m.version>=this.documentVersion;
     if(current){
      this.documentVersion=m.version;
      if(m.version>this.mirrorAfter)this.clearMirror();
      const coverage=this.pendingCoverage.get(m.version);
      if(!coverage?.covered)this.uncoveredVersion=Math.max(this.uncoveredVersion,m.version);
      this.pendingCoverage.delete(m.version);
      this.documentPresentation.update(this.viewportScene.baseView??this.backend.viewTransform,this.viewportScene.active);
      if((coverage?.covered||this.inputFirstProbe)&&this.backend.viewTransform?.[12]<.5&&this.backend.viewTransform?.[14]<.5){
       // Exact retained tiles and their translucent CPU strokes swap together.
       // During incremental installation the preview would double-paint.
       this.preferRetainedDocument=true;
       this.retireOverlays(m.version);
      }
      this.syncVisibility();
     }
     const request=this.presentationRequests.get(m.request);
     this.presentationRequests.delete(m.request);
     request?.resolve({accepted:current});
    };
    if(!accepted){for(const t of m.tiles)t.bitmap?.close();complete();return;}
    if(m.swap){this.documentPresentation.swap();complete();return;}
    if(m.retain||m.tiles.some(t=>t.flat)||this.inputFirstProbe&&!this.pendingCoverage.get(m.version)?.covered){
     // Avoid a long sequence of bitmap uploads on the touch event thread.
     // Each group is exact. ACK only after all groups are installed.
     this.pendingDocumentInstall=this.pendingDocumentInstall.then(async()=>{
      if(this.disposed||m.epoch!==this.epoch){
       for(const t of m.tiles)t.bitmap?.close();
       const request=this.presentationRequests.get(m.request);
       this.presentationRequests.delete(m.request);request?.resolve({accepted:false});
       return;
      }
      const applied=await this.documentPresentation.applyCooperatively(m.tiles,()=>!this.disposed&&m.epoch===this.epoch&&m.version>=this.documentVersion,m.retain,m.dense);
      complete(applied);
     }).catch(error=>{
      const request=this.presentationRequests.get(m.request);
      this.presentationRequests.delete(m.request);request?.reject(error);
      this.fault(String(error));
     });
     return;
    }
    this.documentPresentation.apply(m.tiles);complete();return;
   }
   if(m.type==='read'){const r=this.presentationRequests.get(m.request);this.presentationRequests.delete(m.request);r?.resolve(m.pixels);return;}
   if(m.type==='image'){this.presentationMetrics=m.performance;
    if(this.inputFirstProbe&&!this.viewportScene.active&&m.view?.[12]<.5&&m.view?.[14]<.5){
     // A complete retained document is an accurate ordinary-paper picture.
     // Prefer it to uploading a second full GPU bitmap to the main thread.
     void this.pendingDocumentInstall.then(()=>{
      if(this.disposed){m.bitmap.close();return;}
      const stillValid=m.epoch===this.epoch&&m.version>=this.presentationVersion&&m.version>=this.documentVersion;
      if(!stillValid){m.bitmap.close();return;}
      const retainedReady=m.version<=this.documentVersion&&this.documentPresentation.tiles.size>0;
      if(retainedReady){m.bitmap.close();this.preferRetainedDocument=true;}
      else{
       if(this.canvas.width!==m.bitmap.width)this.canvas.width=m.bitmap.width;
       if(this.canvas.height!==m.bitmap.height)this.canvas.height=m.bitmap.height;
       this.context.transferFromImageBitmap(m.bitmap);
       this.preferRetainedDocument=false;
      }
      this.presentationView=m.view;this.presentationVersion=m.version;
      this.retireOverlays(m.version);this.reproject();this.syncVisibility();
      this.releasePreciseWaiters(m.epoch,m.version);
      this.onPresentation?.({kind:'display-image',at:performance.now(),accepted:true});
     }).catch(error=>this.fault(String(error)));
     return;
    }
    if(this.viewportScene.active){m.bitmap.close();return;}
    const accepted=m.epoch===this.epoch&&m.version>=this.presentationVersion&&m.version>=this.documentVersion;
    if(accepted){
     this.preferRetainedDocument=false;
     // Never expose an empty bitmap: install the complete image, then retire
     // covered previews and choose the visible base as one browser task.
     if(this.canvas.width!==m.bitmap.width)this.canvas.width=m.bitmap.width;
     if(this.canvas.height!==m.bitmap.height)this.canvas.height=m.bitmap.height;
     this.context.transferFromImageBitmap(m.bitmap);this.presentationView=m.view;this.presentationVersion=m.version;
     this.retireOverlays(m.version);this.reproject();this.syncVisibility();this.releasePreciseWaiters(m.epoch,m.version);
    }else m.bitmap.close();
    this.onPresentation?.({kind:'display-image',at:performance.now(),accepted});
   }
  };
  this.worker=worker??new Worker(url,{type:'module'});this.requests=new Map;this.requestId=0;this.sequence=0;this.epoch=0;this.hiddenStrokeIds=new Set;this.layers=new Map;this.localFaults=[];this.errors=[];this.info={};this.completions=[];this.document={jobs:{length:0},count:0};this.backend={canvas,tiles:new Map,viewTransform:null,read:key=>this.read(key),readViewport:()=>this.call('readViewport'),readTiles:(requests,optional=false)=>this.call('readTiles',optional?{optional:true,requests}:requests)};
  this.proxy={prepare:p=>this.send('prepare',p),setEnabled:value=>this.send('overlayEnabled',value),invalidate:()=>this.send('overlayInvalidate'),pending:{size:0},finalizations:{size:0},footprints:{size:0}};this.session=new DrawingSessionPort(this);this.worker.onmessage=({data:m})=>{
   if(this.disposed||m.workNumber!==this.workNumber){closePicture(m);return;}if(m.state)this.update(m.state);
   if(m.type==='readReplay'){this.session.supplyReplay(m);return;}
   if(m.type==='retirePaper'){
    if(m.version===this.documentVersion){
     this.documentPresentation.retirePaper();
     this.presentation?.postMessage({method:'retirePaper',version:m.version});
    }
    return;
   }
   if(m.type==='mirror'){
    try{
     if(m.epoch!==this.epoch||m.after<this.documentVersion){closePicture(m);return;}
     if(!this.mirror){
      const base=this.documentPresentation;
      this.mirror=new DocumentPresentation(this.canvas,base.view[0],base.view[1],{mirror:true});
      this.mirror.element.style.background='transparent';
      this.mirror.element.classList.add('illustro-live-composite');

     }
     this.mirrorAfter=m.after;
     const mirror=this.mirror;
     const next=[...this.layers].filter(([id])=>id>m.through).sort(([a],[b])=>a-b)[0]?.[1];
     if(next)next.element.before(mirror.element);
     else ([...this.layers].sort(([a],[b])=>a-b).at(-1)?.[1].element??this.canvas).after(mirror.element);
     mirror.apply(m.pages,'#fff');
     this.mirror.update(this.viewportScene.baseView??this.backend.viewTransform,this.viewportScene.active);
    }catch(error){closePicture(m);this.clearMirror();this.fault(error.message);}
    finally{this.send('mirrorAck',m.request);}
    return;
   }
   if(m.type==='ink'){
    try{
     if(m.epoch===this.epoch)this.installInk(m.layers);
    }catch(error){this.fault(error.message);}
    finally{this.send('inkAck',m.sequence);}
    return;
   }
   if(m.type==='queuedBatch'){
    for(const id of m.members){
     const item=this.requests.get(id);
     if(item?.method==='commit')item.batch=m.members[0];
    }
    return;
   }
   if(m.type==='commitReplies'){
    for(const {request,result} of m.batch){
     const item=this.requests.get(request);
     if(item?.method!=='commit')continue;
     this.requests.delete(request);item.resolve(result);
    }
    return;
   }
   if(m.type==='painted'){
    const item=this.requests.get(m.request);
    if(item?.method==='commit')item.painted=true;
    return;
   }
   if(m.type==='restore-stage'){performance.mark('illustro-canvas:restore-'+m.stage,{detail:{ms:Math.round(m.elapsed*10)/10,records:m.records,cached:m.cached,tiles:m.tiles}});return;}
   if(m.type==='checkPicture'){
    if(this.lastPictureAck?.sequence===m.sequence)this.send('pictureAck',this.lastPictureAck);
    return;
   }
   if(m.type==='forgetTokens'){for(const token of m.tokens)this.session.recordsByToken.delete(token);return;}
   if(m.type==='paper'){
    // A message can cross a view change or the first retained update.
    // Never replace anything except the matching empty ordinary page.
    const view=this.backend.viewTransform;
    if(this.unified&&view&&m.epoch===this.epoch&&!this.sequence&&!this.documentVersion&&
       !this.documentPresentation.tiles.size&&view[12]<.5&&view[14]<.5){
     this.preferRetainedDocument=true;
     this.presentationView=null;this.canvas.style.transform='';
     this.reproject();this.syncVisibility();
     this.onPresentation?.({kind:'display-image',at:performance.now(),accepted:true});
    }
    return;
   }
   if(m.type==='image'){this.receiveDisplay({data:m});return;}
   if(m.type==='picture'){this.picture(m).catch(e=>this.fault(e.message));return;}if(m.type==='fault'){this.fault(m.message);return;}
   const request=this.requests.get(m.request);if(!request){closePicture(m);return;}this.requests.delete(m.request);if(m.error)request.reject(Error(m.error));else request.resolve(m.result);
  };this.worker.onerror=e=>this.fault(e.message||'Drawing worker failed');this.worker.onmessageerror=()=>this.fault('Drawing worker message could not be decoded');
 }
 fault(message){for(const waiter of this.preciseWaiters)waiter.resolve(false);this.preciseWaiters=[];this.localFaults.push(message);this.errors.push(message);for(const request of this.requests.values())request.reject(Error(message));this.requests.clear();for(const request of this.presentationRequests.values())request.reject(Error(message));this.presentationRequests.clear();}
 paintTiles(surfaceId,tiles,above,clear){
  if(!this.disposed)this.worker.postMessage({method:'paintTiles',args:{surfaceId,tiles,above,clear}},tiles.map(t=>t.pixels.buffer));
 }
 send(method,args){if(!this.disposed)this.worker.postMessage({method,args});}
 call(method,args,transfer=[]){if(this.disposed)return Promise.reject(Error('Drawing host disposed'));const request=++this.requestId;return new Promise((resolve,reject)=>{this.requests.set(request,{resolve,reject,method});this.worker.postMessage({method,args,request},transfer);});}
 update(s){if(!s)return;this.info=s.info;this.errors=[...(s.errors??[]),...this.localFaults];this.completions=s.completions;this.summary=s.performance;
  Object.assign(this.document,{width:s.document.width,height:s.document.height,count:s.document.count});this.document.jobs.length=s.document.jobs;
  for(const key of ['inflight','needsFrame','viewPending','historyPreparing','guardPreparing'])this[key]=s[key];this.backend.presentationHeld=s.presentationHeld;
  for(const [key,size]of [['pending',s.proxy.pending],['finalizations',s.proxy.finalizations],['footprints',s.proxy.footprints]])this.proxy[key].size=size;
  this.proxy.error=s.proxy.error;// In-flight input belongs to the host until the end reply arrives.
  // Worker snapshots can predate subsequent strokes or already exclude
  // this reply. Never subtract local counts from a remote snapshot.
  const sessionId=this.session.id,seed=this.session.seedSequence;
  const {pendingRawCount,rawAccepted,browserPredictions,...remote}=s.session;
  this.session.workerPendingRaw=pendingRawCount;
  Object.assign(this.session,remote);this.session.seedSequence=Math.max(seed,s.session.seedSequence);this.session.id=Math.max(sessionId,s.session.id);if(s.tiles)this.backend.tiles=new Map(s.tiles.map(t=>[t.surfaceKey+'\u0000'+t.key,t]));
  if(s.recordIds)for(const [token,id]of s.recordIds){const r=this.session.recordsByToken.get(token);if(r&&id!==undefined)this.session.recordIds.set(r,id);}
 }
 // Only still-live, work-scoped commit requests count. A receipt
 // retires the request; it never clears any other stroke's barrier.
 get strokePressure(){return strokePressure(this.requests);}
 acknowledgePicture(receipt){
  // Remember only a receipt we actually produced, never an in-progress image.
  if(!this.lastPictureAck||this.lastPictureAck.sequence<receipt.sequence)this.lastPictureAck=receipt;
  if(!receipt.accepted){
   this.pendingCoverage.delete(receipt.sequence);
   for(const [id,sequence]of this.pendingRetirements)if(sequence===receipt.sequence)this.pendingRetirements.delete(id);
  }
  this.send('pictureAck',receipt);
 }
 async picture(m){if(m.sequence<=this.sequence||m.epoch!==this.epoch){closePicture(m);this.acknowledgePicture({sequence:m.sequence,accepted:false});return;}this.sequence=m.sequence;
  // The browser paints after this task, so the exact base swap and retirement
  // of its corresponding CPU pictures are one visible change.
  if(m.pages?.length){
   // The old precise frame plus the still-visible temporary ink is complete.
   // Preserve both until the NEW precise bitmap is installed; switching the
   // document background on every stroke caused visible flashing.
   const covered=m.retired.length>0&&m.retired.every(id=>this.layers.has(id)&&!this.hiddenStrokeIds.has(id));
   this.pendingCoverage.set(m.sequence,{covered});
   if(covered)for(const id of m.retired)this.pendingRetirements.set(id,m.sequence);
   const request=++this.presentationRequestId;
   const shown=new Promise((resolve,reject)=>this.presentationRequests.set(request,{resolve,reject}));
   if(m.directGroups)this.receiveDisplay({data:{type:'document',tiles:m.pages,epoch:m.epoch,version:m.sequence,request}});
   else if(m.retain&&m.pages.length===1&&m.pages[0].swap&&this.documentPresentation.prior&&
           !this.viewportScene.active&&this.backend.viewTransform?.[12]<.5&&this.backend.viewTransform?.[14]<.5){
    // Both old groups are already here and the drawing worker authorized
    // this exact reversal. Mirror it on the FIFO display port without
    // waiting for another round trip. Later updates see the same version.
    const swap={method:'tiles',pages:m.pages,epoch:m.epoch,version:m.sequence,request,mirrorSwap:true};
    this.presentation.postMessage(swap);
    this.receiveDisplay({data:{...swap,type:'document',swap:true,tiles:[]}});
   }
   else this.presentation.postMessage({method:'tiles',stage:m.stage,dense:m.dense,retain:m.retain,retainedOnly:this.inputFirstProbe&&!this.viewportScene.active&&!this.preciseWaiters.length,pages:m.pages,epoch:m.epoch,version:m.sequence,request},m.pages.flatMap(p=>p.storage?[p.storage]:p.bitmap?[p.bitmap]:[]));
   const installed=await shown;
   if(installed?.accepted===false||this.disposed||m.epoch!==this.epoch){this.acknowledgePicture({sequence:m.sequence,accepted:false});return;}
   // Seamless and reference views have no retained-paper fallback; they must
   // observe the full precise GPU image before the formal picture is complete.
   if(this.backend.viewTransform?.[12]>.5||this.backend.viewTransform?.[14]>.5){
    await this.waitPrecise(m.sequence,m.epoch);
    if(this.disposed||m.epoch!==this.epoch){this.acknowledgePicture({sequence:m.sequence,accepted:false});return;}
   }
  }
  for(const id of m.retired){if(this.pendingRetirements.has(id))continue;const layer=this.layers.get(id);layer?.element.remove();this.layers.delete(id);}
  this.retireOverlays(this.presentationVersion);this.reproject();this.acknowledgePicture({sequence:m.sequence,accepted:true,retained:!!(m.retain&&this.documentPresentation.prior)});this.onPresentation?.({kind:'picture',at:performance.now(),sequence:m.sequence});
 }
 installInk(layers){
  const to=this.viewportScene.baseView??this.backend.viewTransform;
  const originX=this.canvas.offsetLeft,originY=this.canvas.offsetTop;
  for(const data of layers){let layer=this.layers.get(data.id);if(!layer){const element=document.createElement('div');element.className='illustro-stroke-overlay';element.setAttribute('aria-hidden','true');Object.assign(element.style,{position:'absolute',pointerEvents:'none',transformOrigin:'0 0',background:'transparent',aspectRatio:'auto'});layer={element,image:null};const next=[...this.layers].filter(([id])=>id>data.id).sort(([a],[b])=>a-b)[0]?.[1];if(next)next.element.before(element);else ([...this.layers].sort(([a],[b])=>a-b).at(-1)?.[1].element??this.canvas).after(element);this.layers.set(data.id,layer);}
   layer.view=data.view;layer.rect=data.rect;layer.scale=data.scale;layer.polygon=data.polygon;layer.smooth=data.smooth;
   updateInkImage(layer,data);
   Object.assign(layer.element.style,{left:originX+'px',top:originY+'px',width:data.rect[2]+'px',height:data.rect[3]+'px',
    display:this.hiddenStrokeIds.has(data.id)?'none':'block',clipPath:'polygon('+data.polygon.map(p=>p.x+'px '+p.y+'px').join(',')+')'});
   if(to)this.projectInk(layer,to);
  }
 }
 waitPrecise(version,epoch){
  if(this.presentationVersion>=version)return Promise.resolve(true);
  return new Promise(resolve=>this.preciseWaiters.push({version,epoch,resolve}));
 }
 releasePreciseWaiters(epoch,version){
  this.preciseWaiters=this.preciseWaiters.filter(waiter=>{
   if(waiter.epoch!==epoch||waiter.version>version)return true;
   waiter.resolve(true);return false;
  });
 }
 retireOverlays(version){
  for(const [id,requiredVersion]of this.pendingRetirements){
   if(requiredVersion>version)continue;
   const layer=this.layers.get(id);layer?.element.remove();this.layers.delete(id);
   this.pendingRetirements.delete(id);
  }
 }
 syncVisibility(){
  const v=this.backend.viewTransform,ordinary=!!v&&v[12]<.5&&v[14]<.5;
  // An old reference/seamless framebuffer is NOT ordinary white paper.
  // Do not show its colored pixels when switching to an ordinary blank view;
  // the retained document backdrop already provides correct white paper.
  const modeChanged=!!v&&!!this.presentationView&&
   ((v[12]>.5)!==(this.presentationView[12]>.5)||(v[14]>.5)!==(this.presentationView[14]>.5));
  // Keep the precise M08 image visible if the latest stroke is fully covered
  // by its temporary ink. Only unrepresented edits require the fallback scene.
  this.canvas.style.opacity=this.preferRetainedDocument&&ordinary||modeChanged||ordinary&&this.presentationVersion<this.uncoveredVersion?'0':'1';
 }
 clearMirror(){this.mirror?.destroy();this.mirror=null;}
 reproject(){const to=this.viewportScene.baseView??this.backend.viewTransform;if(!to)return;this.documentPresentation?.update(to,this.viewportScene.active);this.mirror?.update(to,this.viewportScene.active);
  if(this.presentationView?.length){const from=this.presentationView,[a,b,c,d,e,f]=viewAffine(from,to),x=from[2]/to[2],y=from[3]/to[3];Object.assign(this.canvas.style,{transformOrigin:'0 0',imageRendering:to[13]>.5?'pixelated':'auto',transform:`matrix(${[a*x,b*x,c*y,d*y,e,f].join(',')})`});}
  for(const layer of this.layers.values())this.projectInk(layer,to);
 }
 projectInk(layer,to){const [a,b,c,d,e,f]=viewAffine(layer.view,to),[x,y]=layer.rect;layer.element.style.imageRendering=to[13]>.5&&!layer.smooth?'pixelated':'auto';layer.element.style.transform=`matrix(${a},${b},${c},${d},${e+a*x+c*y-x},${f+b*x+d*y-y})`;}
 setViewTransform(view){
  const old=this.backend.viewTransform;
  if(old&&view.every((n,i)=>n===old[i]))return;
  this.backend.viewTransform=Array.from(view);
  if(this.viewportScene.active){
   // Normal gestures only transform the parent. A giant canvas can also
   // need a new local window. No worker round trip or await on either path.
   this.viewportScene.move(view);
   this.documentPresentation?.moveView(view);
   this.mirror?.moveView(view);
  }else{
   this.reproject();if(!this.unified)this.presentation?.postMessage({method:'view',view});
   this.send('view',view);this.syncVisibility();
  }
  (this.viewSamples??=[]).push(0);
  if(this.viewSamples.length>240)this.viewSamples.shift();
  this.onPresentation?.({kind:'view-transform',at:performance.now()});
 }
 beginViewportNavigation(){
  if(!this.viewportScene.active){
   this.viewportScene.begin(this.backend.viewTransform);
  }
 }
 endViewportNavigation(){
  if(!this.viewportScene.active)return;
  const view=this.backend.viewTransform,base=this.viewportScene.baseView;
  this.viewportScene.baseView=null;
  try{this.reproject();}finally{this.viewportScene.baseView=base;}
  this.viewportScene.complete();this.syncVisibility();
  if(view){if(!this.unified)this.presentation?.postMessage({method:'view',view});this.send('view',view);}
 }
 setSurfaceStack(keys){
  const old=this.sentStack;
  if(old?.length===keys.length&&keys.every((id,i)=>id===old[i]))return;
  this.send('stack',keys);this.sentStack=keys.slice();
 }
 setSurfaceStyles(styles){
  // A stack reorder changes drawing order, but the worker still has each
  // style by surface ID. Reset the complete snapshot on a new ID or deletion.
  // Both messages travel in order on the same worker channel.
  const old=this.sentStyles;
  const full=()=>{this.send('styles',styles);this.sentStyles=styles;};
  if(old?.length!==styles.length){full();return;}
  // Ink commits normally leave all style references unchanged. Allocate
  // a lookup only when the order diverges and a patch only for a change.
  let index,patches;
  for(let i=0;i<styles.length;i++){
   const s=styles[i];
   let t=old[i];
   if(t.surfaceKey!==s.surfaceKey){
    if(!index){
     index=new Map(old.map(item=>[item.surfaceKey,item]));
     if(new Set(styles.map(item=>item.surfaceKey)).size!==styles.length){full();return;}
    }
    t=index.get(s.surfaceKey);
    if(!t){full();return;}
   }
   if(s.visible===t.visible&&s.opacity===t.opacity&&s.white===t.white&&s.clipKey===t.clipKey&&
      s.mask===t.mask&&s.blend===t.blend&&s.isolation?.length===t.isolation?.length&&
      (!s.isolation||s.isolation.every((v,j)=>v===t.isolation[j])))continue;
   // A missing field means retain. An explicit null removes the old value.
   // In particular, editing the tone or mode must not clone a pixel mask.
   const {surfaceKey,visible,opacity,white,clipKey,isolation,mask,blend}=s;
   const patch={surfaceKey,visible,opacity,white,clipKey,isolation};
   if(mask!==t.mask)patch.mask=mask??null;
   if(blend!==t.blend){
    if(blend?.effect?.mask&&blend.effect.mask===t.blend?.effect?.mask){
     patch.blend={...blend,effect:{...blend.effect,mask:null}};
     patch.reuseEffectMask=true;
    }else patch.blend=blend??null;
   }
   (patches??=[]).push(patch);
  }
  if(patches){
   const followsStack=this.sentStack?.length===styles.length&&styles.every((s,i)=>this.sentStack[i]===s.surfaceKey);
   this.send('styles',{length:styles.length,patches,...(followsStack?{}:{order:styles.map(s=>s.surfaceKey)})});
  }
  if(patches||index)this.sentStyles=styles;
 }
 setSeamlessPreview(active){this.send('seamless',active);}
 clearSeamlessPreviews(id){this.send('clearSeamless',id);}
 hideStrokePreview(id){this.clearMirror();for(const waiter of this.preciseWaiters)waiter.resolve(false);this.preciseWaiters=[];this.hiddenStrokeIds.add(id);const layer=this.layers.get(id);if(layer)layer.element.style.display='none';this.send('hide',{id,epoch:++this.epoch});}
 restoreStrokePreview(id){this.clearMirror();for(const waiter of this.preciseWaiters)waiter.resolve(false);this.preciseWaiters=[];this.hiddenStrokeIds.delete(id);const layer=this.layers.get(id);if(layer)layer.element.style.display='block';this.send('show',{id,epoch:++this.epoch});}
 prepareHistory(){return this.call('prepareHistory');}
 resumeHistory(){this.send('resumeHistory');}
 async waitStroke(ids){
  const work=this.session.completions.get(ids);
  if(!work)return this.call('waitStroke',ids);
  this.session.completions.delete(ids);return work;
 }
 refreshProgress(){
  if(!this.refreshing)this.refreshing=this.call('progress').finally(()=>{this.refreshing=null;});
  return this.refreshing;
 }
 async drain(finalFrame=true){
  const styles=this.sentStyles,epoch=this.epoch;
  this.update(await this.call('drain',finalFrame));
  // This barrier includes exact picture installation. A native transform
  // may borrow that picture while the version and style objects still match.
  if(styles&&styles===this.sentStyles&&epoch===this.epoch&&this.documentVersion===this.sequence&&typeof WeakRef==='function')
   this.settledPaper={styles:new WeakRef(styles),epoch,version:this.documentVersion};
 }
 get paperConfirmed(){
  const m=this.settledPaper;
  return !!m&&m.version===this.documentVersion&&m.version===this.sequence&&m.epoch===this.epoch&&
    m.styles.deref()===this.sentStyles;
 }
 captureStack(rect){return this.call('captureStack',rect);}
 read(surfaceKey='default'){return this.call('read',surfaceKey);}
 readPixel(x,y,surfaceKey){return this.call('pixel',{x,y,surfaceKey});}
 readPixelArea(x,y,width,height,surfaceKey){return this.call('pixelArea',{x,y,width,height,surfaceKey});}
 setPerformanceEnabled(enabled){this.send('measure',enabled);}
 performanceSummary(){const samples=this.viewSamples??[],sorted=[...samples].sort((a,b)=>a-b);return {...(this.summary??{}),viewTransforms:samples.length,viewComputeP95Ms:sorted.length?sorted[Math.ceil(sorted.length*.95)-1]:null,displayWorker:this.presentationMetrics??null,retainedDocumentTiles:this.documentPresentation?.tiles.size??0,retainedDocumentGroups:this.documentPresentation?.tiles.size??0,deferredStrokePictures:this.pendingRetirements.size,retainedDocumentBytes:this.documentPresentation?.bytes??0};}
 frame(){return false;}
 async inspect(){const state=await this.call('inspect');this.update(state);return state;}
 offerForSwitch(parkKey=null){
  // The worker checks for outstanding work when it receives init.
  // A completed thumbnail or metadata reply still in transit is harmless:
  // the old port rejects its promise, the new port ignores its generation.
  if(this.disposed||this.errors.length||this.session.errors.length||this.session.active||this.session.pendingRawCount){
   if(this.diagnostics)performance.mark('illustro-canvas:device-busy',{detail:{requests:this.requests.size,errors:this.errors.length,pending:this.session.pendingRawCount}});
   return;
  }
  if(this.diagnostics&&this.requests.size)performance.mark('illustro-canvas:handoff-pending',{detail:[...this.requests.values()].map(r=>r.method)});
  this.handingOff=true;this.parkKey=parkKey;
 }
 destroy(){if(this.disposed)return;this.disposed=true;for(const waiter of this.preciseWaiters)waiter.resolve(false);this.preciseWaiters=[];this.pendingCoverage.clear();this.pendingRetirements.clear();
  if(this.handingOff){
   const canvas=this.canvas,worker=this.worker;
   const prior=handoffs.get(canvas);
   if(prior){clearTimeout(prior.timer);prior.worker.terminate();prior.presentation?.terminate();}
   const presentation=this.unified&&!this.presentationRequests.size?this.presentation:null;
   if(presentation){
    this.presentation=null;
    presentation.onmessage=event=>{for(const tile of event.data.tiles??[])tile.bitmap?.close();};
    presentation.onerror=null;
   }
   const timer=setTimeout(()=>{handoffs.delete(canvas);worker.terminate();presentation?.terminate();},1500);
   handoffs.set(canvas,{worker,timer,url:this.workerUrl,backend:this.requestedBackend,parkKey:this.parkKey,presentation,presentationUrl:this.presentationUrl});
   worker.onmessage=event=>closePicture(event.data);worker.onerror=worker.onmessageerror=null;
  }else this.worker.terminate();
  for(const request of this.requests.values())request.reject(Error('Drawing host disposed'));this.requests.clear();for(const l of this.layers.values())l.element.remove();this.layers.clear();this.clearMirror();this.documentPresentation?.destroy();this.presentation?.terminate();this.viewportScene.destroy(this.canvas);for(const request of this.presentationRequests.values())request.reject(Error('Display host disposed'));this.presentationRequests.clear();}
}
// One continuous image per uncommitted stroke. CSS sampling independently
// transformed pages clamps both sides of every boundary, even when the two
// pages touch. Keep sparse 32px transport and write only changed cells.
function updateInkImage(layer,data){
 const cell=32,bytes=cell*cell*4;
 const prior=data.reset?null:layer.image;
 if(!data.keys.length){
  if(!prior){layer.element.replaceChildren();layer.image=null;}
  return;
 }
 let x0=Infinity,y0=Infinity,x1=0,y1=0;
 const cells=data.keys.map(key=>{
  const [cx,cy]=key.split(',').map(Number),x=cx*cell,y=cy*cell;
  x0=Math.min(x0,x);x1=Math.max(x1,x+cell);y0=Math.min(y0,y);y1=Math.max(y1,y+cell);
  return {x,y};
 });
 const bounds=(lo,hi,start,length,limit)=>{
  // A transparent guard cell prevents the stroke's own outermost texel
  // from being clamped while its allocation grows in either direction.
  const end=start+length,extent=Math.ceil(limit/cell)*cell;
  lo=Math.max(0,lo-cell);hi=Math.min(extent,hi+cell);
  if(length&&lo>=start&&hi<=end)return [start,length];
  const min=Math.min(lo,length?start:lo),max=Math.max(hi,end);
  // Expand geometrically, not once per input event. Keep the old grid
  // on exact cell boundaries even when growth goes left or up.
  const size=Math.min(extent,
   Math.ceil(Math.max(max-min,length*1.5,128)/cell)*cell);
  return [Math.max(0,lo<start?max-size:Math.min(min,extent-size)),size];
 };
 const [x,w]=bounds(x0,x1,prior?.x??0,prior?.w??0,data.rect[2]*data.scale);
 const [y,h]=bounds(y0,y1,prior?.y??0,prior?.h??0,data.rect[3]*data.scale);
 let image=prior;
 if(!prior||x!==prior.x||y!==prior.y||w!==prior.w||h!==prior.h){
  // A very long diagonal may span an otherwise empty 16k document.
  // Cap only this disposable preview, never the brush or saved pixels.
  let step=1;
  while(w*h>4194304*step*step||Math.max(w,h)>4096*step)step*=2;
  const canvas=document.createElement('canvas');
  canvas.width=w/step;canvas.height=h/step;
  Object.assign(canvas.style,{position:'absolute',left:'0',top:'0',background:'transparent',pointerEvents:'none',
   width:canvas.width+'px',height:canvas.height+'px',aspectRatio:'auto',
   imageRendering:'inherit',transformOrigin:'0 0',transform:`matrix(${step/data.scale},0,0,${step/data.scale},${x/data.scale},${y/data.scale})`});
  const ctx=canvas.getContext('2d',{alpha:true});
  if(!ctx)throw Error('Transparent stroke preview Canvas2D unavailable');
  ctx.imageSmoothingQuality='medium';
  if(prior)ctx.drawImage(prior.canvas,(prior.x-x)/step,(prior.y-y)/step,prior.w/step,prior.h/step);
  image={canvas,ctx,x,y,w,h,step};
 }
 const {ctx,step}=image;
 for(const [i,p]of cells.entries()){
  const tile=new ImageData(data.bytes.subarray(i*bytes,(i+1)*bytes),cell,cell);
  const left=(p.x-x)/step,top=(p.y-y)/step;
  if(step===1)ctx.putImageData(tile,left,top);
  else{
   if(!image.scratch){
    const source=document.createElement('canvas');source.width=source.height=cell;
    image.scratch=source.getContext('2d');
   }
   image.scratch.putImageData(tile,0,0);
   ctx.clearRect(left,top,cell/step,cell/step);
   ctx.drawImage(image.scratch.canvas,left,top,cell/step,cell/step);
  }
 }
 // Publish only once both the preserved pixels and the new ones are ready.
 if(image!==prior){layer.element.replaceChildren(image.canvas);layer.image=image;}
}

function closePicture(m){
 if(m.type==='readReplay'){m.port.postMessage({error:'Drawing host disposed'});m.port.close();}
 m.result?.bitmap?.close();m.bitmap?.close();for(const p of m.pages??[])p.bitmap?.close();for(const l of m.layers??[])l.bitmap?.close();
}

export class DrawingSessionPort {
 constructor(host){this.seedSequence=0;this.renderer=host;this.completions=new WeakMap;this.prediction=true;this.id=0;this.previewMaskId=0;this.previewMaskBytes=null;this.previewMaskSize='';this.recordIds=new WeakMap;this.tokens=new WeakMap;this.recordsByToken=new Map;this.pending=[];this.pendingRawCount=0;this.rawAccepted=0;this.browserPredictions=0;this.errors=[];}
 begin(preset,fast=0,context={},surfaceKey='default',showPreview=true,selectionMask=null){
  if(this.active)throw Error('Stroke already active');
  let selection=null;
  if(selectionMask){
   const {width,height,alpha}=selectionMask,dimensions=width+'x'+height;
   if(!Number.isSafeInteger(width)||!Number.isSafeInteger(height)||width<1||height<1||
      alpha?.length!==width*height)throw Error('Invalid selection preview mask');
   const reused=this.previewMaskBytes===alpha&&this.previewMaskSize===dimensions;
   if(!reused){this.previewMaskId++;this.previewMaskBytes=alpha;this.previewMaskSize=dimensions;}
   selection={id:this.previewMaskId,width,height,...(reused?{}:{alpha})};
  }
  const id=this.id+1;this.id+=9;this.seedSequence++;this.active={id,count:0,token:'stroke:'+id,moveSent:false};
  // Normal unified navigation already forwarded this transform. Avoid
  // drawing the blank viewport again ahead of the first dab.
  const view=this.renderer.backend.viewTransform;
  if(view&&(!this.renderer.unified||this.renderer.viewportScene.active||view[12]>.5||view[14]>.5))this.renderer.send('view',view);
  this.renderer.send('begin',{preset,fast,context,surfaceKey,id,showPreview:showPreview!==false,selection});
  return id;
 }
 accept(sample){
  if(!this.active)return;
  this.pending.push(sample);this.active.count++;this.rawAccepted++;
  // Start the overlay in this input task. Batch subsequent points as before.
  if(this.active.count===1&&this.renderer.unified){this.predicted=[];this.flush();}
 }
 predictions(samples){
  this.predicted=samples;this.browserPredictions+=samples.length;
  // Browser coalesced points are complete here. The first move of a frame
  // can leave immediately. A burst remains one ordered packet on the next
  // animation tick, and end() always flushes it before releasing the pen.
  if(this.active&&this.renderer.unified&&!this.active.moveSent&&this.pending.length){
   this.active.moveSent=true;this.flush();
  }
 }
 flush(){if(!this.active||!this.pending.length)return;this.renderer.send('samples',{samples:this.pending,predictions:this.predicted??[],prediction:this.prediction});this.pending=[];}
 frame(){
  if(this.active)this.active.moveSent=!!this.pending.length;
  this.flush();return this.renderer.frame();
 }
 end(release=null){if(!this.active)return Promise.resolve(null);this.flush();const active=this.active;this.active=null;this.pendingRawCount+=active.count;
  return this.renderer.call('end',{release,token:active.token}).then(record=>{if(record){this.recordIds.set(record,active.id);this.tokens.set(record,active.token);this.recordsByToken.set(active.token,record);}return record;}).finally(()=>this.pendingRawCount=Math.max(0,this.pendingRawCount-active.count));
 }
 token(record){const token=this.tokens.get(record);if(!token)throw Error('Unknown main-thread stroke');return token;}
 commitRecord(record,additional=[],surfaceKey='default'){this.indexed=null;const id=this.recordIds.get(record),ids=[id,...additional.map(item=>{const dx=item.commands[0][0]-record.commands[0][0],dy=item.commands[0][1]-record.commands[0][1];return id+(dx===0?0:dx>0?3:6)+(dy===0?0:dy>0?1:2);})];additional.forEach((item,i)=>{const token=this.token(record)+':copy:'+i;this.tokens.set(item,token);this.recordsByToken.set(token,item);this.recordIds.set(item,ids[i+1]);});const completion=this.renderer.call('commit',{token:this.token(record),additional,surfaceKey,wait:true});
  this.completions.set(ids,completion);return ids;}
 commitUndoneRecord(record,additional=[],surfaceKey='default'){this.indexed=null;additional.forEach((item,i)=>{const token=this.token(record)+':copy:'+i;this.tokens.set(item,token);this.recordsByToken.set(token,item);});this.renderer.send('commitUndone',{token:this.token(record),additional,surfaceKey});}
 forgetStaged(record){this.renderer.send('forget',{token:this.token(record)});this.recordsByToken.delete(this.token(record));}
 async discardUncommitted(record){
  const token=this.token(record);
  await this.renderer.call('discardUncommitted',{token});
  this.recordsByToken.delete(token);
 }
 cancel(){this.pending=[];this.active=null;return this.renderer.call('cancel');}
 discardRedo(){this.renderer.send('discardRedo');}
 setSurfaceStack(keys){this.renderer.setSurfaceStack(keys);}
 // The worker only requests the surviving strokes needed to rebuild
 // edited tiles. Regenerate and compare before releasing any commands.
 supplyReplay({port,tokens,generation}){
  try{
   if(generation!==this.replayGeneration)throw Error('Stale replay index');
   const transfer=[],records=tokens.map(token=>{
    const {engine,preset,seed,commands}=validateRecord(this.recordsByToken.get(token));
    return {engine,preset,seed,...transferReplayCommands(commands,transfer)};
   });
   port.postMessage({records},transfer);
  }catch(error){port.postMessage({error:String(error)});}
  finally{port.close();}
 }
 navigateDerived(steps){
  this.indexed=null;
  // A raster restore projects just the current head. Its redo suffix is
  // still in Core, but is deliberately absent from the worker's index.
  // Send only first-use commands, never input samples or the whole journal.
  const moves=steps.map(({record,...step})=>{
   let token=this.tokens.get(record);
   if(token&&this.recordsByToken.get(token)===record)return {...step,token};
   if(step.direction!=='redo')throw Error('Raster baseline restore required');
   // A persisted Undo can put a stroke beyond both the checkpoint and
   // the current index. This is its first actual replay after opening.
   const {engine,preset,seed,commands}=validateRecord(record);
   token='suffix:'+(this.suffixId=(this.suffixId??0)+1);
   this.tokens.set(record,token);this.recordsByToken.set(token,record);
   return {...step,token,suffix:{engine,preset,seed,commands}};
  });
  return this.renderer.call('navigate',moves);
 }
 // The GPU has consumed these bytes. Keep no strong reference to a
 // document-sized buffer, and hand it out at most once per acknowledgement.
 takeRasterBuffer(length){
  const bytes=this.rasterSpare?.deref();
  this.rasterSpare=null;
  if(bytes&&bytes.byteLength>=length&&bytes.byteLength<=length*1.5)return bytes;
 }
 reversibleSheet(from,to){
  const last=this.lastEdge,r=this.renderer;
  if(last?.residentSheet&&last.from===to&&last.to===from&&last.residentSheet===r.documentVersion&&
     r.documentVersion===r.sequence&&!r.disposed&&!r.presentationRequests.size&&r.documentPresentation?.prior&&
     this.indexed?.length===this.recordsByToken.size&&!this.active)
   return {from,to,surfaceId:last.surfaceId,sequence:last.residentSheet,tiles:[]};
 }
 async restore(entries,cache,geometry,patch,verifiedKey=null,consumeCache=false){
  const prior=this.indexed,previousId=this.id;
  const keepIndex=!!patch&&prior?.length===entries.length&&this.recordsByToken.size===entries.length&&
   entries.every((e,i)=>e.cached&&e.record===prior[i].record&&this.recordsByToken.get('restored:'+i)===e.record&&
    e.surfaceKey===prior[i].surfaceKey&&e.keys.length===prior[i].keys.length&&e.keys.every((key,j)=>key===prior[i].keys[j]));
  if(patch?.sequence&&!keepIndex)return false;
  if(!keepIndex){this.indexed=null;this.recordsByToken.clear();this.tokens=new WeakMap;this.recordIds=new WeakMap;this.replayGeneration=(this.replayGeneration??0)+1;}
  // Uniform fill tiles need only one native RGBA word, including Undo.
  if(patch)patch={...patch,overlay:this.renderer.stampSupported?patch.overlay:undefined,tiles:patch.tiles.map(t=>
   t.solid!==undefined?{key:t.key,solid:t.solid}:t.clippedSolid!==undefined?
    {key:t.key,solid:t.clippedSolid,clipped:true}:t)};
  const data=keepIndex?[]:entries.map((e,i)=>{const token='restored:'+i;this.tokens.set(e.record,token);this.recordsByToken.set(token,e.record);return {record:e.record,surfaceKey:e.surfaceKey,keys:e.keys,cached:e.cached,deferred:e.deferred,token};});
  // The worker must confirm that the inverse still owns these exact slots.
  // A miss is non-mutating and retries with the authoritative payload.
  const last=this.lastEdge;
  let wire=patch;
  if(patch&&last&&last.from===patch.to&&last.to===patch.from&&last.surfaceId===patch.surfaceId&&
     patch.tiles.length<=128&&patch.tiles.some(t=>t.pixels)){
    wire={...patch,resident:true,tiles:patch.tiles.map(t=>t.pixels?{key:t.key,resident:true}:t)};
  }
  this.lastEdge=null;
  // Only prepare a candidate. The drawing worker must authorize these
  // exact opaque runs before the display worker can publish anything.
  const host=this.renderer;
  if(wire?.overlay&&wire.to&&!wire.resident&&wire.tiles.length<=128&&host.unified&&host.presentation&&
    !host.presentationRequests.size&&!host.viewportScene.active&&!(last&&last.to===wire.from&&last.from===wire.to)){
   const stage=host.stageSequence=(host.stageSequence??0)+1;
   wire={...wire,stage};
   host.presentation.postMessage({method:'prepareStamp',stage,version:host.documentVersion,epoch:host.epoch,
    keys:wire.tiles.map(t=>t.key),overlay:wire.overlay});
  }
  // WebGL library opens own this verified optional projection. Keep
  // canonical pixels and retryable WebGPU projections on their owner.
  const buffers=new Set();
  if(consumeCache&&cache&&!patch)for(const layer of cache.layers){
   if(layer.pixels)buffers.add(layer.pixels.buffer);
   else for(const tile of layer.tiles)buffers.add(tile.pixels.buffer);
  }
  // Restoring a layer can change only the tile clips of an otherwise
  // identical stroke. Refer to the last acknowledged index in that case.
  // Raw input and geometry stay with the journal, never needed for replay.
  const payloads=(reuse,transfer)=>data.map(({record,token,surfaceKey,keys,cached,deferred},i)=>{
   const entry={token,surfaceKey,keys,cached};
   if(deferred){
    if(!cached||!verifiedKey||cache?.version!==2||cache.verifiedTiles!==true||patch)throw Error('Missing verified stroke checkpoint');
    return {...entry,record:{seed:record.seed,deferred:this.replayGeneration}};
   }
   if(reuse&&record===prior?.[i]?.record&&!prior[i].deferred)return {...entry,reuse:true};
   const {engine,preset,seed,commands}=record;
   return {...entry,record:{engine,preset,seed,...transferReplayCommands(commands,transfer)}};
  });
  // Only an ephemeral Core patch owns its backing store. Keep both
  // the recent edit ring and any worker cache-miss retry intact.
  // A large transfer cannot be retried with detached bytes. If the
  // replay index changed, send its commands alongside that transfer.
  if(wire?.transient&&!wire.resident&&(!prior||keepIndex||wire.storage)){
   for(const tile of wire.tiles)if(tile.pixels)buffers.add(tile.pixels.buffer);
  }
  const send=(payload,reuse)=>{
   const transfer=[...buffers],entries=payloads(reuse,transfer);
   return this.renderer.call('restore',{entries,cache,geometry,patch:payload,keepIndex,verifiedKey},transfer);
  };
  let state=await send(wire,!!patch&&!!prior&&!wire.storage);
  if(state.resend&&patch?.sequence)return false;
  if(state.resend)state=await send(patch,false);
  if(state.storage){
   if(typeof WeakRef==='function')this.rasterSpare=new WeakRef(state.storage);
   delete state.storage;
  }
  // The acknowledgement also covers every earlier ink packet. It is now
  // safe to forget hidden IDs from the replaced index, never from a failed
  // restore or a newer input. A stale worker cannot restart the ID sequence.
  if(state.session.id<previousId)throw Error('Drawing worker stroke sequence regressed');
  if(!keepIndex&&host.hiddenStrokeIds){
   for(const id of host.hiddenStrokeIds)if(id<=previousId)host.hiddenStrokeIds.delete(id);
  }
  if(patch?.from&&patch.to&&state.info.unified)this.lastEdge={from:patch.from,to:patch.to,surfaceId:patch.surfaceId,residentSheet:state.residentSheet};
  this.indexed=keepIndex?prior:data;this.id=Math.max(this.id,state.session.id);this.renderer.update(state);return state.resumed;
 }
 destroy(){this.renderer.destroy();}
}

// Discount only live members in the same worker-confirmed group. If
// one was undone or already painted it cannot grant another credit.
export function strokePressure(requests){
 const batches=new Set;
 let pictures=0,shared=0;
 for(const item of requests.values()){
  if(item.method!=='commit')continue;
  if(item.painted){pictures++;continue;}
  if(item.batch===undefined)continue;
  if(batches.has(item.batch))shared++;
  else batches.add(item.batch);
 }
 return {pictures,shared};
}
