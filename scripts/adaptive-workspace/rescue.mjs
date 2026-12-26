// Empty contexts only. Fail the journal at its next write, after the initial good save.
// The second context has no access to the source gallery. It must open the downloaded file.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)(process.env.RT_PLAYWRIGHT_PATH??'playwright');
const browser=await chromium.launch({executablePath:process.env.HANDOFF_CHROMIUM,args:['--enable-unsafe-swiftshader','--disable-dev-shm-usage']});
const url=new URL(process.argv[2]);url.search='?perf=1';url.hash='home';
const settings={viewport:{width:1280,height:800},reducedMotion:'reduce',acceptDownloads:true};
const ready=page=>page.waitForFunction(()=>location.hash==='#editor'&&!document.querySelector('#app').inert&&
  document.querySelector('#canvas').dataset.historyBusy==='false'&&!window.__illustroPerformance.isDrawingBusy());
async function ink(page){
 return page.evaluate(async()=>{
  const {controller,renderer}=window.__illustroPerformance.probe();
  const pixels=await renderer.read(controller.selectedLayer.surface.descriptor.surfaceId);
  return {layers:controller.layers.length,visible:pixels.some((v,i)=>i%4===3&&v>0),
   sum:pixels.reduce((n,x)=>(Math.imul(n,31)+x)>>>0,0)};
 });
}
try{
 const page=await browser.newPage(settings);
 await page.addInitScript(()=>{
   window.Worker=class extends Worker{
    postMessage(m,...args){
     if(m?.type==='protect'&&window.failJournal){
       window.failJournal=false;this.terminate();
       this.dispatchEvent(new ErrorEvent('error',{message:'test journal failure'}));return;
     }
     return super.postMessage(m,...args);
    }
   };
 });
 await page.goto(url.href);await page.click('#ihStart');await page.click('[data-ih-preset="512x384"] >> nth=0');
 await page.click('#ihNewCreate');await ready(page);
 await page.waitForSelector('#saveState[data-autosave-pending=false]',{state:'attached'});
 const box=await page.locator('#canvas').boundingBox(),x=box.x+box.width/2,y=box.y+box.height/2;
 await page.evaluate(()=>{window.failJournal=true;});
 await page.mouse.move(x-60,y-20);await page.mouse.down();await page.mouse.move(x+60,y+20,{steps:12});await page.mouse.up();
 await page.waitForFunction(()=>!window.failJournal);await ready(page);
 const expected=await ink(page);assert(expected.visible);
 await page.click('#fileActionsOpen');await page.waitForSelector('#rescueWorkSave');
 const download=page.waitForEvent('download',{timeout:15000}).catch(()=>null);
 await page.click('#rescueWorkSave');
 const file=await download;
 assert(file,await page.textContent('#status'));
 assert.equal(await file.failure(),null);assert.match(file.suggestedFilename(),/\.illustro$/);
 assert.equal(await page.locator('#rescueWorkSave').evaluate(e=>e.hidden),false);
 const restored=await browser.newPage(settings);
 await restored.goto(url.href);await restored.waitForSelector('#ihStart');
 const fs=await import('node:fs/promises');
 await restored.setInputFiles('#openFile',{name:file.suggestedFilename(),mimeType:'application/octet-stream',buffer:await fs.readFile(await file.path())});
 await ready(restored);assert.deepEqual(await ink(restored),expected);
 const rev=await restored.getAttribute('#canvas','data-revision-id');
 await restored.click('#undo');await restored.waitForFunction(v=>document.querySelector('#canvas').dataset.revisionId!==v,rev);
 await ready(restored);assert(!(await ink(restored)).visible);
 await restored.click('#redo');await restored.waitForFunction(v=>document.querySelector('#canvas').dataset.revisionId===v,rev);
 await ready(restored);assert.deepEqual(await ink(restored),expected);
 console.log('Rescue, fresh import, undo and redo matched',expected);
}finally{await browser.close();}
