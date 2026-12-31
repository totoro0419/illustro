// This test damages one file ONLY in a new, isolated local browser context.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)(process.env.RT_PLAYWRIGHT_PATH??'playwright');
const url=new URL(process.argv[2]);assert(['localhost','127.0.0.1'].includes(url.hostname));
url.search='?perf=1';url.hash='home';
const browser=await chromium.launch({executablePath:process.env.HANDOFF_CHROMIUM,args:['--enable-unsafe-swiftshader','--disable-dev-shm-usage']});
const p=await browser.newPage({viewport:{width:1180,height:820},locale:'ja-JP',reducedMotion:'reduce'});
const errors=[];p.on('pageerror',e=>errors.push(e.message));
p.on('console',m=>{if(m.type()==='warning'&&m.text().includes('Opening stored'))console.log(m.text());});
const ready=()=>p.waitForFunction(()=>location.hash==='#editor'&&!document.querySelector('#app').inert&&
  document.querySelector('#canvas').dataset.historyBusy==='false'&&!window.__illustroPerformance.isDrawingBusy()&&
  document.querySelector('#saveState').dataset.autosavePending==='false');
const id=()=>p.getAttribute('#canvas','data-document-id');
const card=doc=>'[data-work-id="'+doc+'"] .ih-work-preview';
const clickChoice=label=>p.locator('dialog[open] button').filter({hasText:label}).click();
const ink=()=>p.evaluate(async()=>{
  const {controller,renderer}=window.__illustroPerformance.probe();
  const pixels=await renderer.read(controller.selectedLayer.surface.descriptor.surfaceId);
  return {head:controller.document.head,count:controller.document.revisionCount,
    sum:pixels.reduce((n,x)=>(Math.imul(n,31)+x)>>>0,0)};
});
const gallery=async()=>{await p.goto(url.href.split('#')[0]+'#works');await p.reload();await p.waitForSelector('.ih-work-preview');};
const catalog=doc=>p.evaluate(async doc=>{
  const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('illustro-adaptive-workspace-work-library-v1');r.onsuccess=()=>resolve(r.result);r.onerror=reject;});
  const row=await new Promise((resolve,reject)=>{const r=db.transaction('works').objectStore('works').get(doc);r.onsuccess=()=>resolve(r.result);r.onerror=reject;});
  db.close();return [row.writerEpochId,row.revisionId,row.protectedThrough];
},doc);
try{
  await p.goto(url.href);await p.click('#ihStart');await p.locator('[data-ih-preset="512x384"]').first().click();
  await p.click('#ihNewCreate');await ready();
  const doc=await id(),box=await p.locator('#canvas').boundingBox();
  const draw=async i=>{
    const x=box.x+box.width/2-120+(i%11)*21,y=box.y+box.height/2-114+Math.floor(i/11)*22;
    const prior=await p.getAttribute('#canvas','data-revision-id');
    await p.mouse.move(x,y);await p.mouse.down();await p.mouse.move(x+14,y+9,{steps:2});await p.mouse.up();
    await p.waitForFunction(prior=>document.querySelector('#canvas').dataset.revisionId!==prior,prior);
  };
  for(let i=0;i<102;i++)await draw(i);
  await ready();const original=await ink();assert(original.sum&&original.count>=103);console.log('before reload',original);
  await gallery();await p.click(card(doc));await ready();assert.deepEqual(await ink(),original);
  await gallery();await p.click(card(doc));await ready();assert.deepEqual(await ink(),original);
  console.log('journal and compact base reopen matched');
  await draw(105);await ready();const plus=await ink();assert.notEqual(plus.sum,original.sum);
  const [writer]=await catalog(doc);
  const checkpoint=()=>p.evaluate(async ([doc,writer,head])=>{
    try{
      let folder=await navigator.storage.getDirectory();
      for(const name of ['illustro-adaptive-workspace','m05','sessions',doc,writer])folder=await folder.getDirectoryHandle(name);
      const file=await (await folder.getFileHandle('projection-v2.frame')).getFile();
      return JSON.parse(new TextDecoder().decode(new Uint8Array(await file.arrayBuffer()).subarray(12,-32))).revisionId===head;
    }catch{return false;}
  },[doc,writer,plus.head]);
  for(let i=0;i<100&&!await checkpoint();i++)await p.waitForTimeout(100);
  assert(await checkpoint(),'missing independent projection');
  await gallery();const current=await catalog(doc);assert.equal(current[2],'1');
  await p.evaluate(()=>{const post=Worker.prototype.postMessage;Worker.prototype.postMessage=function(m,...rest){
    if(m.type==='library-load')return;return post.call(this,m,...rest);};});
  await p.click(card(doc));await p.waitForSelector('#drawingPreparation');
  await p.reload();await p.click(card(doc));await clickChoice('軽量モード');await ready();
  assert.notEqual(await id(),doc);assert.deepEqual(await catalog(doc),current);
  const light=await ink();assert.equal(light.head,plus.head);assert.equal(light.count,plus.count);assert(light.sum);
  console.log('interrupted open -> isolated copy',light);
  await gallery();await p.click('[data-work-id="'+doc+'"] .ih-work-menu-toggle');
  await p.click('[data-work-action="復元・救出"]');
  const download=p.waitForEvent('download');await clickChoice('開かずに作品');
  const file=await download;assert.equal(await file.failure(),null);assert.match(file.suggestedFilename(),/\.illustro$/);
  assert.deepEqual(await catalog(doc),current);
  await p.evaluate(async ([doc,epoch])=>{
    let folder=await navigator.storage.getDirectory();
    for(const name of ['illustro-adaptive-workspace','m05','sessions',doc,epoch,'commits'])folder=await folder.getDirectoryHandle(name);
    const file=await folder.getFileHandle('00000000000000000001.frame');
    const writer=await file.createWritable();await writer.write(new Uint8Array(7));await writer.close();
  },[doc,current[0]]);
  await p.click(card(doc));await clickChoice('履歴なしで画像から');await ready();
  const picture=await ink();assert.equal(picture.sum,plus.sum);assert(picture.count<plus.count);
  const recoveredId=await id();assert.notEqual(recoveredId,doc);assert.deepEqual(await catalog(doc),current);
  console.log('independent layer rescue matched after journal damage',picture);
  await gallery();await p.click(card(recoveredId));await ready();assert.deepEqual(await ink(),picture);
  await gallery();await p.click(card(doc));await clickChoice('読めるところまで');await ready();
  assert.notEqual(await id(),doc);assert.deepEqual(await catalog(doc),current);
  const partial=await ink();assert.equal(partial.head,original.head);assert.equal(partial.count,original.count);assert.equal(partial.sum,original.sum);
  await gallery();await p.click(card(doc));await clickChoice('前の保存から');await ready();
  assert.notEqual(await id(),doc);assert.deepEqual(await catalog(doc),current);
  const previous=await ink();assert.deepEqual(previous,partial);assert.deepEqual(errors,[]);
  console.log('export, damaged tail, prefix and previous copies verified',partial);
}catch(error){
  console.error(errors,await p.evaluate(()=>[location.hash,document.querySelector('#status')?.textContent,document.querySelector('dialog[open]')?.innerText,document.querySelector('#saveState')?.innerText]));throw error;
}finally{await browser.close();}
