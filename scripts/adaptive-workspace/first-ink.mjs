// Compare adjacent builds in alternating order. Each case has a fresh browser.
// No elapsed delay between creation, WebGL attachment and the first stroke.
// Example: ROUNDS=3 LAYERS=13 node first-ink.mjs http://before/ http://after/
// SIZE=1200 uses a centered test on a fresh 1-layer document by default.
// MORE_STROKES=1 adds 12 neighboring strokes. Each waits for idle.
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
const {chromium}=createRequire(import.meta.url)(process.env.RT_PLAYWRIGHT_PATH??'playwright');
const rounds=Number(process.env.ROUNDS??1),layers=Number(process.env.LAYERS??1);
const size=Number(process.env.SIZE??4000);
assert.ok(size===1200||size===4000);
if(process.env.CHECK_PIXELS==='1')assert.equal(size,4000);
const urls=process.argv.slice(2);
assert.ok(urls.length&&rounds>=1&&layers>=1);
for(let i=0;i<rounds;i++){
 for(const href of i%2?[...urls].reverse():urls){
  const browser=await chromium.launch({executablePath:process.env.HANDOFF_CHROMIUM,
    args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--disable-dev-shm-usage']});
  try{
   const result=await measure(browser,new URL(href));
   console.log(JSON.stringify({round:i+1,href,size,layers,...result}));
  }finally{await browser.close();}
 }
}
async function measure(browser,url){
 const page=await browser.newPage({viewport:{width:1280,height:800},reducedMotion:'reduce'}),errors=[];
 page.setDefaultTimeout(60000);page.on('pageerror',error=>errors.push(error.message));
 await page.addInitScript(()=>{
  const times=window.inkTimes={};
  const at=key=>{times[key]??=Math.round(performance.now());};
  // These are message boundaries on the main thread, not GPU hardware timestamps.
  window.Worker=class extends Worker{
   constructor(...args){
    super(...args);
    const send=this.postMessage.bind(this);
    this.postMessage=(m,...rest)=>{
     if(['prime','readyForInk','begin','commit','protect'].includes(m?.method??m?.type))at(m.method??m.type);
     return send(m,...rest);
    };
    this.addEventListener('message',({data:m})=>{
     if(['ink','painted','picture','commitReplies'].includes(m?.type))at(m.type);
    });
   }
  };
  document.addEventListener('click',e=>{if(e.target.closest('#ihNewCreate'))at('create');},true);
  for(const e of ['pointerdown','pointerup'])document.addEventListener(e,()=>at(e),true);
 });
 url.search='?perf=1&diagnostics=1';url.hash='home';
 await page.goto(url.href);
 const click=id=>page.locator('#'+id).evaluate(el=>el.click());
 const edit=async action=>{
  const old=await page.locator('#canvas').getAttribute('data-revision-id');
  await action();
  await page.waitForFunction(id=>{
   const c=document.querySelector('#canvas').dataset;
   if(c.revisionId===id||c.historyBusy!=='false'||window.__illustroPerformance.isDrawingBusy())return false;
   window.inkTimes.idle=Math.round(performance.now());return true;
  },old);
 };
 await click('ihStart');
 for(const key of ['Width','Height'])await page.locator('#ihNew'+key).evaluate((e,size)=>{
  e.value=String(size);e.dispatchEvent(new Event('input',{bubbles:true}));
 },size);
 await click('ihTransparent');await click('ihNewCreate');
 await page.waitForFunction(()=>{
  if(location.hash!=='#editor'||document.querySelector('#app').inert)return false;
  const t=window.inkTimes;
  t.editor??=Math.round(performance.now());
  if(document.querySelector('#canvas').dataset.backend!=='WebGL2')return false;
  t.webgl=Math.round(performance.now());return true;
 });
 for(let i=1;i<layers;i++){
  await click('studioLayerTarget');await edit(()=>click('addLayerPage'));await click('paint');
 }
 assert.equal(await page.evaluate(()=>window.__illustroPerformance.probe().controller.layers.length),layers);
 assert.equal(await page.locator('#brush').inputValue(),'foundation-g-pen');
 const box=await page.locator('#canvas').boundingBox();
 const x=Math.round(box.x+box.width/2),y=Math.round(box.y+box.height/2);
 async function stroke(dy){
  const revisions=await page.evaluate(()=>{
   for(const k of ['pointerdown','pointerup','begin','ink','commit','protect','painted','picture','commitReplies','idle'])
    delete window.inkTimes[k];
   return JSON.parse(window.__illustroDiagnostics.report()).history.revisions;
  });
  await edit(async()=>{
   await page.mouse.move(x-40,y+dy);await page.mouse.down();
   await page.mouse.move(x+40,y+dy+10,{steps:6});await page.mouse.up();
  });
  const {t,rejected,count,compositePixels}=await page.evaluate(()=>{
   const p=window.__illustroPerformance.read();
   return {t:window.inkTimes,rejected:p.handoff.rejected,compositePixels:p.publication.compositePixels,
    count:JSON.parse(window.__illustroDiagnostics.report()).history.revisions};
  });
  assert.equal(count,revisions+1);assert.equal(rejected,0);
  assert.ok(t.pointerdown<t.pointerup&&t.pointerup<=t.idle);
  return {afterUp:t.idle-t.pointerup,drag:t.pointerup-t.pointerdown,compositePixels,t};
 }
 const firstY=size===1200?-5:-145;
 const first=await stroke(firstY),second=await stroke(firstY+18);
 const next=process.env.MORE_STROKES==='1'?[]:undefined;
 if(next){
  for(let i=0;i<12;i++){
   const {t}=await stroke(firstY+36+i*18);
   next.push({inputToInk:t.ink-t.pointerdown,commitToPainted:t.painted-t.commit,
    upToIdle:t.idle-t.pointerup,downToIdle:t.idle-t.pointerdown});
  }
 }
 if(process.env.CHECK_PIXELS==='1'){
  // Span two separated areas. Read the composite independently of the layer.
  // First sample the cropped image in place, then force dense promotion.
  assert.ok(first.compositePixels>0&&first.compositePixels<4000*4000);
  const point=await page.evaluate(async()=>{
   const {controller,renderer}=window.__illustroPerformance.probe();
   const image=await renderer.read(controller.selectedLayer.surface.descriptor.surfaceId);
   let idx=-1;
   for(let i=3;i<image.length;i+=4)if(image[i]>(image[idx]??0))idx=i;
   if(idx===-1)throw Error('Missing ink');
   return {x:(idx>>2)%4000,y:Math.floor(idx/16000),surfaceKey:null,alpha:image[idx]};
  });
  const verify=async()=>assert.deepEqual(await page.evaluate(async p=>{
   const {renderer}=window.__illustroPerformance.probe();
   const center=await renderer.call('pixel',p);
   const small=await renderer.call('pixelArea',{...p,x:p.x-2,y:p.y-2,width:5,height:5});
   const clear=await renderer.call('pixelArea',{x:0,y:0,width:5,height:5,surfaceKey:null});
   return [center[3],small[51],clear.some(v=>v)];
  },point),[point.alpha,point.alpha,false]);
  await verify();
  await stroke(148);await verify();
  await edit(()=>click('undo'));await verify();
  await edit(()=>click('redo'));await verify();
  await page.evaluate(async()=>{
   const {controller,renderer}=window.__illustroPerformance.probe();
   const src=await renderer.read(controller.selectedLayer.surface.descriptor.surfaceId);
   const dst=await renderer.call('readViewport');
   if(src.length!==dst.length||dst.length!==4000*4000*4)throw Error('Unexpected image size');
   let count=0;
   for(let i=3;i<src.length;i+=4){
    if(src[i]!==dst[i])throw Error('Composite alpha mismatch at '+((i-3)/4));
    if(src[i])count++;
   }
   if(!count)throw Error('Missing result after redo');
  });
  await verify();
 }
 assert.deepEqual(errors,[]);
 return {first,second,next};
}
