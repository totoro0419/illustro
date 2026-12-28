// Run on an isolated production build with a new browser profile.
// Arguments: URL, operation, side in px, layers, steps. PAINT_STACK=1
// paints a stroke on every extra layer. By default they are empty.
// INPUT_HZ=120 submits pointer positions on a clock without awaiting the
// previous browser acknowledgement. Record browser dispatch separately.
// Timings are browser event delivery, installation, rAF and layer completion,
// not physical display times. Set HOLD_TRANSFORM=history or move to pause
// publication. EARLY_CONTACT=undo, drag, after-undo, after-paint, after-save
// after-reenter, repeat, held-save or return holds a source read. No timings are collected under a gate.
// TURN=N follows the edit through N Undo/Redo pairs. TURN_PIXELS=1 checks
// every transition, including hidden RGB and the paper. Run it separately
// from timings. HISTORY_BRANCH=1 draws a new line after the last Undo.
// CHECK_IDLE=1 waits for a dense pair to retire, then checks both endpoints.
// SMALL_BUDGET=1 selects the 32 MiB GPU history policy, not mobile timing.
import {measureHistoryClicks} from './measure-history.mjs';
import {createRequire} from 'node:module';
import {strict as assert} from 'node:assert';
const require=createRequire(import.meta.url);
const {createCanvas}=require('@napi-rs/canvas');
const {chromium}=require(process.env.RT_PLAYWRIGHT_PATH??'playwright');
const [url,operation='affine',strSize='3000',strLayers='20',strSteps='32']=process.argv.slice(2);
const size=+strSize,layers=+strLayers,steps=+strSteps;
const painted=process.env.PAINT_STACK==='1',hz=Number(process.env.INPUT_HZ??0);
const browser=await chromium.launch({executablePath:process.env.HANDOFF_CHROMIUM,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--disable-dev-shm-usage']});
const gate=process.env.HOLD_TRANSFORM,early=process.env.EARLY_CONTACT;
const page=await browser.newPage({viewport:{width:1280,height:820},locale:'ja-JP',reducedMotion:'reduce',hasTouch:true,serviceWorkers:'block'});
if(process.env.SMALL_BUDGET==='1')
 await page.addInitScript(()=>Object.defineProperty(navigator,'deviceMemory',{get:()=>4}));
const errors=[];
page.on('pageerror',e=>{errors.push(e.message);console.log('PAGEERROR',e.message)});
page.setDefaultTimeout(30000);
const $=s=>page.locator(s),clickId=id=>$('#'+id).evaluate(b=>{if(b.disabled)throw Error('disabled '+b.id);b.click()});
const paint=async(n=2)=>page.evaluate(n=>new Promise(done=>{const wait=()=>--n?requestAnimationFrame(wait):done(null);requestAnimationFrame(wait)}),n);
async function verifyEarlyInput(){
 const center=await page.evaluate(()=>{const b=document.querySelector('#canvas').getBoundingClientRect();return [b.x+b.width/2,b.y+b.height/2];});
 const [x,y]=center;
 async function drag(x,y,delta=62){
   await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+delta,y+12,{steps:9});await page.mouse.up();
 }
 const head=()=>$('#canvas').getAttribute('data-revision-id');
 const ready=async before=>page.waitForFunction(before=>document.querySelector('#canvas').dataset.revisionId!==before&&document.querySelector('#canvas').dataset.historyBusy==='false'&&!__illustroPerformance.isDrawingBusy(),before);
 const before=await head();
 await drag(x-38,y+22);
 await ready(before);
 const original=await head();
 await page.evaluate(()=>{
   const r=__illustroPerformance.probe().renderer;
   const held=new Promise(done=>window.release=done);
   for(const [owner,method] of [[r,'read'],[r.backend,'readTiles']]){
     if(!owner?.[method])continue;
     const inv=owner[method].bind(owner);
     owner[method]=async(...args)=>{const v=await inv(...args);window.held=true;await held;return v;};
   }
 });
 await clickId('move');
 await page.waitForFunction(()=>window.held);
 console.log('capture pending');

 if(early==='return'){
   await page.evaluate(()=>window.release());
   await $('[data-canvas-handles]').waitFor();
   await page.mouse.move(x,y);await page.mouse.down();
   await page.mouse.move(x+77,y+12,{steps:6});
   await $('[data-transform-stage] [data-drag-preview]').waitFor();
   await page.mouse.move(x,y);await page.mouse.up();
   await paint(3);
   assert.equal(await head(),original);
   assert.equal(await $('[data-transform-stage]').count(),0,'released at origin still shows a translated image');
   await drag(x,y,34);await ready(original);
   console.log('returned to origin and dragged again');
   return;
 }
 if(early==='repeat'){
   await drag(x,y);
   await page.mouse.move(x+20,y);await page.mouse.down();await page.mouse.move(x+35,y);
   assert.equal(await head(),original);
   // Finish preparing while the second contact still owns the pointer.
   await page.evaluate(()=>window.release());
   await $('[data-canvas-handles]').waitFor();
   await page.mouse.move(x+71,y+13,{steps:6});await page.mouse.up();
   const dx=()=>page.evaluate(()=>__illustroPerformance.probe().controller.selectedLayer.deformation?.affine?.dx);
   await ready(original);
   await page.waitForFunction(original=>{
     const d=__illustroPerformance.probe().controller.document;
     return !__illustroPerformance.isDrawingBusy()&&d.head!==original&&
       (d.previousHistoryId!==original||d.currentRevision.command?.operations[0]?.parameters.affineRun?.steps?.length);
   },original);
   const final=await head(),last=await dx();
   await clickId('undo');await ready(final);
   const middle=await head(),first=await dx();
   assert.ok(first>0&&last>first,'the second contact or its release was lost');
   await clickId('undo');await ready(middle);assert.equal(await head(),original);
   await clickId('redo');await ready(original);assert.equal(await dx(),first);
   await clickId('redo');await ready(middle);assert.equal(await dx(),last);
   console.log('two contacts across preparation, undo and redo',first,last);
   return;
 }
 if(early.startsWith('after-')||early==='held-save'){
   const action=early==='held-save'?'save':early.slice(6);
   assert.ok(['undo','save','paint','reenter'].includes(action));
   await page.evaluate(()=>{
     const {controller:c}=window.__illustroPerformance.probe(),d=c.document;
     window.showSaveFilePicker=()=>Promise.reject(new DOMException('Cancel','AbortError'));
     const before=d.captureSaveSnapshot.bind(d);
     const saves=[];
     d.captureSaveSnapshot=(head,...args)=>{
       saves.push({head,x:d.revision(head).root.getLayer(c.selectedLayer.id).deformation?.affine?.dx});
       return before(head,...args);
     };
     window.observeEdit=()=>({
       saves,move:document.getElementById('move').ariaPressed==='true',head:d.head,
       dx:c.selectedLayer.deformation?.affine?.dx,ops:d.currentRevision.command?.operations.map(o=>o.kind),
       done:document.querySelector('#canvas').dataset.historyBusy==='false'&&!__illustroPerformance.isDrawingBusy()
     });
   });
   await drag(x,y);
   assert.equal(await head(),original);
   if(early==='held-save'){
     await page.mouse.move(x+15,y);await page.mouse.down();await page.mouse.move(x+27,y+5);
     await clickId('save');
     await page.mouse.move(x+49,y+12);await page.mouse.up();
   }else{
     await clickId(action==='reenter'?'paint':action);
     await drag(x+15,y,34);
   }
   if(action==='reenter'){await clickId('move');await drag(x-10,y-10,-50);}
   await page.evaluate(()=>window.release());
   await page.waitForFunction(action=>{
     const s=window.observeEdit();
     if(!s.done)return false;
     if(action==='paint')return !s.move&&s.ops?.includes('brush.stroke');
     if(action==='reenter')return s.move&&s.dx<0;
     if(action==='save')return s.saves.some(o=>o.x&&s.dx>o.x);
     return s.dx>0&&s.move;
   },action);
   const end=await page.evaluate(()=>window.observeEdit());
   await clickId('undo');await ready(end.head);
   const previous=await page.evaluate(()=>window.observeEdit());
   if(action==='save')assert.equal(previous.head,end.saves.find(o=>o.x)?.head);
   else if(action==='undo')assert.equal(previous.head,original);
   else if(action==='paint')assert.ok(previous.dx>0);
   else {
     assert.ok(previous.ops.includes('brush.stroke'));
     await clickId('undo');await ready(previous.head);
     assert.ok(await page.evaluate(()=>window.observeEdit().dx>0));
   }
   console.log('released move preserved across',action);
   return;
 }
 if(early==='undo'){
   await clickId('undo');await ready(original);assert.equal(await head(),before);
   await page.evaluate(()=>window.release());await $('[data-canvas-handles]').waitFor();
   console.log('undo + reopen');
 }else{
   await drag(x,y);
   assert.equal(await head(),original);
   await page.evaluate(()=>window.release());
   await ready(original);
   const moved=await head();
   console.log('moved',await page.evaluate(()=>__illustroPerformance.probe().controller.selectedLayer.deformation?.affine));
   assert.ok(await page.evaluate(()=>__illustroPerformance.probe().controller.selectedLayer.deformation?.affine?.dx>15));
   await clickId('undo');await ready(moved);assert.equal(await head(),original);
   await $('[data-canvas-handles]').waitFor();
   console.log('undo reopened');
   await clickId('redo');await ready(original);assert.equal(await head(),moved);
   await $('[data-canvas-handles]').waitFor();
   console.log('redo reopened');
 }
 const rev=await head();
 await drag(x,y,34);await ready(rev);
 console.log('re-drag completed');
}

try{
 const input=createCanvas(size,size),ctx=input.getContext('2d'),grad=ctx.createLinearGradient(0,0,size,size);
 grad.addColorStop(0,'#ee59b7');grad.addColorStop(1,'#326498');ctx.fillStyle=grad;
 ctx.fillRect(size/12,size/12,5*size/6,5*size/6);
 for(let i=200;i<size-200;i+=65){ctx.fillStyle='rgba(251,211,51,.66)';ctx.fillRect(i,300,17,size-600);}
 ctx.fillStyle='#061342';ctx.fillRect(size*.43,size*.43,size*.14,size*.14);
 if(process.env.SOFT_ALPHA){
  ctx.globalCompositeOperation='destination-in';
  const fade=ctx.createLinearGradient(0,0,.5*size,0);
  fade.addColorStop(0,'rgba(0,0,0,0)');fade.addColorStop(1,'rgba(0,0,0,1)');
  ctx.fillStyle=fade;ctx.fillRect(0,0,size,size);
 }
 await page.goto(url+'?perf=1&diagnostics=1&backend=webgl2#home');
 await $('#ihStart').waitFor();
 await page.setInputFiles('#openFile',{name:'bench.png',mimeType:'image/png',buffer:input.toBuffer('image/png')});
 await $('dialog[open] button:text-is("編集用に開く")').click();
 await page.waitForFunction(()=>location.hash==='#editor'&&!document.querySelector('#app').inert&&!document.querySelector('#save').disabled&&document.querySelector('#canvas').dataset.backend==='WebGL2');
 const layer=await $('#canvas').getAttribute('data-selected-layer-id');
 if(layers>1){
  await clickId('studioLayerTarget');
  const before=await $('#layerPageList .layer-row').count();
  for(let i=before;i<layers;i++){
   await clickId('addLayerPage');
   await page.waitForFunction(i=>document.querySelectorAll('#layerPageList .layer-row').length>i,i);
   if(painted){
     await clickId('paint');
     await page.waitForFunction(()=>!__illustroPerformance.isDrawingBusy());
     const old=await $('#canvas').getAttribute('data-revision-id');
     const {x,y,width,height}=await $('#canvas').boundingBox();
     const cx=x+width/2,cy=y+height/2;
     const px=cx+(i%5-2)*37,py=cy+(Math.floor(i/5)%5-2)*45;
     await page.mouse.move(px-25,py);await page.mouse.down();
     await page.mouse.move(px+26,py+18,{steps:6});await page.mouse.up();
     await page.waitForFunction(old=>document.querySelector('#canvas').dataset.revisionId!==old&&
       !__illustroPerformance.isDrawingBusy(),old);
     await clickId('studioLayerTarget');
   }
  }
  if(process.env.MOTION_COMPOSITE){
   const style=process.env.MOTION_COMPOSITE;
   assert.ok(painted&&layers===2&&!gate&&!early&&['clip','blend','both'].includes(style));
   const editLayer=async action=>{
     const before=await $('#canvas').getAttribute('data-revision-id');
     await action();
     await page.waitForFunction(id=>document.querySelector('#canvas').dataset.revisionId!==id&&
       !window.__illustroPerformance.isDrawingBusy(),before);
   };
   if(style!=='blend')await editLayer(()=>clickId('layerClipping'));
   if(style!=='clip')await editLayer(()=>$('#layerBlendChoice').evaluate(choice=>{
     if(choice.disabled)throw Error('Layer blend disabled');
     choice.value='multiply';choice.dispatchEvent(new Event('change',{bubbles:true}));
   }));
   assert.deepEqual(await page.evaluate(()=>{
     const c=window.__illustroPerformance.probe().controller;
     return [!!c.selectedLayer.clipSourceId,c.selectedLayer.blend?.mode??'normal'];
   }),[style!=='blend',style!=='clip'?'multiply':'normal']);
 }
  await $('#layerPageList .layer-row[data-layer-id="'+layer+'"]').evaluate(r=>r.click());
  await clickId('paint');
 }
 await page.waitForFunction(l=>document.querySelector('#canvas').dataset.selectedLayerId===l&&!window.__illustroPerformance.isDrawingBusy(),layer);
 {
   await page.evaluate(async()=>await window.__illustroPerformance.probe().renderer.drain(false));
   await paint(12);
 }
 if(painted){
   const count=await page.evaluate(()=>{const root=__illustroPerformance.probe().controller.document.root;
     return root.rootLayerIds.filter(id=>root.getLayer(id).surface.tiles.size>0).length;
   });
   assert.equal(count,layers,'one painted layer required per row');
 }
 if(process.env.MOTION_COMPOSITE)await page.evaluate(async()=>{
   window.readComposition=async()=>{
     const {renderer:r}=window.__illustroPerformance.probe();
     await r.drain(false);
     const bytes=await r.call('readViewport');
     return new Uint8Array(bytes.buffer,bytes.byteOffset,bytes.byteLength);
   };
   window.priorComposition=await window.readComposition();
 });
 console.log('prepared',url,size,layers,operation,painted?'all painted':'one populated');
 if(early){
   await verifyEarlyInput();
 }else{
 await page.evaluate(()=>{
  const clock=()=>performance.now();window.clock=clock;
  const a=window.live={op:clock(),p:[],raf:[],frames:[],stops:[],methods:[]};
  const c=document.querySelector('#canvas');a.rev=c.dataset.revisionId;
  const {renderer:r}=window.__illustroPerformance.probe();
  const call=r.call.bind(r);
  r.call=async function(method,...args){
   const start=clock();const result=await call(method,...args);
   a.methods.push([method,Math.round(start-a.op),Math.round(clock()-start)]);return result;
  };
  new PerformanceObserver(list=>{for(const row of list.getEntries())if(row.startTime>=a.op)a.stops.push([Math.round(row.startTime-a.op),Math.round(row.duration)])}).observe({type:'longtask',buffered:false});
  for(const kind of ['pointerdown','pointermove','pointerup'])document.addEventListener(kind,e=>{
   if(a.up)return;
   if(kind==='pointerdown')a.down=clock();
   if(kind==='pointerup')a.up=clock();
   if(kind==='pointermove'&&e.buttons)a.p.push([clock(),e.clientX,e.clientY,e.timeStamp]);
  },true);
  // Attribute a worker picture to the event used to submit the pose.
  // Later inputs arriving while it renders must not make its latency look shorter.
  const pending=new WeakMap(),painted=new WeakMap(),post=Worker.prototype.postMessage;
  // Bind before the application sets onmessage. An EventTarget can
  // dispatch its own handler before a capture listener added on send.
  // Track the returned buffer itself, so an unrelated thumbnail draw
  // cannot be credited to this contact.
  const owner=new WeakMap();
  window.Worker=class extends Worker{
    constructor(...args){
      super(...args);
      this.addEventListener('message',({data})=>{
        const image=data?.kind==='picture'?data.bitmap:data?.pixels?.buffer;
        if(image&&pending.has(this)){
          owner.set(image,pending.get(this));pending.delete(this);
        }
      });
    }
    postMessage(message,...args){
      if(message?.kind==='cached'&&message.settings||message?.kind==='move'&&message.pose)
        pending.set(this,a.p.at(-1));
      return post.call(this,message,...args);
    }
  };
  const tag=(point,kind)=>{
    if(!a.down||a.up||!point||a.frames.at(-1)?.[1]>=point[0])return;
    a.frames.push([clock(),point[0],kind]);
  };
  for(const [proto,method] of [[ImageBitmapRenderingContext.prototype,'transferFromImageBitmap'],[CanvasRenderingContext2D.prototype,'putImageData']]){
    const draw=proto[method];proto[method]=function(...args){
      const response=owner.get(method==='putImageData'?args[0]?.data?.buffer:args[0]);
      const z=draw.apply(this,args),canvas=this.canvas;
      if(response&&canvas){
        const kind=method==='putImageData'?'raster':'bitmap';
        painted.set(canvas,[response,kind]);
        if(canvas.closest?.('[data-transform-stage]'))tag(response,kind);
      }
      return z;
    };
  }
  new MutationObserver(rows=>{
    const now=clock();
    if(!a.handles&&document.querySelector('[data-canvas-handles]'))a.handles=now;
    if(!a.changed&&c.dataset.revisionId!==a.rev)a.changed=now;
    if(a.changed&&!a.closed&&!document.querySelector('[data-transform-stage]'))a.closed=now;
    if(!a.down||a.up||!a.p.length)return;
    for(const row of rows){
      if(row.target.matches?.('[data-drag-preview] > div:last-child')&&row.target.style.transform)tag(a.p.at(-1),'css');
      for(const added of row.addedNodes)if(added.closest?.('[data-transform-stage]')){
        for(const node of [added,...added.querySelectorAll('canvas')])if(painted.has(node))tag(...painted.get(node));
        if(added.matches('[data-transform-stage]')&&added.querySelector('[data-drag-preview] > div:last-child')?.style.transform)
          tag(a.p.at(-1),'css');
      }
    }
  }).observe(document.querySelector('#app'),{subtree:true,childList:true,attributes:true,attributeFilter:['style','data-revision-id','data-canvas-handles']});
  function frame(){
   const now=clock();a.raf.push(now);
   if(!a.presented&&a.frames.length)a.presented=now;
   if(!a.closed)requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  a.op=clock();
  document.getElementById('move').click();
 });
 await $('[data-canvas-handles]').waitFor({timeout:30000});
 console.log('opened',await page.evaluate(()=>({start:live.handles-live.op,open:clock()-live.op,handleCount:document.querySelectorAll('[data-canvas-handles] circle').length,methods:live.methods})));
 const center=await page.evaluate(()=>{const b=document.querySelector('#canvas').getBoundingClientRect();return [b.x+b.width/2,b.y+b.height/2];});
 if(!['affine','resize','rotate'].includes(operation)){
  await $('[data-transform-modes]').evaluate((s,m)=>{s.value=m;s.dispatchEvent(new Event('change',{bubbles:true}))},operation);
  await paint(3);
  if(operation==='liquify')await page.getByText('キャンバスでゆがみブラシを使う',{exact:true}).first().evaluate(b=>b.click());
 }
 // An unchanged pose in the angle/scale snap zone is intentional.
 // Run this control on both revisions to isolate movement latency.
 if(process.env.NO_SNAP==='1'){
   await page.locator('aside[aria-label="座標・補間・吸着"] label').evaluateAll(nodes=>{
     for(const text of ['45°・元の大きさ・縦横比','キャンバスの端・中央']){
       const entry=nodes.find(el=>el.textContent.trim()===text)?.querySelector('input[type=checkbox]');
       if(!entry)throw Error('Snap control unavailable: '+text);
       if(entry.checked)entry.click();
       if(entry.checked)throw Error('Snap still enabled');
     }
   });
 }
 if(process.env.CHECK_PLANE==='native'){
   await page.locator('aside[aria-label="座標・補間・吸着"] select:has(option[value=nearest]):has(option[value=bilinear])').evaluate(s=>{
     s.value='nearest';s.dispatchEvent(new Event('change',{bubbles:true}));
   });
 }
 if(!process.env.IMMEDIATE)await paint(8);
 const dots=await $('[data-canvas-handles] circle').evaluateAll(es=>es.map(e=>{const b=e.getBoundingClientRect();return [b.x+b.width/2,b.y+b.height/2]}));
 const [x,y]=operation==='liquify'?[center[0]+28,center[1]-35]:operation==='affine'?[(dots[0][0]+dots[2][0])/2,(dots[0][1]+dots[2][1])/2]:
 operation==='rotate'?dots[4]:operation==='mesh-grid'?dots[Math.floor(dots.length/2)]:dots[0];
 console.log('start',x,y,dots.length);
 if(gate){
  await page.evaluate(()=>{
    const {controller}=window.__illustroPerformance.probe();
    window.startToolRevision=controller.document.head;
    window.stable=()=>document.querySelector('#canvas').dataset.historyBusy==='false'&&!window.__illustroPerformance.isDrawingBusy();
    const {renderer:r}=window.__illustroPerformance.probe();
    const old=r.call.bind(r);
    const held=new Promise(done=>window.unhold=done);
    r.call=async function(method,...args){
      if(method==='restore'&&!window.receipt){
       window.receipt=true;
       const result=await old(method,...args);await held;return result;
      }
      return old(method,...args);
    };
    window.digest=async()=>{
      const key=controller.selectedLayer.surface.descriptor.surfaceId;
      const bytes=await r.read(key);
      return [...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].join('.');
    };
    window.pressed=0;
    document.addEventListener('pointerdown',()=>{if(document.getElementById('paint').getAttribute('aria-pressed')==='true')window.pressed++},true);
  });
 }
 const point=f=>({x:x+72*f+13*Math.sin(f*4*Math.PI),y:y+43*f+6*Math.sin(f*2*Math.PI)});
 await page.mouse.move(x,y);
 if(hz){
   assert.ok(!gate&&hz>0&&hz<=240);
   const port=await page.context().newCDPSession(page);
   const send=(type,at)=>port.send('Input.dispatchMouseEvent',{
     type,...at,button:'left',buttons:type==='mouseReleased'?0:1,clickCount:type==='mouseMoved'?0:1
   });
   await send('mousePressed',{x,y});
   const start=performance.now(),responses=[];
   for(let i=0;i<steps;i++){
     const remaining=start+i*1000/hz-performance.now();
     if(remaining>0)await new Promise(done=>setTimeout(done,remaining));
     responses.push(send('mouseMoved',point((i+1)/steps)));
   }
   await Promise.all(responses);
   await send('mouseReleased',point(1));
   await port.detach();
 }else{
   await page.mouse.down();
   for(let i=0;i<steps;i++){
     const p=point((i+1)/steps);
     await page.mouse.move(p.x,p.y);
   }
   if(process.env.CHECK_PLANE){
     await paint(2);
     console.log('drag plane',await page.evaluate(({native,painted})=>{
       const sheet=document.querySelector('[data-drag-preview] > div:last-child canvas');
       if(!sheet)throw Error('no native source');
       const {controller:c}=__illustroPerformance.probe(),d=c.document,w=d.root.width;
       const bytes=d.readBaseRasterPixels(c.selectedLayer.id);
       const bounds=d.resolvedPlane?.(c.selectedLayer.id)?.bounds;
       const step=bounds&&bounds.width>sheet.width?bounds.width/sheet.width:1;
       if(![1,2,4].includes(step)||step>1&&bounds.height!==sheet.height*step)
         throw Error('unexpected sampling extent');
       if(native&&step!==1)throw Error('nearest must use the native source');
       // Build the reference exclusively from the frozen Core pixels.
       // A single layer samples from the complete original, while a stack
       // has a separate layer-sized plane. Matching the texture extent and
       // crop matters: Skia rounds bilinear half-steps in normalised UVs.
       const fromPaper=step>1&&!painted;
       const expected=document.createElement('canvas');
       expected.width=fromPaper?w:sheet.width*step;
       expected.height=fromPaper?d.root.height:sheet.height*step;
       let ctx=expected.getContext('2d');
       ctx.putImageData(new ImageData(new Uint8ClampedArray(bytes.buffer,bytes.byteOffset,bytes.byteLength),w,d.root.height),
         fromPaper?0:-(step>1?bounds.x:parseInt(sheet.style.left)),fromPaper?0:-(step>1?bounds.y:parseInt(sheet.style.top)));
       for(let k=step;k>1;k/=2){
         const next=document.createElement('canvas');
         next.width=sheet.width*k/2;next.height=sheet.height*k/2;
         const reduced=next.getContext('2d');
         reduced.imageSmoothingQuality='low';
         const crop=k===step&&fromPaper;
         reduced.drawImage(ctx.canvas,crop?bounds.x:0,crop?bounds.y:0,next.width*2,next.height*2,0,0,next.width,next.height);
         ctx=reduced;
       }
       const got=sheet.getContext('2d').getImageData(0,0,sheet.width,sheet.height).data;
       const src=ctx.getImageData(0,0,sheet.width,sheet.height).data;
       let changed=0,worst=0,alpha=0;
       for(let i=0;i<src.length;i+=4){
         if(src[i+3]!==got[i+3])alpha++;
         for(let j=i;j<i+3;j++)if(src[j]!==got[j]){
           changed++;worst=Math.max(worst,Math.abs(src[j]-got[j])*src[i+3]/255);
         }
       }
       if(alpha||worst>1)throw Error('native source differs '+[alpha,changed,worst]);
       return {step,alpha,changed,worst};
     },{native:process.env.CHECK_PLANE==='native',painted}));
   }
   await page.mouse.up();
 }
 if((gate&&operation!=='affine'))await $('[data-tool-panel=transform] .tool-confirmation-actions button:text-is("確定")').evaluate(b=>b.click());
 if(gate)await page.waitForFunction(()=>window.receipt===true);
 if(gate||!['affine','resize','rotate'].includes(operation))await clickId('paint');
 if(gate){
   const pending=await page.evaluate(()=>[document.querySelector('#paint').getAttribute('aria-pressed'),document.querySelector('#canvas').dataset.revisionId===startToolRevision]);
   console.log('pen-status',pending);
   assert.equal(pending[0],'true');
   const stroke=async n=>{
    if(n===0&&process.env.FINGER){
     const session=await page.context().newCDPSession(page);
     const touch=(type,i)=>session.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{id:15,x:center[0]-40+9*i,y:center[1]-44+5*i,force:.5,radiusX:3,radiusY:3}]});
     await touch('touchStart',0);for(let i=1;i<=8;i++)await touch('touchMove',i);await touch('touchEnd',8);
     await session.detach();
    }else{
     await page.mouse.move(center[0]-30,center[1]-44+58*n);await page.mouse.down();
     await page.mouse.move(center[0]+32,center[1]+6+58*n,{steps:7});await page.mouse.up();
    }
   };
   await stroke(0);
   if(process.env.CHECK_BELOW_INK){
     const preview=await page.evaluate(()=>{
       const host=document.querySelector('[data-ink-surface]');
       const cell=host?.querySelector('.illustro-waiting-ink');
       return !!cell&&host.nextElementSibling?.tagName==='CANVAS'&&
        +getComputedStyle(cell).zIndex>+getComputedStyle(host.firstElementChild).zIndex&&
        getComputedStyle(host).zIndex==='0';
     });
     assert.ok(preview,'the pending brush must appear between the moved image and its upper neighbours');
   }
   if(gate==='history'){
     await clickId('undo');await clickId('redo');await clickId('undo');
     await stroke(1);
   }
   if(gate==='move'){
     await clickId('move');
     await page.mouse.move(center[0],center[1]);await page.mouse.down();
     await page.mouse.move(center[0]-56,center[1],{steps:8});await page.mouse.up();
   }
   await page.evaluate(()=>window.unhold());
   console.log('end-status',await page.evaluate(()=>[pressed,document.querySelector('#canvas').dataset.revisionId===startToolRevision]));
   await page.waitForFunction(gate=>{
     const {controller}=window.__illustroPerformance.probe();
     if(!stable())return false;
     if(gate==='move')return controller.selectedLayer.deformation?.affine?.dx<0;
     return controller.document.currentRevision.command?.operations.some(op=>op.kind==='brush.stroke');
   },gate);
   const painted=await page.evaluate(()=>window.__illustroPerformance.probe().controller.document.head);
   const saved=await page.evaluate(()=>window.digest());
   const historySteps=gate==='move'?3:2;
   let at=0;
   for(const id of [...Array(historySteps).fill('undo'),...Array(historySteps).fill('redo')]){
    const head=await $('#canvas').getAttribute('data-revision-id');
    await clickId(id);
    await page.waitForFunction(head=>document.getElementById('canvas').dataset.revisionId!==head&&document.getElementById('canvas').dataset.historyBusy==='false'&&!window.__illustroPerformance.isDrawingBusy(),head);
    at++;
    if(gate==='move'&&at===1)assert.ok(await page.evaluate(()=>__illustroPerformance.probe().controller.document.currentRevision.command.operations.some(o=>o.kind==='brush.stroke')));
    if(at===historySteps)assert.ok(await page.evaluate(()=>__illustroPerformance.probe().controller.document.head===startToolRevision));
    console.log(id,await page.evaluate(()=>{const {controller}=window.__illustroPerformance.probe();
    return [controller.document.head,controller.document.currentRevision.command?.operations.map(o=>o.kind),controller.document.head===startToolRevision]}));
   }
   assert.equal(await $('#canvas').getAttribute('data-revision-id'),painted);
   assert.equal(await page.evaluate(()=>window.digest()),saved);
   if(gate!=='move'){
     const mapped=await page.evaluate(async()=>{
        const {controller,renderer:r}=window.__illustroPerformance.probe(),d=controller.document;
        let count=0;
        const call=r.call.bind(r);
        r.call=async function(method,...args){
          if(method==='navigate'&&count++===0){
            const result=await call(method,...args);
            document.querySelector('#undo').click();document.querySelector('#redo').click();
            return result;
          }
          return call(method,...args);
        };
        document.querySelector('#undo').click();
        return d.head;
     });
     await page.waitForFunction(()=>window.stable());
     assert.equal(await page.evaluate(()=>window.__illustroPerformance.probe().controller.document.head),mapped);
     await clickId('redo');await page.waitForFunction(()=>window.stable());
     assert.equal(await page.evaluate(()=>window.digest()),saved);
   }
   console.log('confirmed frame and ordered edits match');
 }else{
 await page.waitForFunction(()=>live.changed&&live.closed&&!window.__illustroPerformance.isDrawingBusy());
 const report=await page.evaluate(()=>{
  const a=live,origin=a.p[0]?.[0];
  const next=t=>a.raf.find(time=>time>=t);
  return {init:a.handles-a.op,handlesFrame:next(a.handles)-a.op,first:a.frames[0]?.[0]-origin,next:a.presented-origin,
    n:a.p.length,applied:a.frames.length,gesture:a.up-a.down,core:a.changed-a.up,finish:a.closed-a.up,
    queue:a.p.map(([t,,,sent])=>t-sent),
    samples:a.frames.map(([t,p,kind])=>({at:t-a.down,input:t-p,raf:next(t)-p,kind})),
    raf:a.raf.filter(t=>t>=a.down&&t<=a.up).map(t=>t-a.down),stops:a.stops,methods:a.methods};
 });
 assert.ok(report.n&&report.applied,'no interaction pictures detected');
 const stats=v=>{const sorted=v.filter(Number.isFinite).sort((a,b)=>a-b);return [0.5,.9,1].map(p=>sorted[Math.ceil(p*sorted.length)-1]);};
 const diff=t=>stats(t.slice(1).map((n,i)=>n-t[i]));
 const {raf,samples,queue,...times}=report;
 console.log(JSON.stringify({...times,snap:process.env.NO_SNAP!=='1',submitted:steps,hz,dispatch:stats(queue),frames:diff(raf),update:diff(samples.map(s=>s.at)),
   input:stats(samples.map(s=>s.input)),nextFrame:stats(samples.map(s=>s.raf)),
   gl:samples.filter(s=>s.kind==='bitmap').length}));
 if(process.env.TRACE_MOTION)console.log(JSON.stringify(report));
 const verify=()=>page.evaluate(async painted=>{
   const {renderer:r,controller:c}=window.__illustroPerformance.probe(),id=c.selectedLayer.id;
   const root=c.document.root,stored=c.document.readBaseRasterPixels(id);
   const layer=await r.read(c.selectedLayer.surface.descriptor.surfaceId);
   const composite=await r.call('readViewport');
   const plane=r.documentPresentation.plane,w=root.width;
   const paper=plane?.step===1?plane.context.getImageData(0,0,plane.canvas.width,plane.canvas.height).data:null;
   let visible=0,checked=0,overlaid=0,translucent=0,premulDifferences=0,maxDelta=0;
   for(let i=0;i<stored.length;i+=4){
     const x=paper?i/4%w-plane.x:0,y=paper?Math.floor(i/4/w)-plane.y:0;
     const q=paper&&x>=0&&y>=0&&x<plane.canvas.width&&y<plane.canvas.height?(y*plane.canvas.width+x)*4:-1;
     if(stored[i+3]===255)visible++;
     if(q>=0&&!painted&&stored[i+3]!==255){
       const a=stored[i+3];
       if(a!==paper[q+3]||a!==composite[i+3])throw Error('Alpha mismatch at '+i);
       if(a){
         translucent++;
         for(let channel=0;channel<3;channel++){
           const delta=Math.abs(Math.round(paper[q+channel]*a/255)-composite[i+channel]);
           if(delta)premulDifferences++;
           maxDelta=Math.max(maxDelta,delta);
         }
       }
     }
     for(let k=i;k<i+4;k++){
       if(stored[k]!==layer[k])throw Error('Layer mismatch at '+k);
       if(stored[i+3]===255){
         if(composite[k]!==stored[k]){
           if(!painted)throw Error('Opaque composite mismatch at '+k);
           overlaid++;
         }
         if(q>=0&&paper[q+k-i]!==composite[k])throw Error('Paper mismatch at '+k);
         if(q>=0)checked++;
       }
     }
   }
   if(!visible)throw Error('Painting disappeared');
   const m=r.performanceSummary().publication;
   if(painted&&!overlaid)throw Error('All upper layers disappeared');
   if(maxDelta>1)throw Error('Unexpected premultiplied colour difference: '+maxDelta);
   return {visible,checked,overlaid,translucent,premulDifferences,maxDelta,uploads:m.directUploads,captures:m.gpuCaptures,bytes:m.bitmapBytes};
 },painted);
 if(process.env.CHECK_TRANSFORM)console.log('verified',await verify());
 if(process.env.TURN){
   const rounds=Number(process.env.TURN);
   assert.ok(Number.isSafeInteger(rounds)&&rounds>0);
   await clickId('paint');
   await page.waitForFunction(()=>!window.__illustroPerformance.isDrawingBusy());
   await paint(3);
   const head=()=>$('#canvas').getAttribute('data-revision-id');
   const previous=await page.evaluate(()=>live.rev),after=await head();
   assert.notEqual(previous,after);
   await page.evaluate(measureHistoryClicks);
   const step=async(id,expected)=>{
     const before=await head();
     await clickId(id);
     await page.waitForFunction(old=>{
       const c=document.querySelector('#canvas').dataset;
       return c.revisionId!==old&&c.historyBusy==='false'&&!window.__illustroPerformance.isDrawingBusy()&&
          window.reactions.at(-1)?.raf!=null;
     },before);
     assert.equal(await head(),expected);
   };
   for(let i=0;i<rounds;i++)for(const id of ['undo','redo']){
     await step(id,id==='redo'?after:previous);
     if(process.env.TURN_PIXELS)console.log('verified after '+id,await verify());
   }
   const timing=await page.evaluate(()=>({
     reactions:window.reactions,metrics:window.__illustroPerformance.probe().renderer.performanceSummary().publication,
   }));
   console.log(JSON.stringify(timing));
   if(process.env.CHECK_LAYER_SWAPS){
     assert.ok(painted&&layers>1);
     assert.equal(timing.metrics.residentSheets,2*rounds);
     assert.equal(timing.metrics.largePaperSwaps,2*rounds);
     assert.equal(timing.reactions.filter(r=>r.swap!=null).length,2*rounds);
   }
   if(process.env.SMALL_BUDGET==='1'&&size*size*4>32*1024*1024){
     assert.equal(timing.metrics.sheetReserves??0,0);
     assert.equal(timing.metrics.residentSheets??0,0);
   }
   if(process.env.CHECK_IDLE){
     assert.ok(await page.evaluate(()=>window.__illustroPerformance.probe().renderer.documentPresentation.densePair));
     await page.waitForFunction(()=>{
       const p=window.__illustroPerformance.probe().renderer.documentPresentation;
       return !p.prior&&!p.alternate&&!p.densePair;
     });
     await step('undo',previous);await verify();
     await step('redo',after);await verify();
     console.log('both revisions recovered after releasing the inactive paper');
   }
   if(process.env.HISTORY_BRANCH){
     const digest=()=>page.evaluate(async()=>{
       const {controller,renderer}=window.__illustroPerformance.probe();
       const bytes=await renderer.read(controller.selectedLayer.surface.descriptor.surfaceId);
       return [...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))];
     });
     await step('undo',previous);
     const original=await digest();
     await page.mouse.move(center[0]-30,center[1]-44);await page.mouse.down();
     await page.mouse.move(center[0]+32,center[1]+6,{steps:7});await page.mouse.up();
     await page.waitForFunction(old=>document.querySelector('#canvas').dataset.revisionId!==old&&
       !window.__illustroPerformance.isDrawingBusy(),previous);
     const branch=await head(),ink=await digest();
     assert.notEqual(branch,after);assert.notDeepEqual(ink,original);
     await step('undo',previous);assert.deepEqual(await digest(),original);
     await step('redo',branch);assert.deepEqual(await digest(),ink);
     console.log('branch pixels restored');
   }
 }
 if(process.env.MOTION_COMPOSITE){
   await clickId('paint');
   await page.waitForFunction(()=>!window.__illustroPerformance.isDrawingBusy());
   await page.evaluate(async()=>{
     window.matches=(a,b)=>a.length===b.length&&a.every((v,i)=>v===b[i]);
     window.nextComposition=await window.readComposition();
     if(window.matches(window.priorComposition,window.nextComposition))throw Error('Transform did not move any ink');
   });
   for(const id of ['undo','redo']){
     const before=await $('#canvas').getAttribute('data-revision-id');
     await clickId(id);
     await page.waitForFunction(old=>{
       const el=document.querySelector('#canvas');
       return el.dataset.revisionId!==old&&el.dataset.historyBusy==='false'&&!window.__illustroPerformance.isDrawingBusy();
     },before);
     const correct=await page.evaluate(async backwards=>window.matches(
       await window.readComposition(),backwards?window.priorComposition:window.nextComposition),id==='undo');
     assert.ok(correct,id+' composite mismatch');
   }
   console.log(process.env.MOTION_COMPOSITE,'composite restored in both directions');
 }
 }
 }
 assert.deepEqual(errors,[]);
} catch(e){console.log(await page.evaluate(()=>({state:document.querySelector('#status')?.innerText,transform:document.querySelector('[data-tool-panel=transform] output')?.textContent,stage:!!document.querySelector('[data-transform-stage]'),timing:window.live?.p.length,closed:window.live?.closed,handles:window.live?.handles})).catch(()=>null));throw e;}
finally{await browser.close();}
