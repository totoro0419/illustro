// Chromium, disposable profile. Simulate an IME keystroke and one coalesced
// pointer packet, then paint across the resulting selection using the mouse.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createCanvas,loadImage} from '@napi-rs/canvas';
const {chromium}=createRequire(import.meta.url)(process.env.RT_PLAYWRIGHT_PATH??'playwright');
const browser=await chromium.launch({executablePath:process.env.HANDOFF_CHROMIUM,args:['--enable-unsafe-swiftshader','--disable-dev-shm-usage']});
try{
  const page=await browser.newPage({viewport:{width:1280,height:820},locale:'ja-JP',reducedMotion:'reduce'});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const click=s=>page.locator(s).click();
  await page.goto(process.argv[2]+'?perf=1#home');
  await click('#ihStart');await click('#ihNewCreate');
  await page.waitForFunction(()=>location.hash==='#editor'&&!document.querySelector('#app').inert&&!document.querySelector('#save').disabled);
  await click('#studioLayerTarget');
  const row=page.locator('#layerPageList .layer-row');
  for(let i=0;i<4;i++){
    const n=await row.count();
    await click('#addLayerPage');await row.nth(n).waitFor();
  }
  const names=page.locator('#layerPageList .layer-inline-name');
  const input=page.locator('#layerPageList input.layer-inline-name');
  await names.first().click();await input.fill('背景と空');
  for(const key of ['Enter','Escape']){
    await input.dispatchEvent('keydown',{key,isComposing:true,bubbles:true,cancelable:true});
    assert.equal(await input.count(),1);
  }
  await input.press('Enter');
  await page.getByRole('button',{name:'背景と空の名前を変更'}).waitFor();
  await names.nth(2).click();
  await click('[data-layer-command=layerGroupSelected]:visible');
  await click('#layerPageList .layer-folder-toggle');
  assert.equal(await row.count(),4);
  await click('#layerSettingsTrigger');
  await click('#layerBatchToggle');
  await names.first().click();
  await names.nth(3).click({modifiers:['Shift']});
  assert.equal(await page.locator('#layerBatchCount').textContent(),'4枚を選択');
  assert.equal(await page.locator('#layerPageList .layer-row[aria-pressed=true]').count(),4);
  console.log('Composition and collapsed group range OK');
  await click('button[aria-label="複数選択を終了"]');
  await click('#paint');await click('#selection');await click('#selectionMethod');
  await click('#quickSelection button:text-is("投げ縄")');
  await page.evaluate(()=>{
    const e=document.elementFromPoint(180,250);
    const packet=(kind,x,y)=>new PointerEvent(kind,{bubbles:true,cancelable:true,pointerId:71,pointerType:'pen',button:0,buttons:kind==='pointerup'?0:1,clientX:x,clientY:y});
    e.dispatchEvent(packet('pointerdown',180,250));
    const list=Array.from({length:4200},(_,i)=>packet('pointermove',180+3*(i%2),250));
    for(const [x,y] of [[500,250],[500,475],[180,475]])list.push(packet('pointermove',x,y));
    const batch=packet('pointermove',180,475);
    Object.defineProperty(batch,'getCoalescedEvents',{value:()=>list});
    e.dispatchEvent(batch);e.dispatchEvent(packet('pointerup',180,250));
  });
  await page.locator('[aria-label="選択を解除"]:visible').waitFor();
  const bounds=await page.locator('.c06-selection-notice').textContent();
  await click('#paint');
  const previous=await page.locator('#canvas').getAttribute('data-revision-id');
  await page.mouse.move(100,340);await page.mouse.down();await page.mouse.move(550,340,{steps:32});await page.mouse.up();
  await page.waitForFunction(revision=>{
    const canvas=document.getElementById('canvas');
    return canvas.dataset.revisionId!==revision&&canvas.dataset.historyBusy==='false'&&
      !window.__illustroPerformance.isDrawingBusy()&&document.querySelector('#saveState').dataset.autosavePending==='false';
  },previous);
  const ctx=createCanvas(500,1).getContext('2d');
  async function line(){
    const png=await page.screenshot({clip:{x:100,y:340,width:500,height:1},animations:'disabled'});
    ctx.drawImage(await loadImage(png),0,0);
    return [140,210,350,465,530].map(x=>ctx.getImageData(x-100,0,1,1).data[0]);
  }
  const samples=await line();
  assert(samples[0]>245&&samples[4]>245&&samples.slice(1,4).every(r=>r<100),JSON.stringify(samples));
  assert.deepEqual(errors,[]);
  console.log('4203 coalesced samples, lasso and clipped stroke OK',bounds,samples);
}finally{await browser.close();}
