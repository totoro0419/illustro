// Only the fresh Chromium profile below is used to simulate an interrupted save.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)(process.env.RT_PLAYWRIGHT_PATH??'playwright');
const url=new URL(process.argv[2]);assert(['localhost','127.0.0.1'].includes(url.hostname));
url.search='?perf=1';url.hash='home';
const browser=await chromium.launch({executablePath:process.env.HANDOFF_CHROMIUM,args:['--enable-unsafe-swiftshader','--disable-dev-shm-usage']});
const p=await browser.newPage({viewport:{width:1180,height:820},locale:'ja-JP',serviceWorkers:'block',reducedMotion:'reduce'});
const errors=[];p.on('pageerror',e=>errors.push(e.message));
const ready=()=>p.waitForFunction(()=>location.hash==='#editor'&&!document.querySelector('#app').inert&&!document.querySelector('#app').dataset.preparing&&
  document.querySelector('#canvas').dataset.historyBusy==='false'&&!window.__illustroPerformance.isDrawingBusy()&&
  document.querySelector('#saveState').dataset.autosavePending==='false');
const id=()=>p.getAttribute('#canvas','data-document-id');
const state=()=>p.evaluate(async()=>{
  const {controller,renderer}=window.__illustroPerformance.probe();
  const pixels=await renderer.read(controller.selectedLayer.surface.descriptor.surfaceId);
  return {head:controller.document.head,count:controller.document.revisionCount,
    sum:pixels.reduce((n,x)=>(Math.imul(n,31)+x)>>>0,0)};
});
async function edit(action){
  const prior=await p.getAttribute('#canvas','data-revision-id');
  await action();
  await p.waitForFunction(prior=>document.querySelector('#canvas').dataset.revisionId!==prior,prior);
  await ready();return state();
}
const draw=i=>edit(async()=>{
  const box=await p.locator('#canvas').boundingBox(),x=box.x+box.width/2-100+i*28,y=box.y+box.height/2-20;
  await p.mouse.move(x,y);await p.mouse.down();await p.mouse.move(x+15,y+30,{steps:3});await p.mouse.up();
});
async function reloadHome(){
  await p.reload();
  await p.waitForSelector('#ihContinue');
  // Wait for the background inventory, so a premature click cannot mask a false warning.
  await p.waitForSelector('#recover:enabled',{state:'attached'});
}
async function resume(expected){
  const doc=await id();
  await p.click('#home');await p.waitForSelector('#ihContinue');await reloadHome();
  assert.equal(await p.textContent('#ihResumeLabel'),'続きを描く');
  await p.click('#ihContinue');await ready();
  assert.equal(await id(),doc);assert.deepEqual(await state(),expected);
}
const publication=(doc,operation)=>p.evaluate(async([doc,operation])=>{
  const db=await new Promise((resolve,reject)=>{
    const r=indexedDB.open('illustro-adaptive-workspace-work-library-v1');r.onsuccess=()=>resolve(r.result);r.onerror=reject;
  });
  try{
    const row=await new Promise((resolve,reject)=>{
      const r=db.transaction('works').objectStore('works').get(doc);r.onsuccess=()=>resolve(r.result);r.onerror=reject;
    });
    if(operation==='read')return [row.writerEpochId,row.revisionId,row.protectedThrough];
    if(operation==='remember-head'){window.savedRow=row;return;}
    if(operation==='remember'||operation==='interrupt'){
      let folder=await navigator.storage.getDirectory();
      for(const name of ['illustro-adaptive-workspace','m05','sessions',doc,row.writerEpochId])folder=await folder.getDirectoryHandle(name);
      const marker=await folder.getFileHandle('head.frame');
      if(operation==='remember'){
        window.savedMarker=await (await marker.getFile()).arrayBuffer();window.savedRow=row;return;
      }
      const writer=await marker.createWritable();await writer.write(window.savedMarker);await writer.close();
    }
    if(operation==='interrupt'||operation==='interrupt-head'){
      await new Promise((resolve,reject)=>{
        const tx=db.transaction('works','readwrite');tx.objectStore('works').put(window.savedRow);
        tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);
      });
    }
  }finally{db.close();}
},[doc,operation]);
try{
  await p.goto(url.href);await p.click('#ihStart');await p.locator('[data-ih-preset="512x384"]').first().click();
  await p.click('#ihNewCreate');await ready();
  const doc=await id(),first=await draw(0),second=await draw(1);assert.notEqual(first.sum,second.sum);
  await resume(second);await resume(second);
  const third=await draw(2);await resume(third);
  const undone=await edit(()=>p.click('#undo'));
  assert.equal(undone.head,second.head);assert.equal(undone.sum,second.sum);
  await resume(undone);assert.deepEqual(await edit(()=>p.click('#redo')),third);
  console.log('Multiple reloads, Continue and persisted Undo/Redo matched',third);
  const prior=await draw(3),published=await publication(doc,'read');
  assert.equal(published[1],prior.head);await publication(doc,'remember');
  const last=await draw(4);assert.notEqual(last.sum,prior.sum);
  await p.click('#home');await p.waitForSelector('#ihContinue');
  // Keep the latest real journal frame but restore both stale public pointers.
  await publication(doc,'interrupt');await reloadHome();
  assert.equal(await p.textContent('#ihResumeLabel'),'復元内容を確認');
  await p.click('#ihContinue');
  const rescue=p.locator('#ihRecoveryList button').filter({hasText:'復元コピーを開く'});
  await rescue.first().waitFor();assert.equal(await rescue.count(),1);
  await rescue.click();await ready();
  assert.notEqual(await id(),doc);assert.deepEqual(await state(),last);
  assert.deepEqual(await publication(doc,'read'),published);assert.deepEqual(errors,[]);
  console.log('Interrupted save restored the latest frame in a copy, original untouched',last);
  // No new stroke exists in this writer. Keep the Undo marker but lose its catalog transaction.
  const copy=await id();await resume(last);
  assert.equal((await publication(copy,'read'))[2],'0');
  await publication(copy,'remember-head');
  const afterUndo=await edit(()=>p.click('#undo'));assert.equal(afterUndo.head,prior.head);
  await p.click('#home');await p.waitForSelector('#ihContinue');await publication(copy,'interrupt-head');
  await reloadHome();assert.equal(await p.textContent('#ihResumeLabel'),'復元内容を確認');
  await p.click('#ihContinue');await rescue.click();await ready();
  assert.notEqual(await id(),copy);assert.deepEqual(await state(),afterUndo);
  assert.deepEqual(await edit(()=>p.click('#redo')),last);assert.deepEqual(errors,[]);
  console.log('Recovered an interrupted Undo before any new strokes, including Redo');
}finally{await browser.close();}
