// Pass the adaptive workspace preview URL. Uses a fresh local browser profile.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)(process.env.RT_PLAYWRIGHT_PATH??'playwright');
const browser=await chromium.launch({executablePath:process.env.HANDOFF_CHROMIUM,args:['--enable-unsafe-swiftshader','--disable-dev-shm-usage']});
try{
  const page=await browser.newPage({viewport:{width:1280,height:800},locale:'ja-JP',hasTouch:true});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(10000);
  const at=s=>page.locator(s),click=s=>at(s).click();
  // Observe requests at creation time, even when a slow machine skips a frame.
  await page.addInitScript(()=>{
    const animate=Element.prototype.animate;
    window.feedback=[];
    Element.prototype.animate=function(frames,options){
      const result=animate.call(this,frames,options);
      if(result.id.startsWith('illustro-')){
        window.feedback.push({id:result.id.slice(9),frames,tag:this.tagName,owner:this.closest('[id]')?.id});
      }
      return result;
    };
  });
  const feedback=async id=>(await page.evaluate(()=>window.feedback.splice(0))).findLast(a=>a.id===id);
  await page.goto(process.argv[2]+'#settings');
  const amber=at('#uiAccent input[value=amber]');
  await amber.press('ArrowRight');
  assert(await at('#uiAccent input[value=blue]').isChecked());
  assert.equal(await feedback('control-release'),undefined);
  await at('#uiAccent input[value=custom]').tap();
  const range=at('#uiAccent input[type=range]').first();
  const r=await range.boundingBox();
  const before=await range.inputValue();
  await page.mouse.move(r.x+r.width*.35,r.y+r.height/2);
  await page.mouse.down();
  await page.mouse.move(r.x+r.width*.65,r.y+r.height/2,{steps:4});
  assert.notEqual(before,await range.inputValue());
  assert.deepEqual(await range.boundingBox(),r);
  await page.mouse.up();
  await click('#ihNavHome');
  const start=at('#ihStart');
  await start.waitFor();
  await start.evaluate(async button=>{
    const arrivals=document.getAnimations().filter(a=>a.effect.target?.contains(button)&&Number.isFinite(a.effect.getComputedTiming().endTime));
    await Promise.allSettled(arrivals.map(a=>a.finished));
  });
  const box=await start.boundingBox();
  await page.mouse.move(box.x+5,box.y+5);
  await page.mouse.down();
  await page.waitForFunction(()=>parseFloat(getComputedStyle(document.querySelector('#ihStart .ui-icon')).scale)<1);
  assert.deepEqual(await start.boundingBox(),box);
  await start.evaluate(b=>{
    b.addEventListener('pointerup',()=>window.releasedScale=Number(getComputedStyle(b.querySelector('.ui-icon')).scale),{once:true});
  });
  await page.mouse.up();
  assert(await page.evaluate(()=>window.releasedScale>=.93&&window.releasedScale<1));
  await click('#ihAdvanced summary >> nth=0');await click('#ihNewEmptyLayers');
  assert.equal((await feedback('check'))?.owner,'ihNewEmptyLayers');
  await click('#ihNewEmptyLayers');
  await click('[data-ih-preset="512x384"] >> nth=0');await click('#ihNewCreate');
  await page.waitForFunction(()=>!document.querySelector('#app').inert&&!document.querySelector('#save').disabled);

  await click('#studioColor');
  const paint=()=>at('#studioColor').getAttribute('aria-label');
  await at('#quickColor .quick-sv').tap({position:{x:180,y:32}});
  await click('#studioColor');
  const current=await paint();
  await click('#quickColor .quick-swatches button:first-child');
  assert.notEqual(current,await paint());
  const pulse=await feedback('control-release');
  assert.deepEqual(pulse.frames.map(f=>f.scale),['1','.94','1']);
  await click('#paintReturn button:first-child');
  assert.equal(current,await paint());
  assert.equal((await feedback('swap-ink'))?.tag,'svg');
  await click('#flipH');
  assert.equal((await feedback('mirror'))?.frames[1].scale,'.28 1');
  await click('#flipH');

  await click('#studioLayerTarget');await click('#addLayerPage');
  const eye=at('#layerPageList .layer-visibility').first();
  const label=await eye.getAttribute('aria-label');
  await eye.click();
  assert.notEqual(await eye.getAttribute('aria-label'),label);
  assert.equal((await feedback('visibility'))?.owner,'layerPageList');
  await eye.press('Space');
  assert.equal(await eye.getAttribute('aria-label'),label);
  await click('#layerQuickLock');
  assert.equal((await feedback('lock'))?.tag,'path');
  await click('#undo');
  assert.equal((await feedback('history'))?.frames[1].translate,'-2px');
  await click('#redo');
  assert.equal((await feedback('history'))?.frames[1].translate,'2px');

  await page.emulateMedia({reducedMotion:'reduce'});
  await eye.click();
  assert.equal(await feedback('visibility'),undefined);
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.evaluate(()=>document.documentElement.toggleAttribute('data-illustro-reduced-motion',true));
  await eye.click();
  assert.equal(await feedback('visibility'),undefined);
  assert.equal(await eye.getAttribute('aria-label'),label);
  await page.evaluate(()=>document.documentElement.removeAttribute('data-illustro-reduced-motion'));
  await page.setViewportSize({width:390,height:800});
  if(await at('#sheetClose').isVisible())await click('#sheetClose');
  const switchTool=at('#handBar [data-link=switchDrawingTool]');
  const initial=await switchTool.getAttribute('aria-label');
  await switchTool.tap();
  assert.notEqual(await switchTool.getAttribute('aria-label'),initial);
  assert.equal((await feedback('switch-tool'))?.owner,'handBar');
  await switchTool.tap();
  assert.equal(await switchTool.getAttribute('aria-label'),initial);
  await at('#handBar [data-link=undo]').tap();
  assert.equal((await feedback('history'))?.owner,'handBar');
  await at('#handBar [data-link=redo]').tap();
  assert.equal((await feedback('history'))?.owner,'handBar');
  assert.deepEqual(errors,[]);
  console.log('Control activation, stable hit areas, color choice, layer feedback, history and reduced motion OK');
}finally{await browser.close();}
