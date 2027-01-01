// Test with real local works in a fresh, disposable browser profile. Use --before
// only on the original build, to record how many rows were detached by search.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)(process.env.RT_PLAYWRIGHT_PATH??'playwright');
const url=new URL(process.argv[2]);url.hash='home';
const before=process.argv.includes('--before');
const browser=await chromium.launch({executablePath:process.env.HANDOFF_CHROMIUM,args:['--enable-unsafe-swiftshader','--disable-dev-shm-usage']});
try{
  const page=await browser.newPage({viewport:{width:1280,height:800},locale:'ja-JP',hasTouch:true});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  const tap=s=>page.locator(s).tap();
  const ready=()=>page.waitForFunction(()=>location.hash==='#editor'&&!document.querySelector('#app').inert&&!document.querySelector('#save').disabled);
  const doc=()=>page.locator('#canvas').getAttribute('data-document-id');
  const resumed=name=>page.waitForFunction(name=>{
    const image=document.querySelector('#ihCover img');
    return document.querySelector('#ihResumeName').textContent===name&&image?.complete&&image.naturalWidth>0;
  },name);
  await page.goto(url.href);
  await page.waitForSelector('#ihStart');
  if(!before){
    await tap('#ihNavSettings');await tap('#ihDisplaySlot summary');
    await tap('#ihColorSettings label:has-text("画面の動きを減らす")');
    assert(await page.locator('html').evaluate(el=>el.hasAttribute('data-illustro-reduced-motion')));
    await tap('#ihNavHome');
    await page.setViewportSize({width:844,height:390});
    await tap('[data-ih-size="1080x1920"]');
    assert.equal(await page.inputValue('#ihNewHeight'),'1920');
    for(const selector of ['#ihNewWidth','#ihNewHeight','#ihNewCreate','#ihTransparent']){
      assert(await page.locator(selector).evaluate(el=>{
        const r=el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
      }),selector+' must be reachable in landscape');
    }
    await tap('.ih-size-heading [aria-label="次のサイズ"]');
    await page.waitForFunction(()=>document.querySelector('.ih-size-presets').scrollLeft>0);
    await tap('#ihA4Preset');
    assert.equal(await page.inputValue('#ihNewDpi'),'300');
    assert.match(await page.innerText('#ihPixelPreview'),/2480 × 3508 px/);
    await page.keyboard.press('Escape');
    await page.setViewportSize({width:1280,height:800});
  }
  const ids=[];
  for(let index=1;index<=4;index++){
    const name='練習 '+index;
    await tap('#ihStart');
    await tap('[data-ih-preset="512x384"] >> nth=0');
    await page.fill('#ihNewName',name);
    await tap('#ihNewCreate');await ready();
    ids.push(await doc());
    await tap('#home');await resumed(name);
  }
  assert.equal(new Set(ids).size,4);
  if(!before){
    // Returning artists must keep both the last work and the interactive Tips.
    assert(await page.locator('#ihContinue').isVisible());
    assert(await page.locator('#ihFeatureVisual').isVisible());
    const counter=page.locator('#ihFeatureCounter'),previous=await counter.innerText();
    await tap('#ihFeatureNext');
    assert.notEqual(await counter.innerText(),previous);
    assert.equal(await page.innerText('#ihResumeName'),'練習 4');
  }
  await tap('#ihContinue');await ready();assert.equal(await doc(),ids[3]);
  await tap('#home');await resumed('練習 4');
  if(!before){
    await page.locator('#ihRecentList button',{hasText:'練習 2'}).tap();await ready();
    assert.equal(await doc(),ids[1]);
    await tap('#studioSettings');await page.locator('.settingsIndex button',{hasText:'表示・通知'}).tap();
    await page.waitForSelector('#workspaceBoxBody #ihColorSettings[open]');
    await tap('#ihColorSettings label:has-text("画面の動きを減らす")');
    assert(!await page.locator('html').evaluate(el=>el.hasAttribute('data-illustro-reduced-motion')));
    await tap('#home');await tap('#ihNavSettings');
    await page.waitForSelector('#ihDisplaySlot #ihColorSettings');
    assert(!await page.locator('#ihColorSettings label:has-text("画面の動きを減らす") input').isChecked());
  }
  await tap('#ihNavWorks');
  await page.waitForFunction(()=>document.querySelectorAll('.ih-work-card').length===4&&!document.querySelector('#ihWorkGrid').hasAttribute('aria-busy'));
  const metrics=await page.evaluate(async()=>{
    const grid=document.querySelector('#ihWorkGrid'),search=document.querySelector('#ihWorkSearch');
    const next=()=>new Promise(resolve=>requestAnimationFrame(resolve));
    let detached=0;
    const observer=new MutationObserver(records=>{for(const record of records)detached+=record.removedNodes.length;});
    observer.observe(grid,{childList:true});
    const queries=['練','練習','練習 ','','練','練習'];
    for(const query of queries){
      search.value=query;search.dispatchEvent(new Event('input',{bubbles:true}));
      await next();await next();
      if(grid.children.length!==4)throw Error('Unexpected search results');
    }
    observer.disconnect();
    return {queries:queries.length,rows:grid.children.length,detached};
  });
  console.log('Gallery search',metrics);
  if(!before){
    assert.equal(metrics.detached,0);
    await page.fill('#ihWorkSearch','該当なし');await page.waitForSelector('#ihWorkNoResults');
    await tap('#ihClearFilters');await page.waitForFunction(()=>document.querySelectorAll('.ih-work-card').length===4);
    await page.fill('#ihWorkSearch','練習 1');await page.waitForFunction(()=>document.querySelectorAll('.ih-work-card').length===1);
    await tap('.ih-work-preview');await ready();assert.equal(await doc(),ids[0]);
  }
  assert.deepEqual(errors,[]);
}finally{await browser.close();}
