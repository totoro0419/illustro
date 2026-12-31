// Exercise the live panel handlers and per-layer feedback in a disposable profile.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)(process.env.RT_PLAYWRIGHT_PATH??'playwright');
const browser=await chromium.launch({executablePath:process.env.HANDOFF_CHROMIUM,args:['--enable-unsafe-swiftshader','--disable-dev-shm-usage']});
try{
  const page=await browser.newPage({viewport:{width:1280,height:800},locale:'ja-JP',hasTouch:true});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(12000);
  const click=selector=>page.locator(selector).click();
  await page.goto(process.argv[2]+'#home');
  await click('#ihStart');await click('[data-ih-preset="512x384"] >> nth=0');await click('#ihNewCreate');
  await page.waitForFunction(()=>!document.querySelector('#app').inert&&!document.querySelector('#save').disabled);
  await click('#studioLayerTarget');await click('#addLayerPage');
  const rows='#layerPageList .layer-row';
  const before=await page.locator(rows).count();
  const task=await page.evaluate(()=>{
    const button=document.querySelector('[data-layer-command=duplicateLayer]');
    button.click();button.click();
    return document.querySelector('#layerPageList [data-layer-task]')?.dataset.layerTask;
  });
  assert.equal(task,'複製中');
  const waitCount=n=>page.waitForFunction(n=>!document.querySelector('[data-layer-task]')&&document.querySelectorAll('#layerPageList .layer-row').length===n,n);
  await waitCount(before+1);
  const merge=await page.evaluate(()=>{
    document.querySelector('#mergeLayerDown').click();
    return [...document.querySelectorAll('#layerPageList [data-layer-task]')].map(row=>row.dataset.layerTask);
  });
  assert.deepEqual(merge,['結合中','結合中']);
  await waitCount(before);
  await click('#undo');await waitCount(before+1);
  await click('#redo');await waitCount(before);
  console.log('Duplicate guard, merge, Undo and Redo OK');
  const testReopen=async reduced=>{
    const durations=await page.evaluate(()=>{
      const dock=document.querySelector('#rightDock');
      const trigger=document.querySelector('#layerSettingsTrigger');
      trigger.click();
      const details=dock.querySelector('.workspace-details-pane:not([hidden])');
      const times=()=>details.getAnimations().map(a=>a.effect.getTiming().duration);
      const opening=times();
      details.querySelector('.workspace-detail-back').click();
      const closing=times();
      trigger.click();
      return {opening,closing};
    });
    assert.deepEqual(durations,{opening:reduced?[]:[280],closing:reduced?[]:[200]});
    await page.waitForFunction(()=>{
      const pane=document.querySelector('.workspace-details-pane:not([hidden])');
      return pane&&!pane.inert&&!pane.getAnimations().length;
    });
    await click('.workspace-details-pane:visible .workspace-detail-back');
    await page.waitForFunction(()=>!document.querySelector('.workspace-details-pane:not([hidden])'));
  };
  await testReopen(false);
  await page.emulateMedia({reducedMotion:'reduce'});await testReopen(true);
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.evaluate(()=>document.documentElement.toggleAttribute('data-illustro-reduced-motion',true));
  await testReopen(true);
  await page.evaluate(()=>document.documentElement.removeAttribute('data-illustro-reduced-motion'));
  for(const width of [1280,390]){
    await page.setViewportSize({width,height:800});
    await page.evaluate(()=>{
      const dock=document.querySelector('#rightDock');
      const open=()=>document.querySelector('#layersPage').click();
      open();dock.dispatchEvent(new Event('illustro:close-dock'));open();
    });
    await page.waitForFunction(()=>{
      const dock=document.querySelector('#rightDock');
      return dock.classList.contains('open')&&!dock.inert&&!dock.getAnimations().length&&dock.dataset.panel==='layers';
    });
    assert(await page.locator('#addLayerPage').isVisible());
  }
  assert.deepEqual(errors,[]);
  console.log('Interrupted panel navigation, reduced motion and resize OK');
}finally{await browser.close();}
