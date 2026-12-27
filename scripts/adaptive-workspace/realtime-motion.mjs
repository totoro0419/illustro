// Optional live benchmark. Supply the URL of an isolated adaptive build, the
// mode, side length, layer count and number of positions. Each run has a
// fresh browser profile. The next animation frame is not a display timestamp.
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {createCanvas} from '@napi-rs/canvas';
const {chromium}=createRequire(import.meta.url)(process.env.RT_PLAYWRIGHT_PATH??'playwright');
const url=new URL(process.argv[2]),mode=process.argv[3]||'affine';
const size=Number(process.argv[4]||3000),layers=Number(process.argv[5]||20),steps=Number(process.argv[6]||180);
const hz=Number(process.env.INPUT_HZ||120);
url.search='?perf=1&backend=webgl2&diagnostics=1';url.hash='home';
const browser=await chromium.launch({executablePath:process.env.HANDOFF_CHROMIUM,
  args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--disable-dev-shm-usage']});
try{
 const p=await browser.newPage({viewport:{width:1280,height:820},reducedMotion:'reduce',locale:'ja-JP',serviceWorkers:'block'});
 const errors=[];
 p.on('pageerror',err=>errors.push(err.message));p.setDefaultTimeout(65000);
 const click=id=>p.locator('#'+id).evaluate(b=>{if(b.disabled)throw Error(b.id+' disabled');b.click();});
 const canvas=p.locator('#canvas');
 const input=createCanvas(size,size),ctx=input.getContext('2d'),g=ctx.createLinearGradient(0,0,size,size);
 g.addColorStop(0,'#ea4066');g.addColorStop(.52,'#823de0');g.addColorStop(1,'#58dfec');
 ctx.fillStyle=g;ctx.fillRect(0,0,size,size);
 ctx.fillStyle='#263247';ctx.fillRect(size*.41,size*.29,size*.25,size*.34);
 ctx.fillStyle='#eeca55';ctx.beginPath();ctx.arc(size*.5,size*.5,size*.12,0,Math.PI*2);ctx.fill();
 await p.goto(url.href);await p.waitForSelector('#ihStart');
 await p.setInputFiles('#openFile',{name:'motion.png',mimeType:'image/png',buffer:input.toBuffer('image/png')});
 await p.locator('dialog[open] button:text-is("編集用に開く")').click();
 await p.waitForFunction(()=>location.hash==='#editor'&&!document.querySelector('#app').inert&&!document.querySelector('#save').disabled);
 assert.equal(await canvas.getAttribute('data-backend'),'WebGL2');
 const layer=await canvas.getAttribute('data-selected-layer-id');
 const revision=()=>canvas.getAttribute('data-revision-id');
 const ready=last=>p.waitForFunction(last=>document.getElementById('canvas').dataset.revisionId!==last&&
  document.getElementById('canvas').dataset.historyBusy==='false'&&!window.__illustroPerformance.isDrawingBusy(),last);
 const waitFrames=count=>p.evaluate(n=>new Promise(resolve=>{
   const frame=()=>{if(!--n)resolve();else requestAnimationFrame(frame);};requestAnimationFrame(frame);
 }),count);
 if(layers>1){
  await click('studioLayerTarget');
  for(let i=1;i<layers;i++){
   const before=await revision();
   await click('addLayerPage');await ready(before);
   if(process.env.PAINT_STACK==='1'){
    await click('paint');
    const b=await canvas.boundingBox(),old=await revision();
    const x=b.x+b.width/2+(i%5-2)*36,y=b.y+b.height/2+(Math.floor(i/5)-2)*36;
    await p.mouse.move(x-12,y-4);await p.mouse.down();await p.mouse.move(x+12,y+4,{steps:3});await p.mouse.up();
    await ready(old);await click('studioLayerTarget');
   }
  }
  await p.locator('#layerPageList .layer-row[data-layer-id="'+layer+'"]').evaluate(r=>r.click());await click('paint');
 }
 await p.waitForFunction(l=>document.getElementById('canvas').dataset.selectedLayerId===l&&!window.__illustroPerformance.isDrawingBusy(),layer);
 await p.evaluate(()=>window.__illustroPerformance.probe().renderer.drain(false));
 await waitFrames(12);
 const head=await revision();
 const actual=await p.evaluate(()=>{
  const root=__illustroPerformance.probe().controller.document.root;
  return [root.width,root.height,root.rootLayerIds.length,root.rootLayerIds.filter(id=>root.getLayer(id).surface.tiles.size>0).length];
 });
 assert.deepEqual(actual,[size,size,layers,process.env.PAINT_STACK==='1'?layers:1]);
 console.log('motion source',url.origin,mode,actual);

 await p.evaluate(()=>{
   const clock=()=>performance.now(),a=window.live={op:0,inputs:[],installed:[],frames:[],long:[]};
   const c=document.querySelector('#canvas');a.rev=c.dataset.revisionId;
   new PerformanceObserver(list=>{for(const row of list.getEntries())if(row.startTime>=a.op)a.long.push([Math.round(row.startTime-a.op),Math.round(row.duration)])})
     .observe({type:'longtask'});
   for(const kind of ['pointerdown','pointermove','pointerup'])document.addEventListener(kind,e=>{
    if(a.up)return;
    if(kind==='pointerdown')a.down=clock();
    if(kind==='pointerup')a.up=clock();
    if(kind==='pointermove'&&e.buttons)a.inputs.push([clock(),e.timeStamp]);
   },true);
   // Keep each worker response tied to the point used at submission. A
   // later input arriving before completion must not shorten this latency.
   const pending=new WeakMap(),painted=new WeakMap(),owner=new WeakMap();
   window.Worker=class extends Worker{
     constructor(...args){
       super(...args);
       this.addEventListener('message',({data})=>{
        const image=data?.kind==='picture'?data.bitmap:data?.pixels?.buffer;
        if(image&&pending.has(this)){owner.set(image,pending.get(this));pending.delete(this);}
       });
     }
     postMessage(m,...args){
       if(m?.kind==='cached'&&m.settings||m?.kind==='move'&&m.pose)pending.set(this,a.inputs.at(-1));
       return super.postMessage(m,...args);
     }
   };
   const tag=(point,kind)=>{
     if(!a.down||a.up||!point||a.installed.at(-1)?.[1]>=point[0])return;
     a.installed.push([clock(),point[0],kind]);
   };
   for(const [proto,method] of [[ImageBitmapRenderingContext.prototype,'transferFromImageBitmap'],[CanvasRenderingContext2D.prototype,'putImageData']]){
     const draw=proto[method];proto[method]=function(...args){
       const point=owner.get(method==='putImageData'?args[0]?.data?.buffer:args[0]);
       const result=draw.apply(this,args),canvas=this.canvas;
       if(point&&canvas){
         const kind=method==='putImageData'?'raster':'bitmap';
         painted.set(canvas,[point,kind]);
         if(canvas.closest?.('[data-transform-stage]'))tag(point,kind);
       }
       return result;
     };
   }
   new MutationObserver(rows=>{
     const now=clock();
     if(!a.handles&&document.querySelector('[data-canvas-handles]'))a.handles=now;
     if(!a.changed&&c.dataset.revisionId!==a.rev)a.changed=now;
     if(a.changed&&!a.closed&&!document.querySelector('[data-transform-stage]'))a.closed=now;
     if(!a.down||a.up||!a.inputs.length)return;
     for(const row of rows){
       if(row.target.matches?.('[data-drag-preview] > div:last-child')&&row.target.style.transform)tag(a.inputs.at(-1),'css');
       for(const added of row.addedNodes)if(added.closest?.('[data-transform-stage]')){
         if(!a.plane){
           const layer=added.querySelector?.('[data-drag-preview] > div:last-child canvas');
           if(layer)a.plane=[layer.width,layer.height,layer.style.width];
         }
         for(const node of [added,...added.querySelectorAll('canvas')])if(painted.has(node))tag(...painted.get(node));
         if(added.matches('[data-transform-stage]')&&added.querySelector('[data-drag-preview] > div:last-child')?.style.transform)
           tag(a.inputs.at(-1),'css');
       }
     }
   }).observe(document.querySelector('#app'),{subtree:true,childList:true,attributes:true,attributeFilter:['style','data-revision-id','data-canvas-handles']});
   function frame(){
     a.frames.push(clock());
     if(!a.closed)requestAnimationFrame(frame);
   }
   requestAnimationFrame(frame);
   a.op=clock();
   document.getElementById('move').click();
 });
 await p.locator('[data-canvas-handles]').waitFor();
 if(!['affine','rotate','resize'].includes(mode)){
   await p.locator('[data-transform-modes]').evaluate((select,m)=>{
     select.value=m;select.dispatchEvent(new Event('change',{bubbles:true}));
   },mode);
   await waitFrames(3);
   if(mode==='liquify')await p.getByText('キャンバスでゆがみブラシを使う',{exact:true}).first().evaluate(b=>b.click());
 }
 // An unchanged pose in the angle/scale snap zone is intentional.
 // Run this control on both revisions to isolate movement latency.
 if(process.env.NO_SNAP==='1'){
   await p.locator('aside[aria-label="座標・補間・吸着"] label').evaluateAll(nodes=>{
     for(const text of ['45°・元の大きさ・縦横比','キャンバスの端・中央']){
       const entry=nodes.find(el=>el.textContent.trim()===text)?.querySelector('input[type=checkbox]');
       if(!entry)throw Error('Snap control unavailable: '+text);
       if(entry.checked)entry.click();
       if(entry.checked)throw Error('Snap still enabled');
     }
   });
 }
 await waitFrames(8);
 const dots=await p.locator('[data-canvas-handles] circle').evaluateAll(nodes=>nodes.map(n=>{
   const b=n.getBoundingClientRect();return [b.x+b.width/2,b.y+b.height/2];
 }));
 const b=await canvas.boundingBox();
 const [x,y]=mode==='liquify'?[b.x+b.width/2+28,b.y+b.height/2-35]:mode==='affine'?
   [(dots[0][0]+dots[2][0])/2,(dots[0][1]+dots[2][1])/2]:mode==='rotate'?dots[4]:mode==='mesh-grid'?dots[Math.floor(dots.length/2)]:dots[0];
 await p.mouse.move(x,y);
 const point=t=>({x:x+72*t+13*Math.sin(t*4*Math.PI),y:y+43*t+6*Math.sin(t*2*Math.PI)});
 const port=await p.context().newCDPSession(p);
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
 // Modes with a pending draft commit on switching back to the brush.
 if(mode!=='affine')await click('paint');
 await p.waitForFunction(()=>live.changed&&live.closed&&!window.__illustroPerformance.isDrawingBusy());
 const data=await p.evaluate(()=>{
   const a=live,origin=a.inputs[0]?.[0];
   const next=t=>a.frames.find(time=>time>=t);
   return {plane:a.plane,init:a.handles-a.op,first:a.installed[0]?.[0]-origin,next:next(a.installed[0]?.[0])-origin,
     n:a.inputs.length,applied:a.installed.length,gesture:a.up-a.down,core:a.changed-a.up,finish:a.closed-a.up,
     queue:a.inputs.map(([t,sent])=>t-sent),raf:a.frames.filter(t=>t>=a.down&&t<=a.up).map(t=>t-a.down),
     samples:a.installed.map(([t,p,kind])=>({at:t-a.down,input:t-p,raf:next(t)-p,kind})),long:a.long};
 });
 const {queue,raf,samples,...times}=data;
 const stats=v=>{const sorted=v.filter(Number.isFinite).sort((a,b)=>a-b);return [.5,.9,1].map(p=>Math.round(sorted[Math.ceil(p*sorted.length)-1]*10)/10);};
 const diff=t=>stats(t.slice(1).map((n,i)=>n-t[i]));
 const result={mode,snap:process.env.NO_SNAP!=='1',actual,...times,submitted:steps,hz,dispatch:stats(queue),frames:diff(raf),update:diff(samples.map(s=>s.at)),
    input:stats(samples.map(s=>s.input)),nextFrame:stats(samples.map(s=>s.raf)),gl:samples.filter(s=>s.kind==='bitmap').length,
    stalls:raf.flatMap((at,i)=>i&&at-raf[i-1]>48?[[Math.round(raf[i-1]),Math.round(at-raf[i-1])]]:[]).slice(0,5)};
 console.log('motion timing',JSON.stringify(result));
 if(process.env.TRACE_MOTION)console.log(JSON.stringify(data));
 assert.ok(data.n&&data.applied,'no interaction pictures detected');
 const after=await revision();
 if(process.env.CHECK_TRANSFORM==='1'){
   const inspect=()=>p.evaluate(async()=>{
     const {renderer:r,controller:c}=window.__illustroPerformance.probe();
     const pixels=await r.read(c.selectedLayer.surface.descriptor.surfaceId);
     const hash=await crypto.subtle.digest('SHA-256',pixels);
     return Array.from(new Uint8Array(hash));
   });
   const done=await inspect();
   await click('undo');await ready(after);
   assert.equal(await revision(),head);
   assert.notDeepEqual(await inspect(),done);
   await click('redo');await ready(head);
   assert.equal(await revision(),after);
   assert.deepEqual(await inspect(),done);
   console.log('undo/redo pixels match');
 }
 assert.deepEqual(errors,[]);
}finally{await browser.close();}
