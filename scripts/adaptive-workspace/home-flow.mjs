// Real, isolated home flows. Pass --before to collect the old movement samples.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)(process.env.RT_PLAYWRIGHT_PATH??'playwright');
const browser=await chromium.launch({executablePath:process.env.HANDOFF_CHROMIUM,args:['--enable-unsafe-swiftshader','--disable-dev-shm-usage']});
const before=process.argv.includes('--before');
try{
  const page=await browser.newPage({viewport:{width:1280,height:800},locale:'ja-JP',hasTouch:true});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.setDefaultTimeout(16000);
  const click=selector=>page.locator(selector).first().click();
  const wait=selector=>page.waitForSelector(selector);
  const settled=()=>page.waitForFunction(()=>document.getAnimations().every(a=>!a.id.startsWith('illustro-')||a.playState==='finished'));
  await page.goto(process.argv[2]+'#home');
  await wait('#ihFeatureVisual canvas[data-tip]');
  const transfer=await page.evaluate(()=>{
    const $=s=>document.querySelector(s);
    const canvas=$('#ihFeatureVisual canvas'),name=canvas.dataset.tip;
    const frame=()=>{const r=canvas.getBoundingClientRect();return r.left+(r.width-Math.min(r.width,r.height*canvas.width/canvas.height))/2;};
    const sample=ms=>{
      const a=canvas.getAnimations().find(a=>a.id==='illustro-tip-transfer');
      if(a){a.pause();a.currentTime=ms;}
      return frame();
    };
    $('#ihFeatureVisual').click();
    const first=sample(0),middle=sample(58),shared=$('.ih-detail-copy canvas')===canvas&&name===canvas.dataset.tip;
    $('#ihNavHome').click();
    const returned=sample(0);
    canvas.getAnimations().forEach(a=>a.finish());
    return {first,middle,returned,shared};
  });
  console.log('Tip frame',transfer);
  if(!before)assert(transfer.shared&&Math.abs(transfer.first-transfer.middle)>1&&Math.abs(transfer.middle-transfer.returned)<1);
  await click('#ihNavSettings');
  await settled();
  const details=await page.evaluate(async()=>{
    const box=document.querySelector('#ihStorage');
    const sample=()=>box.getBoundingClientRect().height;
    const start=sample();
    box.querySelector('summary').click();
    const heights=[];
    const until=performance.now()+620;
    while(performance.now()<until){
      await new Promise(requestAnimationFrame);heights.push(sample());
    }
    const end=sample(),mid=heights.find(h=>h>start&&h<end)??end;
    box.querySelector('summary').click();
    return {start,mid,end};
  });
  console.log('Settings',details);
  if(!before&&await page.evaluate(()=>CSS.supports('interpolate-size:allow-keywords')&&CSS.supports('selector(details::details-content)')))assert(details.start<details.mid&&details.mid<details.end);
  for (const section of ['ihLanguageSettings','ihCornerSettings','ihShortcutSettings']){
    const summary=page.locator('details:has(> #'+section+') > summary');
    await summary.click();
    assert.equal(await page.locator('details[name=preferences][open]').count(),1);
  }
  await click('#ihNavHome');await click('#ihStart');
  await click('[data-ih-preset="512x384"]');await settled();
  const proof=await page.evaluate(()=>{
    const paper=document.querySelector('#ihPaperProof i');
    const frame=()=>paper.getBoundingClientRect().width;
    const move=ms=>{
      const a=paper.getAnimations().find(a=>a.id==='illustro-paper');
      if(a){a.pause();a.currentTime=ms;}
      return frame();
    };
    const start=frame(),swap=document.querySelector('#ihSwap');
    swap.click();
    const mid=move(56);
    swap.click();
    const reverse=move(0);
    paper.getAnimations().forEach(a=>a.finish());
    return {start,mid,reverse,end:frame()};
  });
  console.log('Paper',proof);
  if(!before)assert(proof.start>proof.mid&&Math.abs(proof.mid-proof.reverse)<1&&Math.abs(proof.end-proof.start)<1);
  await click('#ihAdvanced summary');
  await page.fill('#ihNewDpi','120');
  await click('#ihAdvanced summary');
  await page.fill('#ihNewWidth','999999');
  await page.locator('#ihBlankForm').evaluate(form=>form.requestSubmit());
  await wait('#ihNewError:not(:empty)');
  assert(await page.locator('#ihNewDialog[open]').count());
  if(await page.locator('#studioNumberPad:popover-open').count()){
    for(const key of ['5','1','2','ok'])await click('#studioNumberPad [data-key="'+key+'"]');
  }else await page.fill('#ihNewWidth','512');
  assert.equal(await page.inputValue('#ihNewWidth'),'512');
  await click('#ihWhite');await click('#ihTransparent');
  await click('#ihNewCreate');await page.waitForFunction(()=>location.hash==='#editor'&&!document.querySelector('#app').inert&&!document.querySelector('#save').disabled);
  await click('#home');await wait('#ihContinue');await click('#ihNavWorks');await wait('.ih-work-card');await settled();
  const shelf=await page.evaluate(()=>{
    const grid=document.querySelector('#ihWorkGrid'),button=document.querySelector('#ihFilter');
    function sample(ms){
      const animation=grid.getAnimations().find(a=>a.id==='illustro-gallery-row');
      if(animation){animation.pause();animation.currentTime=ms;}
      return grid.getBoundingClientRect().top;
    }
    const start=sample(0);button.click();const mid=sample(56);
    button.click();const reverse=sample(0);
    grid.getAnimations().forEach(a=>a.finish());
    return {start,mid,reverse,end:sample(0)};
  });
  console.log('Gallery reflow',shelf);
  if(!before)assert(shelf.start<shelf.mid&&Math.abs(shelf.mid-shelf.reverse)<1&&Math.abs(shelf.start-shelf.end)<1);
  const preview=page.locator('.ih-work-preview').first();
  const {x,y}=await preview.boundingBox();
  await page.mouse.move(x+30,y+40);await page.mouse.down();
  const ring=await page.evaluate(()=>{
    const glyph=document.querySelector('.ih-hold-mark circle');
    const animation=glyph?.getAnimations()[0];
    if(!animation)return null;
    animation.pause();animation.currentTime=215;
    return parseFloat(getComputedStyle(glyph).strokeDashoffset);
  });
  console.log('Half hold',ring);
  await page.mouse.move(x-12,y+40);await page.mouse.up();
  if(!before)assert(Math.abs(ring-.5)<.05);
  assert.equal(await page.locator('.ih-hold-mark').count(),0);
  await page.mouse.move(x+30,y+40);await page.mouse.down();await wait('#ihWorkBatch');await page.mouse.up();
  await click('#ihWorkClearSelected');await click('#ihWorksRecovery');await wait('#ihRecoveryList .ih-recovery-item');
  await click('#ihNavHome');
  await page.setViewportSize({width:820,height:1180});
  await click('#ihFeatureVisual');
  await click('#ihGuideToggle');
  await page.waitForFunction(()=>document.querySelector('#ihGuide').open);
  await click('#ihGuideToggle');
  await page.waitForFunction(()=>!document.querySelector('#ihGuide').open);
  await page.fill('#ihFindTip','noTipMatchesThis');
  await wait('#ihNoTip');
  await page.fill('#ihFindTip','');
  await page.waitForSelector('#ihNoTip',{state:'hidden'});
  await click('#ihNavHome');await settled();
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.setViewportSize({width:390,height:800});
  await click('#ihStart');await wait('#ihNewDialog[open]');
  const client=await page.context().newCDPSession(page);
  const swipe=async(dy)=>{
    const head=page.locator('#ihNewDialog .ih-dialog-head');
    await page.locator('#ihNewDialog').evaluate(el=>Promise.allSettled(el.getAnimations().map(a=>a.finished)));
    const {x,y}=await head.boundingBox();
    const touch=(type,d)=>client.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x:x+100,y:y+19+d}]});
    await touch('touchStart',0);await touch('touchMove',dy);
    const displacement=(await head.boundingBox()).y-y;
    await touch('touchEnd',dy);
    return displacement;
  };
  const offset=await swipe(34);await settled();
  console.log('Sheet drag',offset);
  if(!before)assert(Math.abs(offset-34)<3);
  assert(await page.locator('#ihNewDialog[open]').count());
  await swipe(86);await page.waitForFunction(()=>!document.querySelector('#ihNewDialog').open);
  await page.emulateMedia({reducedMotion:'reduce'});
  await click('#ihStart');await wait('#ihNewDialog[open]');
  const quiet=await swipe(34);
  assert(Math.abs(quiet)<2);
  await page.keyboard.press('Escape');
  assert.deepEqual(errors,[]);
  if(!before)console.log('Tips, settings, new artwork, long press, recovery, touch release and reduced motion verified');
}finally{await browser.close();}
