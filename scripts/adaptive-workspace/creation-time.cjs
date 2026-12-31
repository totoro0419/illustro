// Chromium only. The base URL in the named environment variable must end with /.
// NEW=http://127.0.0.1:8182/illustro/adaptive-workspace/ node creation-time.cjs NEW 4000 gpu
// BURST=1 sends two strokes without waiting for a commit, then verifies
// both revisions and their pixels after reload, Undo and Redo.
// Use 'early' only to capture the former CPU entry. COLD=1 skips repeat and reopen.
const {chromium}=require(process.env.RT_PLAYWRIGHT_PATH??'playwright'),assert=require('node:assert/strict');
(async()=>{
const [variant,sizeText,mode]=process.argv.slice(2),size=Number(sizeText);
assert(process.env[variant]&&[1200,4000].includes(size)&&['gpu','early'].includes(mode));
const b=await chromium.launch({executablePath:process.env.HANDOFF_CHROMIUM,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--disable-dev-shm-usage']});
try{
const p=await b.newPage({viewport:{width:1280,height:800},locale:'ja-JP',reducedMotion:'reduce'});
p.setDefaultTimeout(60000);p.on('pageerror',e=>console.error(e.message));
await p.addInitScript(()=>{
 window.t={}; const mark=k=>{window.t[k]??=performance.now()};
 document.addEventListener('click',e=>{if(e.target.closest('#ihNewCreate,#ihContinue')){window.t={};mark('start')}},true);
 for(const e of ['pointerdown','pointerup'])document.addEventListener(e,()=>mark(e),true);
 window.Worker=class extends Worker{constructor(...args){super(...args);const post=this.postMessage.bind(this);
 this.postMessage=(m,...rest)=>{if(['init','prime','begin','readyForInk','commit'].includes(m.method))mark(m.method);return post(m,...rest)};
 this.addEventListener('message',({data:m})=>{if(['painted','ink'].includes(m.type))mark(m.type)})}};
});
const click=id=>p.locator('#'+id).evaluate(e=>e.click());
const home=()=>p.goto(process.env[variant]+'?perf=1&diagnostics=1#home');
await home();
const input=await p.context().newCDPSession(p);
for(const kind of mode==='early'||process.env.COLD?['cold']:['cold','warm','restore']){
 if(kind==='restore'){
 await p.waitForSelector('#saveState[data-autosave-pending=false]',{state:'attached'});await click('home');await p.waitForSelector('#ihContinue');await p.reload();await p.waitForSelector('#ihContinue');await click('ihContinue');
 }else{
 if(kind==='warm')await click('home');
 await click('ihStart');
 for(const id of ['ihNewWidth','ihNewHeight'])await p.locator('#'+id).evaluate((e,n)=>{e.value=n;e.dispatchEvent(new Event('input',{bubbles:true}))},size);
 await click('ihTransparent');await click('ihNewCreate');
 }
 await p.waitForFunction(gpu=>{
 const el=document.querySelector('#app'),c=document.querySelector('#canvas');
 if(el.dataset.preparing==='restore'||(location.hash==='#editor'&&!el.inert))t.editor??=performance.now();
 if(location.hash!=='#editor'||el.inert||el.dataset.preparing)return false;
 if(gpu&&c.dataset.backend!=='WebGL2')return false;
 t.ready=performance.now();t.backend=c.dataset.backend;return true;
 },mode!=='early');
 const box=await p.locator('#canvas').boundingBox(),x=Math.round(box.x+box.width/2),y=Math.round(box.y+box.height/2);
 const initial=await p.evaluate(()=>t);
 const strokes=[];
 const burst=process.env.BURST==='1';
 const state=()=>p.evaluate(async()=>{
   const {controller,renderer}=window.__illustroPerformance.probe();
   const data=await renderer.read(controller.selectedLayer.surface.descriptor.surfaceId);
   return {head:controller.document.head,count:controller.document.revisionCount,
     sum:data.reduce((n,x)=>(Math.imul(n,31)+x)>>>0,0)};
 });
 const saved=()=>p.waitForFunction(()=>location.hash==='#editor'&&!document.querySelector('#app').inert&&
   !document.querySelector('#app').dataset.preparing&&!window.__illustroPerformance.isDrawingBusy()&&
   document.querySelector('#canvas').dataset.historyBusy==='false'&&document.querySelector('#saveState').dataset.autosavePending==='false');
 const startCount=burst?await p.evaluate(()=>window.__illustroPerformance.probe().controller.document.revisionCount):0;
 for(let i=0;i<2;i++){
 if(burst&&i===1)await p.evaluate(()=>{window.overlap=window.__illustroPerformance.isDrawingBusy()});
 const old=await p.evaluate(()=>{window.t={};return document.querySelector('#canvas').dataset.revisionId});
 const dy=(size===1200?-5:-145)+i*18+(kind==='restore'?76:0);
 const dispatch=(type,x,y,buttons)=>input.send('Input.dispatchMouseEvent',{type,x,y,buttons,button:'left',clickCount:1});
 await Promise.all([dispatch('mousePressed',x-40,y+dy,1),...Array.from({length:6},(_,i)=>dispatch('mouseMoved',x-40+80*(i+1)/6,y+dy+10*(i+1)/6,1)),dispatch('mouseReleased',x+40,y+dy+10,0)]);
 if(burst){
   if(i===0)continue;
   await p.waitForFunction(n=>window.__illustroPerformance.probe().controller.document.revisionCount===n,startCount+2);
   await saved();
   const before=await state();console.log('Second input while busy',await p.evaluate(()=>window.overlap));
   await click('home');await p.waitForSelector('#ihContinue');await p.reload();await p.waitForSelector('#ihContinue');
   await click('ihContinue');await saved();assert.deepEqual(await state(),before);
   const edit=async(id,head)=>{
     await click(id);await p.waitForFunction(old=>document.querySelector('#canvas').dataset.revisionId!==old,head);
     await saved();return state();
   };
   const one=await edit('undo',before.head);
   assert.notEqual(one.sum,before.sum);assert.notEqual(one.sum,0);
   assert.deepEqual(await edit('redo',one.head),before);
   console.log('First pair survived reload and undo/redo',before);
   break;
 }
 await p.waitForFunction(old=>{const c=document.querySelector('#canvas').dataset;if(c.revisionId===old||c.historyBusy!=='false'||window.__illustroPerformance.isDrawingBusy())return false;t.idle=performance.now();return true},old);
 const t=await p.evaluate(()=>window.t);assert(t.pointerup<=t.idle);
 strokes.push(t);
 }
 if(burst)break;
 const r=Math.round;
 console.log(JSON.stringify({variant,size,kind,mode,backend:initial.backend,editor:r(initial.editor-initial.start),ready:r(initial.ready-initial.start),ink:strokes.map(s=>r(s.ink-s.pointerdown)),up:strokes.map(s=>r(s.idle-s.pointerup)),total:r(strokes[1].idle-initial.start),drag:strokes.map(s=>r(s.pointerup-s.pointerdown)),fence:r(initial.ready-initial.readyForInk)}));
}
}finally{await b.close()}
})()
