// Use a disposable production preview profile, including the native top layer.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)(process.env.RT_PLAYWRIGHT_PATH??'playwright');
const browser=await chromium.launch({executablePath:process.env.HANDOFF_CHROMIUM,
  args:['--enable-unsafe-swiftshader','--disable-dev-shm-usage']});
try{
  const page=await browser.newPage({viewport:{width:1280,height:800},hasTouch:true,locale:'ja-JP'});
  page.setDefaultTimeout(15000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const url=new URL(process.argv[2]);url.hash='home';
  await page.goto(url.href);
  await page.waitForSelector('#ihStart');
  // Sample in the same task as the action so a slow frame cannot mask a snap.
  const cycle=async(button,selector,reduced=false)=>{
    const r=await page.evaluate(async({button,selector})=>{
      const trigger=document.querySelector(button),el=document.querySelector(selector);
      const box=()=>[el.offsetLeft,el.offsetTop,el.offsetWidth,el.offsetHeight];
      const animation=()=>el.getAnimations({subtree:true}).filter(a=>a.effect.target===el);
      const settle=()=>Promise.allSettled(animation().map(a=>a.finished));
      const read=()=>({
        duration:Object.fromEntries(animation().map(a=>[a.transitionProperty+(a.effect.pseudoElement??''),a.effect.getTiming().duration])),
        box:box(),open:el.matches('[open],:popover-open'),pointer:getComputedStyle(el).pointerEvents,
        pivot:el.style.getPropertyValue('--surface-origin')
      });
      trigger.focus();trigger.click();await Promise.resolve();
      const opening=read();
      await settle();
      const resting=read();
      if(el.matches('dialog'))document.querySelector('#ihNewClose').click();else el.hidePopover();
      const closing=read();
      await settle();
      return {opening,resting,closing,display:getComputedStyle(el).display};
    },{button,selector});
    assert(r.opening.open&&!r.closing.open,selector);
    assert.equal(r.display,'none',selector);
    if(reduced){
      assert.deepEqual(r.opening.duration,{});
      assert.deepEqual(r.closing.duration,{});
      return;
    }
    for(const prop of ['opacity','scale']){
      assert.equal(r.opening.duration[prop],280,selector);
      assert.equal(r.closing.duration[prop],200,selector);
    }
    if(selector==='#ihNewDialog'){
      assert.equal(r.opening.duration['opacity::backdrop'],280);
      assert.equal(r.closing.duration['opacity::backdrop'],200);
    }
    assert.equal(r.closing.pointer,'none');
    assert.equal(r.closing.duration.overlay,200);
    assert.deepEqual(r.closing.box,r.resting.box,selector+' moved or collapsed on close');
    assert(r.opening.pivot&&r.opening.pivot!=='center',selector);
    return r;
  };
  await cycle('#ihStart','#ihNewDialog');
  await page.setViewportSize({width:390,height:800});
  const mobile=await cycle('#ihStart','#ihNewDialog');
  assert.equal(mobile.opening.pivot,'center bottom');
  await page.setViewportSize({width:1280,height:800});
  await page.emulateMedia({reducedMotion:'reduce'});
  await cycle('#ihStart','#ihNewDialog',true);
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.evaluate(()=>document.documentElement.setAttribute('data-illustro-reduced-motion',''));
  await cycle('#ihStart','#ihNewDialog',true);
  await page.evaluate(()=>document.documentElement.removeAttribute('data-illustro-reduced-motion'));
  await page.click('#ihStart');await page.locator('[data-ih-preset="512x384"]').first().click();await page.click('#ihNewCreate');
  await page.waitForFunction(()=>!document.querySelector('#app').inert&&!document.querySelector('#save').disabled);
  await cycle('#fileActionsOpen','#fileActions');
  await cycle('#studioColor','#quickColor');
  await cycle('#studioBrush','#quickBrush');
  await page.waitForFunction(()=>!document.querySelector('#quickBrush [data-preset]'));
  await page.click('#studioBrush');
  await page.waitForFunction(()=>document.querySelector('#quickBrush:popover-open')?.getAnimations().length===0);
  const reversal=await page.evaluate(()=>{
    const el=document.querySelector('#quickBrush');
    el.hidePopover();
    el.getAnimations().forEach(a=>a.currentTime=60);
    const before=Number(getComputedStyle(el).opacity);
    document.querySelector('#studioBrush').click();
    return {before,after:Number(getComputedStyle(el).opacity)};
  });
  assert(reversal.before>0&&reversal.before<1);
  assert(Math.abs(reversal.before-reversal.after)<.01,'opacity jumped on reopen');
  await page.waitForFunction(()=>document.querySelector('#quickBrush:popover-open')?.getAnimations().length===0);
  assert(await page.locator('#quickBrush [data-preset]').count()>0);
  await page.keyboard.press('Escape');
  assert(await page.evaluate(()=>document.activeElement.id==='studioBrush'&&!document.querySelector('#quickBrush:popover-open')));
  await page.click('#fileActionsOpen');
  await page.waitForSelector('#fileActions:popover-open');
  await page.mouse.click(900,500);
  await page.waitForSelector('#fileActions:popover-open',{state:'detached'});
  await page.click('#home');await page.click('#ihNavWorks');
  await page.setViewportSize({width:390,height:800});
  await page.tap('.ih-work-menu-toggle');
  await page.waitForFunction(()=>document.querySelector('.ih-work-menu:popover-open')?.getAnimations().length===0);
  const menu=page.locator('.ih-work-menu:popover-open');
  assert.equal(await menu.evaluate(el=>el.style.getPropertyValue('--surface-origin')),'center bottom');
  await page.tap('[data-work-action="整理する"]');
  await page.waitForFunction(()=>document.querySelector('.ih-organize[open]')?.getAnimations().length===0);
  const retained=await page.evaluate(async()=>{
    const el=document.querySelector('.ih-organize');
    const closed=new Promise(resolve=>el.addEventListener('close',resolve,{once:true}));
    el.close();
    const exit=el.getAnimations().find(a=>a.transitionProperty==='overlay');
    exit.pause();
    await closed;
    const retained=el.isConnected&&!el.open;
    exit.play();
    return retained;
  });
  assert(retained);
  await page.waitForSelector('.ih-organize',{state:'detached'});
  assert.deepEqual(errors,[]);
  console.log('Dialog and popover entry/exit, stationary layout, phone anchor, reversal, Escape, light dismiss and reduced motion OK');
}finally{await browser.close();}
