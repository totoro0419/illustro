// Use real pointer input and the UI. The probe only reads final pixel data.
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
const {chromium}=createRequire(import.meta.url)(process.env.RT_PLAYWRIGHT_PATH??'playwright');
const url=new URL(process.argv[2]);url.search='?perf=1';url.hash='home';
const browser=await chromium.launch({executablePath:process.env.HANDOFF_CHROMIUM,args:['--enable-unsafe-swiftshader','--disable-dev-shm-usage']});
try{
 const p=await browser.newPage({viewport:{width:1280,height:800},locale:'ja-JP',reducedMotion:'reduce'});
 p.on('pageerror',e=>console.error(e.message));
 await p.goto(url.href);
 await p.click('#ihStart');
 for(const key of ['Width','Height'])await p.locator('#ihNew'+key).evaluate(input=>{input.value='1200';input.dispatchEvent(new Event('input',{bubbles:true}));});
 await p.click('#ihTransparent');await p.click('#ihNewCreate');
 const idle=async old=>p.waitForFunction(old=>{
  const c=document.querySelector('#canvas');
  return location.hash==='#editor'&&!document.querySelector('#app').inert&&c.dataset.revisionId!==old&&
    c.dataset.historyBusy==='false'&&!window.__illustroPerformance.isDrawingBusy()&&!document.querySelector('[data-tool-panel=smartFill][aria-busy=true]');
 },old);
 await idle(null);
 const canvas=p.locator('#canvas'),box=await canvas.boundingBox(),x=Math.floor(box.x+box.width/2),y=Math.floor(box.y+box.height/2);
 const rev=()=>canvas.getAttribute('data-revision-id');
 const start=await rev();
 await p.mouse.move(x-60,y-60);await p.mouse.down();
 for(const [a,b] of [[60,-60],[60,60],[-60,60],[-60,-60]])await p.mouse.move(x+a,y+b,{steps:12});
 await p.mouse.up();await idle(start);
 const line=await rev();
 await p.click('#smartFill');
 await p.evaluate(()=>{
  window.reportFill=[];
  const panel=document.querySelector('[data-tool-panel=smartFill]');
  new MutationObserver(()=>window.reportFill.push([...panel.querySelectorAll('output')].at(-1).textContent)).observe(panel,{subtree:true,childList:true});
 });
 await p.mouse.click(x,y);await p.mouse.click(process.env.FILL_HIT_LINE?x+60:x,y);await p.mouse.click(x+115,y);
 await idle(line);
 await p.waitForTimeout(180);
 const state=await p.evaluate(()=>{
  const {controller}=window.__illustroPerformance.probe(),doc=controller.document;
  const rgba=doc.readBaseRasterPixels(controller.selectedLayer.id);
  return {filled:[rgba[3],rgba[(600*1200+600)*4+3]],queue:[...new Set(window.reportFill)]};
 });
 console.log(JSON.stringify(state));
 assert.deepEqual(state.filled,[255,255]);
 const end=await rev();await p.click('#undo');await idle(end);
 const afterUndo=await p.evaluate(()=>{
  const {controller}=window.__illustroPerformance.probe();
  const rgba=controller.document.readBaseRasterPixels(controller.selectedLayer.id);
  return [rgba[3],rgba[(600*1200+600)*4+3]];
 });
 assert.deepEqual(afterUndo,[0,255]);
 const undone=await rev();await p.click('#redo');await idle(undone);assert.equal(await rev(),end);
}finally{await browser.close();}
