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
 const context=await browser.newContext(settings),page=await context.newPage();
 const silent=process.argv.includes('--silent'),quota=process.argv.includes('--quota'),tabs=process.argv.includes('--tabs');
 const saved=p=>p.waitForSelector('#saveState[data-autosave-pending=false]',{state:'attached'});
 await page.addInitScript(silent=>{
   if(silent)Object.defineProperty(window,'showSaveFilePicker',{value:undefined});
   window.Worker=class extends Worker{
    postMessage(m,...args){
     if(m?.type==='protect'&&window.failJournal){
       window.failJournal=false;this.terminate();
       if(!silent)this.dispatchEvent(new ErrorEvent('error',{message:'test journal failure'}));return;
     }
     return super.postMessage(m,...args);
    }
   };
 },silent);
 await page.goto(url.href);await page.click('#ihStart');await page.click('[data-ih-preset="512x384"] >> nth=0');
 await page.click('#ihNewCreate');await ready(page);
 await page.waitForSelector('#saveState[data-autosave-pending=false]',{state:'attached'});
 const box=await page.locator('#canvas').boundingBox(),x=box.x+box.width/2,y=box.y+box.height/2;
 let newer;
 if(quota){
   const protocol=await page.context().newCDPSession(page);
   await protocol.send('Storage.overrideQuotaForOrigin',{origin:url.origin,quotaSize:1});
   console.log('test quota',await page.evaluate(()=>navigator.storage.estimate()));
 }else if(tabs){
   const second=await page.context().newPage();await second.goto(url.href);
   await second.click('#ihContinue');await ready(second);await saved(second);
   assert.equal(await second.getAttribute('#canvas','data-document-id'),await page.getAttribute('#canvas','data-document-id'));
   const prior=await second.getAttribute('#canvas','data-revision-id');
   await second.mouse.move(x-65,y+80);await second.mouse.down();await second.mouse.move(x+60,y-80,{steps:8});await second.mouse.up();
   await second.waitForFunction(v=>document.querySelector('#canvas').dataset.revisionId!==v,prior);
   await ready(second);await saved(second);newer=await ink(second);assert(newer.visible);
   console.log('second saved',newer);
   await page.bringToFront();
 }else await page.evaluate(()=>{window.failJournal=true;});
 const prior=await page.getAttribute('#canvas','data-revision-id');
 await page.mouse.move(x-60,y-20);await page.mouse.down();await page.mouse.move(x+60,y+20,{steps:12});await page.mouse.up();
 await page.waitForFunction(v=>!window.failJournal&&document.querySelector('#canvas').dataset.revisionId!==v,prior);
 await ready(page);
 const expected=await ink(page);assert(expected.visible);
 await page.click('#fileActionsOpen');
 if(silent){
   await page.click('#saveCopy');
   if(!await page.isVisible('#fileActions'))await page.click('#fileActionsOpen');
 }
 await page.waitForSelector('#rescueWorkSave');
 console.log(await page.textContent('#saveState'));
 const download=page.waitForEvent('download',{timeout:15000}).catch(()=>null);
 await page.click('#rescueWorkSave');
 const file=await download;
 assert(file,await page.textContent('#status'));
 assert.equal(await file.failure(),null);assert.match(file.suggestedFilename(),/\.illustro$/);
 assert.equal(await page.locator('#rescueWorkSave').evaluate(e=>e.hidden),false);
 if(silent){
   assert.equal(await page.getAttribute('#saveState','data-saving'),'true');
   assert.equal(await page.getAttribute('#saveState','data-autosave-pending'),'true');
 }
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
 if(newer){
   const latest=await page.context().newPage();
   // A conflicting tab has a real unpublished stroke. Wait for discovery
   // and exercise both choices, so a race cannot mask either lost version.
   await latest.goto(url.href);
   await latest.waitForFunction(()=>document.querySelector('#ihResumeLabel')?.textContent==='復元内容を確認');
   await latest.click('#ihContinue');
   const list=latest.locator('#ihRecoveryList');
   await list.getByRole('button',{name:/マイ作品の保存から続ける/}).click();await ready(latest);
   assert.deepEqual(await ink(latest),newer);assert.notDeepEqual(newer,expected);
   const other=await page.context().newPage();
   await other.goto(url.href);
   await other.waitForFunction(()=>document.querySelector('#ihResumeLabel')?.textContent==='復元内容を確認');
   await other.click('#ihContinue');
   await other.locator('#ihRecoveryList').getByRole('button',{name:'復元コピーを開く'}).click();
   await ready(other);assert.deepEqual(await ink(other),expected);
   assert.notEqual(await other.getAttribute('#canvas','data-document-id'),await latest.getAttribute('#canvas','data-document-id'));
 }
 console.log('Rescue, fresh import, undo and redo matched',expected);
}finally{await browser.close();}
