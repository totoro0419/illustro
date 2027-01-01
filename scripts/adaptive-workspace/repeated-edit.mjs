// Chromium only. Sample the main JS heap with retained history. This does
// not account for worker heaps, GPU resources or the OS memory budget.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)(process.env.RT_PLAYWRIGHT_PATH??'playwright');
const [base]=process.argv.slice(2);
const browser=await chromium.launch({executablePath:process.env.HANDOFF_CHROMIUM,
  args:['--enable-unsafe-swiftshader','--disable-dev-shm-usage','--disable-gpu']});
try{
 const p=await browser.newPage({viewport:{width:1280,height:800},hasTouch:true,locale:'ja-JP',reducedMotion:'reduce'});
 const errors=[];
 p.on('pageerror',e=>errors.push(e.message));
 const $=s=>p.locator(s),click=s=>$(s).click();
 const ready=()=>p.waitForFunction(()=>location.hash==='#editor'&&!document.querySelector('#app').inert&&!document.querySelector('#save').disabled);
 const c=await p.context().newCDPSession(p);
 await c.send('Performance.enable');
 await p.goto(base+'?perf=1&diagnostics=1#home',{waitUntil:'domcontentloaded'});
 await click('#ihStart');
 for(const k of ['Width','Height'])await $('#ihNew'+k).evaluate(e=>{
   e.value='768';e.dispatchEvent(new Event('input',{bubbles:true}));
 });
 await click('#ihTransparent');await click('#ihNewCreate');await ready();
 const canvas=$('#canvas'),b=await canvas.boundingBox(),x=b.x+b.width/2,y=b.y+b.height/2;
 const attr=k=>canvas.getAttribute('data-'+k),doc=await attr('document-id');
 const report=()=>p.evaluate(()=>JSON.parse(window.__illustroDiagnostics.report()));
 const observe=async(text)=>{
   await c.send('HeapProfiler.collectGarbage');
   const {metrics}=await c.send('Performance.getMetrics');
   const stat=name=>metrics.find(m=>m.name===name).value;
   const r=await report();
   const backlog=[r.history.failures,r.saving.waiting,r.drawing.input,r.drawing.logical,r.drawing.gpu,r.drawing.presentation,r.incidents.length];
   console.log(text,{heap:stat('JSHeapUsedSize'),nodes:stat('Nodes'),listeners:stat('JSEventListeners'),revisions:r.history.revisions,backlog});
   assert(backlog.every(n=>n===0));
   assert(!r.saving.failed);
 };
 const idle=async value=>p.waitForFunction(v=>{
   const e=document.getElementById('canvas');
   return e.dataset.revisionId!==v&&e.dataset.historyBusy==='false'&&!window.__illustroPerformance.isDrawingBusy()&&document.querySelector('#saveState').dataset.autosavePending==='false';
 },value,{timeout:40000});
 const write=async fn=>{let value=await attr('revision-id');await fn();await idle(value)};
 const drag=async(a,d,dx,dy,n=3)=>{await p.mouse.move(x+a,y+d);await p.mouse.down();await p.mouse.move(x+a+dx,y+d+dy,{steps:n});await p.mouse.up()};
 await write(()=>drag(-50,-14,110,22));await observe(1);
 for(let i=0;i<Number(process.env.EDIT_BATCHES??4);i++){
   const revs=(await report()).history.revisions;
   await write(async()=>{for(let j=0;j<24;j++)await drag(-170+84*(j%4),-180+((j/4)|0)*50+7*(i%4),64,9,2)});
   await observe(25+24*i);
   assert.equal((await report()).history.revisions-revs,24);
 }
 const hash=()=>p.evaluate(async()=>{
   const {controller,renderer}=window.__illustroPerformance.probe();
   const bytes=await renderer.read(controller.selectedLayer.surface.descriptor.surfaceId);
   return bytes.reduce((v,a)=>(Math.imul(v,31)+a)>>>0,0);
 });
 const saved=await hash();
 for(let i=0;i<6;i++){
   await click('#paint');await click('#selection');await drag(-90,-65,180,130,5);
   await click('[data-command=transform]:visible');
   await p.waitForSelector('[data-edit-panel=transform] .transform-active-only:visible');
   await write(()=>drag(0,0,24,0,5));assert.notEqual(await hash(),saved);
   await click('[aria-label="選択を解除"]:visible');await click('#paint');
   await write(()=>click('#undo'));assert.equal(await hash(),saved);
   await observe('transform '+(i+1));
 }
 await click('#home');await click('#ihContinue');await ready();await idle('none');
 assert.equal(await attr('document-id'),doc);assert.equal(await hash(),saved);
 await observe('reopen');assert.deepEqual(errors,[]);console.log('OK');
}finally{await browser.close()}
