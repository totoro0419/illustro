// Only damages disposable preview copies under localhost in a fresh test context.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)(process.env.RT_PLAYWRIGHT_PATH??'playwright');
const url=new URL(process.argv[2]);assert(['localhost','127.0.0.1'].includes(url.hostname));
url.search='?perf=1';url.hash='home';
const browser=await chromium.launch({executablePath:process.env.HANDOFF_CHROMIUM,args:['--enable-unsafe-swiftshader','--disable-dev-shm-usage']});
const p=await browser.newPage({serviceWorkers:'block',viewport:{width:1180,height:820},locale:'ja-JP',reducedMotion:'reduce'});
const errors=[];p.on('pageerror',e=>errors.push(e.message));
await p.addInitScript(()=>{
  const send=Worker.prototype.postMessage;
  Worker.prototype.postMessage=function(m,...args){
    if(m.type==='library-preview-step'&&!m.manual&&sessionStorage.hold==='true'){
      setTimeout(()=>this.dispatchEvent(new MessageEvent('message',{data:{id:m.id,ok:true,result:{state:'unavailable'}}})),10);
      return;
    }
    return send.call(this,m,...args);
  };
});
const ready=()=>p.waitForFunction(()=>location.hash==='#editor'&&!document.querySelector('#app').inert&&
  document.querySelector('#canvas').dataset.historyBusy==='false'&&!window.__illustroPerformance.isDrawingBusy()&&
  document.querySelector('#saveState').dataset.autosavePending==='false');
const row=(id,mode='read')=>p.evaluate(async([id,mode])=>{
  const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('illustro-adaptive-workspace-work-library-v1');r.onsuccess=()=>resolve(r.result);r.onerror=reject;});
  const item=await new Promise((resolve,reject)=>{
    const tx=db.transaction(['works','settings'],'readwrite'),works=tx.objectStore('works'),r=works.get(id);
    r.onsuccess=()=>{
      const w=r.result;
      if(mode==='broken'){
        w.thumbnail=new Blob(['damaged-PNG'],{type:'image/png'});w.thumbnailRevision=w.revisionId;works.put(w);
        for(const size of ['tiny','large'])tx.objectStore('settings').delete('work-preview:'+size+':'+id);
      }
      if(mode==='legacy'){delete w.thumbnailToken;delete w.thumbnailVersion;works.put(w);}
      if(mode==='stale'){w.thumbnailRevision=crypto.randomUUID();works.put(w);}
      if(mode==='missing'){w.thumbnailRevision=null;w.thumbnail=null;works.put(w);}
    };
    tx.oncomplete=()=>resolve(r.result);tx.onabort=()=>reject(tx.error);
  });
  db.close();
  let picture;
  if(mode==='pixels'){
    const bitmap=await createImageBitmap(item.thumbnail);
    const canvas=new OffscreenCanvas(bitmap.width,bitmap.height),ctx=canvas.getContext('2d');
    ctx.drawImage(bitmap,0,0);bitmap.close();
    const pixels=ctx.getImageData(0,0,canvas.width,canvas.height).data;
    let dark=0,sum=0;
    for(let i=0;i<pixels.length;i++){
      sum=(Math.imul(sum,31)+pixels[i])>>>0;
      if(i%4===0&&pixels[i]<235&&pixels[i+3]>10)dark++;
    }
    picture={w:canvas.width,h:canvas.height,dark,sum};
  }
  return {picture,protected:[item.writerEpochId,item.revisionId,item.protectedThrough,item.updatedAt],
    current:item.thumbnailRevision===item.revisionId,token:item.thumbnailToken,size:item.thumbnail?.size};
},[id,mode]);
try{
  await p.goto(url.href);await p.click('#ihStart');await p.locator('[data-ih-preset="512x384"]').first().click();
  const large=process.argv.includes('--large');
  if(large){
    await p.fill('#ihNewWidth','3000');
    await p.fill('#ihNewHeight','2501');
  }
  await p.click('#ihNewCreate');await ready();
  const id=await p.getAttribute('#canvas','data-document-id'),box=await p.locator('#canvas').boundingBox();
  const prior=await p.getAttribute('#canvas','data-revision-id');
  await p.mouse.move(box.x+box.width/2-128,box.y+box.height/2-95);await p.mouse.down();
  await p.mouse.move(box.x+box.width/2+128,box.y+box.height/2+95,{steps:12});await p.mouse.up();
  await p.waitForFunction(prior=>document.querySelector('#canvas').dataset.revisionId!==prior,prior);
  await ready();
  async function changed(token){
    for(let i=0;i<200;i++){
      const next=await row(id);
      if(next.current&&next.token&&token!==next.token)return row(id,'pixels');
      await p.waitForTimeout(70);
    }
    throw Error('No new thumbnail for the saved work');
  }
  const original=await changed();
  assert(original.picture.dark>10);
  console.log('prepared before leaving the editor',original.picture);
  await p.waitForFunction(()=>performance.getEntriesByName('illustro-canvas:checkpoint-ready').length>0);
  await p.click('#home');await p.click('#ihNavWorks');
  const visible=()=>p.waitForFunction(()=>document.querySelector('.ih-work-preview[data-preview-state=ready] img')?.naturalWidth>128);
  await visible();
  const check=async token=>{
    const repaired=await changed(token);
    await visible();
    assert.deepEqual(repaired.protected,original.protected);
    const {dark,w,h}=repaired.picture;
    assert(w===512&&h>300&&dark>10);
    if(!large)assert.deepEqual(repaired.picture,original.picture);
    else assert(Math.abs(dark-original.picture.dark)<original.picture.dark*0.4);
    return repaired;
  };
  let previous=await row(id);
  for(const mode of ['broken','legacy','missing']){
    await row(id,mode);await p.reload();
    previous=await check(previous.token);
    console.log('automatic repair',mode,previous.picture);
  }
  await p.click('.ih-work-menu-toggle');
  await p.click('[data-work-action="プレビューを再生成"]');
  previous=await check(previous.token);
  await p.click('#ihRepairPreviews');
  previous=await check(previous.token);
  console.log('manual and batch previews verified');
  await p.evaluate(()=>{sessionStorage.hold='true';});
  await row(id,'stale');await p.reload();
  await p.waitForSelector('.ih-work-preview[data-preview-state=updating] img');
  await p.waitForSelector('.ih-retry-preview');
  assert(await p.locator('.ih-work-preview img').evaluate(img=>img.naturalWidth>128));
  assert.deepEqual((await row(id)).protected,original.protected);
  await p.click('.ih-retry-preview');
  await check(previous.token);
  console.log('retained old image through failure, retried without changing artwork');
  assert.deepEqual(errors,[]);
}finally{await browser.close();}
