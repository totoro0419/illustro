// Run on an empty Chromium profile. Keep a transaction on the catalog open
// through the first frame. No delay or test switch is part of the real app.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)(process.env.RT_PLAYWRIGHT_PATH??'playwright');
const browser=await chromium.launch({executablePath:process.env.HANDOFF_CHROMIUM,args:['--enable-unsafe-swiftshader','--disable-dev-shm-usage']});
try{
  const p=await browser.newPage({viewport:{width:1100,height:750},locale:'ja-JP'});
  p.setDefaultTimeout(12000);
  await p.goto(process.argv[2]+'#home');
  await p.click('#ihStart');await p.locator('[data-ih-preset="512x384"]').first().click();
  await p.click('#ihNewCreate');
  await p.waitForFunction(()=>location.hash==='#editor'&&!document.querySelector('#app').inert&&!document.querySelector('#save').disabled);
  await p.click('#home');await p.click('#ihNavWorks');
  await p.waitForSelector('.ih-work-preview img');
  await p.click('.ih-work-menu-toggle');
  await p.waitForSelector('[data-work-action="お気に入り"]');
  const firstFrame=await p.evaluate(async()=>{
    const db=await new Promise((resolve,reject)=>{
      const r=indexedDB.open('illustro-adaptive-workspace-work-library-v1');
      r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);
    });
    const tx=db.transaction('works','readwrite'),store=tx.objectStore('works');
    let held=true;
    function hold(){if(held)store.count().onsuccess=hold;}
    hold();
    const post=Worker.prototype.postMessage;
    window.readCount=0;
    Worker.prototype.postMessage=function(message,...rest){
      if(message.type==='library-list')window.readCount++;
      return post.call(this,message,...rest);
    };
    const start=performance.now();
    document.querySelector('[data-work-action="お気に入り"]').click();
    await new Promise(requestAnimationFrame);
    held=false;db.close();
    return {star:!!document.querySelector('.ih-favorite-star'),ms:Math.round(performance.now()-start)};
  });
  await p.waitForFunction(()=>document.querySelector('.ih-work-info p').textContent.includes('お気に入り')&&
    !document.querySelector('.ih-work-card[aria-busy=true]'));
  const reads=await p.evaluate(()=>window.readCount);
  console.log({firstFrame,reads});
  if(!process.argv.includes('--before')){
    assert(firstFrame.star);assert.equal(reads,0);
    await p.reload();await p.waitForSelector('.ih-favorite-star');
  }
}finally{await browser.close();}
